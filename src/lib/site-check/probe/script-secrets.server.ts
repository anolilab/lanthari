import type { Fetcher, FetchOptions } from "@/lib/site-check/fetch.server";
import { createFetcher } from "@/lib/site-check/fetch.server";
import type { ExposedSourceMap, HttpScan, NotRunReason, ScriptFileEntry, ScriptScanProbe } from "@/lib/site-check/http-types";
import { verifiedSiteOf } from "@/lib/site-check/probe/exposed-files.server";
import {
    derivedMapUrl,
    isSourceMap,
    MAX_MAP_BYTES,
    MAX_MAPS,
    MAX_SCRIPT_BYTES,
    MAX_SCRIPTS,
    SCRIPT_PROBE_BUDGET_MS,
    SCRIPT_PROBE_CONCURRENCY,
    SCRIPT_PROBE_REQUEST_MS,
    sameOriginUrl,
    sourceMapReferences,
} from "@/lib/site-check/probe/script-secrets";
import { scriptSecretsIn } from "@/lib/site-check/probe/secrets";
import { parsedBody } from "@/lib/site-check/scan/html";
import { startPage } from "@/lib/site-check/scan/scan";

/**
 * Reads same-origin scripts the start page loads and asks for their source maps. The verdict holds only the script
 * address, the kinds and lines of credential-like patterns and the reachable map addresses: never a byte of a script or a
 * map, a header or a value. At most 8 scripts (256 KiB each) and 5 maps (1 MiB each), through the guarded fetcher of the
 * check and its ledger, no redirect followed.
 */

interface ScriptProbeOptions {
    budgetMs?: number | undefined;
    fetch?: FetchOptions | undefined;
}

const readScript = async (fetcher: Fetcher, url: string): Promise<{ entry: ScriptFileEntry; text?: string | undefined }> => {
    const outcome = await fetcher.get(url, "probe", { bytes: true, noRedirect: true });

    if ("incomplete" in outcome) {
        return { entry: { outcome: "not-tested", path: url, reason: outcome.incomplete.reason } };
    }

    const { page } = outcome;

    if (page.status !== 200) {
        return { entry: { outcome: "absent", path: url } };
    }

    const text = (page.bytes ?? Buffer.alloc(0)).toString("utf8");
    const secrets = scriptSecretsIn(text);

    return {
        entry: { outcome: "found", path: url, ...(secrets.length > 0 && { secrets }) },
        text,
    };
};

const mapUrlOf = async (fetcher: Fetcher, url: string): Promise<{ notTested?: NotRunReason | undefined; ok: boolean; url: string }> => {
    const outcome = await fetcher.get(url, "probe", { bytes: true, noRedirect: true });

    if ("incomplete" in outcome) {
        return { notTested: outcome.incomplete.reason, ok: false, url };
    }

    if (outcome.page.status !== 200) {
        return { ok: false, url };
    }

    const text = (outcome.page.bytes ?? Buffer.alloc(0)).toString("utf8");

    return { ok: isSourceMap(text), url };
};

/** Reads the given same-origin scripts and their maps. Never throws: a failure is a probe that did not run. */
const probeScripts = async (
    origin: string,
    addresses: readonly string[],
    { budgetMs = SCRIPT_PROBE_BUDGET_MS, fetch }: ScriptProbeOptions = {},
): Promise<ScriptScanProbe> => {
    if (budgetMs <= 0) {
        return { reason: "deadline" };
    }

    const startedAt = Date.now();
    const scripts = [...new Set(addresses.map((address) => sameOriginUrl(address, origin)).filter((url): url is string => url !== undefined))].slice(
        0,
        MAX_SCRIPTS,
    );

    if (scripts.length === 0) {
        return { entries: [], origin, sourceMaps: [] };
    }

    const fetcher = createFetcher({
        ...fetch,
        concurrency: SCRIPT_PROBE_CONCURRENCY,
        concurrencyPerHost: SCRIPT_PROBE_CONCURRENCY,
        deadlineMs: Math.min(budgetMs, SCRIPT_PROBE_BUDGET_MS),
        maxBodyBytes: MAX_SCRIPT_BYTES,
        requestTimeoutMs: SCRIPT_PROBE_REQUEST_MS,
    });
    let mapFetcher: Fetcher | undefined;

    try {
        const read = await Promise.all(scripts.map(async (url) => readScript(fetcher, url)));
        const entries = read.map(({ entry }) => entry);
        const candidates: Array<{ map: string; script: string }> = [];
        const seenMaps = new Set<string>();

        for (const [index, item] of read.entries()) {
            if (item.text === undefined) {
                continue;
            }

            const script = scripts[index] ?? "";
            const explicit = sourceMapReferences(script, item.text);

            for (const map of explicit) {
                if (!seenMaps.has(map) && candidates.length < MAX_MAPS) {
                    seenMaps.add(map);
                    candidates.push({ map, script });
                }
            }

            if (explicit.length === 0 && candidates.length < MAX_MAPS) {
                const derived = derivedMapUrl(script, origin);

                if (derived !== undefined && !seenMaps.has(derived)) {
                    seenMaps.add(derived);
                    candidates.push({ map: derived, script });
                }
            }
        }

        const remaining = budgetMs - (Date.now() - startedAt);

        if (candidates.length > 0 && remaining > 0) {
            mapFetcher = createFetcher({
                ...fetch,
                concurrency: SCRIPT_PROBE_CONCURRENCY,
                concurrencyPerHost: SCRIPT_PROBE_CONCURRENCY,
                deadlineMs: Math.min(remaining, SCRIPT_PROBE_BUDGET_MS),
                maxBodyBytes: MAX_MAP_BYTES,
                requestTimeoutMs: Math.min(SCRIPT_PROBE_REQUEST_MS, remaining),
            });
        }

        const activeMapFetcher = mapFetcher;
        const checked =
            activeMapFetcher === undefined
                ? candidates.map((candidate) => ({ ...candidate, notTested: "deadline" as const, ok: false }))
                : await Promise.all(candidates.map(async (candidate) => ({ ...candidate, ...(await mapUrlOf(activeMapFetcher, candidate.map)) })));
        const sourceMaps: ExposedSourceMap[] = checked.filter((entry) => entry.ok).map(({ map, script }) => ({ map, script }));
        const mapNotTested = checked
            .filter((entry) => entry.notTested !== undefined)
            .map((entry) => ({ path: entry.map, reason: entry.notTested as NotRunReason }));

        return {
            entries,
            ...(mapNotTested.length > 0 && { mapNotTested }),
            origin,
            sourceMaps,
        };
    } catch {
        return { reason: "error" };
    } finally {
        fetcher.dispose();
        mapFetcher?.dispose();
    }
};

/** The probe of a scan of a verified site: the same-origin scripts the start page loads, resolved against the start page's address. */
const probeScriptScan = async (scan: HttpScan, { budgetMs, fetch }: ScriptProbeOptions = {}): Promise<ScriptScanProbe> => {
    const site = verifiedSiteOf(scan);
    const start = startPage(scan);

    if ("reason" in site || start === undefined) {
        return "reason" in site ? site : { reason: "start-page" };
    }

    const addresses = parsedBody(start)
        .subresources.filter((entry) => entry.kind === "script")
        .map((entry) => sameOriginUrl(entry.url, start.finalUrl))
        .filter((url): url is string => url !== undefined);

    return probeScripts(site.origin, addresses, { ...(budgetMs !== undefined && { budgetMs }), ...(fetch !== undefined && { fetch }) });
};

export { probeScriptScan, probeScripts };
export type { ScriptProbeOptions };
