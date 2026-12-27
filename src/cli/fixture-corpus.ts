import { pathToFileURL } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";

import { findLocalBrowser } from "@/lib/local-browser";
import { createBrowserSource } from "@/lib/site-check/capture/browser-source";
import { endsWithinLimit, FIXTURE_SITES } from "@/lib/site-check/reference/fixture-sites";
import type { FixtureSite } from "@/lib/site-check/reference/fixture-sites";
import type { FullCheck } from "@/lib/site-check/reference/full-check";
import { runFullCheck } from "@/lib/site-check/reference/full-check";
import { startRootSite } from "@/lib/site-check/reference/root-site";
import type { RuleStates } from "@/lib/site-check/reference/run";
import { runVariant } from "@/lib/site-check/reference/run";
import { startReferenceServer } from "@/lib/site-check/reference/server";
import type { Variant } from "@/lib/site-check/reference/variants";
import { VARIANTS } from "@/lib/site-check/reference/variants";

/**
 * Runs the engine over the fixture sites, whose right answer is known from how each is built, and prints one table: fixture, expected, got, time and
 * pass or fail. `pnpm fixture-corpus [--only <part of a name>]... [--list]`. The banner variants (`reference/variants.ts`) run through the four consent captures
 * and every consent rule, as the reference suite does; the time and deadline sites (`reference/fixture-sites.ts`) run through the whole check, browsers
 * included, on a local port that the engine reaches through an explicit address policy. Nothing leaves this machine.
 * Exit code 0: every row passed or is a documented gap. 1: a row failed. 2: it did not run.
 */

interface Row {
    expected: string;
    fixture: string;
    got: string;
    ms: number;
    result: "FAIL" | "gap" | "pass";
}

const statesOf = (results: RuleStates): string =>
    Object.entries(results)
        .map(([id, states]) => `${id.replace("consent-", "")}=${states.join("+")}`)
        .join(" ") || "(no rule reports anything)";

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** A banner variant: the result of the four captures and the consent rules against the one that is right. */
const rowOfVariant = async (variant: Variant, origin: string, source: ReturnType<typeof createBrowserSource>): Promise<Row> => {
    const started = Date.now();
    const expected = variant.expect.disputed?.today ?? variant.expect.results;
    const outcome = await runVariant(`${origin}/${variant.name}/`, source);
    let result: Row["result"] = isDeepStrictEqual(outcome.results, expected) ? "pass" : "FAIL";
    let note = "";

    try {
        variant.expect.assertValues?.(outcome.findings);
    } catch (error) {
        result = "FAIL";
        note = ` (${messageOf(error)})`;
    }

    return {
        expected: `${statesOf(expected)}${variant.expect.disputed === undefined ? "" : " (disputed)"}`,
        fixture: variant.name,
        got: `${statesOf(outcome.results)}${note}`,
        ms: Date.now() - started,
        result,
    };
};

const gotOf = ({ diagnostics, report, requests, startLoaded }: FullCheck): string => {
    const notTested = Object.entries(diagnostics.reasons["not-tested"] ?? {})
        .map(([code, count]) => `${code} ${String(count)}`)
        .join(", ");

    const asked = Object.values(requests).reduce((sum, count) => sum + count, 0);

    return `start page ${startLoaded ? "read" : "not read"}; ${String(asked)} requests (start page ${String(requests["/"] ?? 0)}); ${String(report.findings.length)} findings; not tested: ${notTested || "-"}`;
};

/** A time or deadline site: its checks against the report of a full check, and the limit. An unmet check that now passes is a failure, so the list is kept honest. */
const rowOfSite = async (site: FixtureSite): Promise<Row> => {
    const server = await startRootSite(site.handler);

    try {
        const outcome = await runFullCheck(server.origin, { budget: site.sample, policy: server.policy, requests: server.requests });
        const failed: string[] = [];
        const gaps: string[] = [];

        for (const { name, run, unmet } of [{ name: "ends inside the limit", run: endsWithinLimit, unmet: undefined }, ...site.checks]) {
            try {
                run(outcome);

                if (unmet !== undefined) {
                    failed.push(`${name}: now met, drop its "unmet"`);
                }
            } catch (error) {
                (unmet === undefined ? failed : gaps).push(`${name}: ${messageOf(error)}`);
            }
        }

        const notes = [...failed, ...gaps.map((gap) => `gap, ${gap}`)];

        return {
            expected: site.expectation,
            fixture: site.name,
            got: `${gotOf(outcome)}${notes.length === 0 ? "" : `; ${notes.join("; ")}`}`,
            ms: outcome.ms,
            result: failed.length > 0 ? "FAIL" : gaps.length > 0 ? "gap" : "pass",
        };
    } finally {
        await server.close();
    }
};

const tableOf = (rows: ReadonlyArray<Row>): string =>
    [
        "| fixture | expected | got | time | result |",
        "| --- | --- | --- | --- | --- |",
        ...rows.map(({ expected, fixture, got, ms, result }) => `| ${fixture} | ${expected} | ${got} | ${(ms / 1000).toFixed(1)} s | ${result} |`),
    ].join("\n");

const run = async (argv: string[]): Promise<number> => {
    const { values } = parseArgs({ args: argv, options: { list: { type: "boolean" }, only: { multiple: true, type: "string" } } });
    const only = values.only?.map((part) => part.toLowerCase());
    const matches = (name: string): boolean => only === undefined || only.some((part) => name.toLowerCase().includes(part));
    const variants = VARIANTS.filter(({ name }) => matches(name));
    const sites = FIXTURE_SITES.filter(({ name }) => matches(name));

    if (values.list === true) {
        process.stdout.write(`${[...variants.map(({ name }) => `banner  ${name}`), ...sites.map(({ name }) => `deadline ${name}`)].join("\n")}\n`);

        return 0;
    }

    const browser = findLocalBrowser();

    if (browser === undefined) {
        process.stderr.write("No Chrome or Chromium was found on this machine.\n");

        return 2;
    }

    const rows: Row[] = [];
    // The banner variants first and the full checks after them, one browser job at a time.
    const server = variants.length > 0 ? await startReferenceServer(variants) : undefined;

    try {
        const source = createBrowserSource({ env: {}, findBrowser: () => browser, isProd: false, timeoutMs: 25_000 });

        for (const variant of variants) {
            // eslint-disable-next-line no-await-in-loop -- one browser job at a time
            rows.push(await rowOfVariant(variant, server?.origin ?? "", source));
        }
    } finally {
        await server?.close();
    }

    for (const site of sites) {
        // eslint-disable-next-line no-await-in-loop -- one browser job at a time
        rows.push(await rowOfSite(site));
    }

    process.stdout.write(`${tableOf(rows)}\n`);

    return rows.some(({ result }) => result === "FAIL") ? 1 : 0;
};

const isEntryPoint = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntryPoint) {
    process.exitCode = await run(process.argv.slice(2));
}
