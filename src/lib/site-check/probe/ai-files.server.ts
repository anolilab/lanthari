import type { Fetcher, FetchOptions } from "@/lib/site-check/fetch.server";
import { createFetcher } from "@/lib/site-check/fetch.server";
import type { AiFileKind, AiFilesProbe, AiProbedFile, HttpScan } from "@/lib/site-check/http-types";
import type { SkillRef } from "@/lib/site-check/probe/ai-files";
import { AGENT_FILE_BYTES, AGENT_FILES, AI_FILES, classifyAiFile, SHOP_FILES, TDMREP_BYTES } from "@/lib/site-check/probe/ai-files";
import { PROBE_BUDGET_MS, verifiedSiteOf } from "@/lib/site-check/probe/exposed-files.server";
import { SCRIPT_PROBE_BUDGET_MS } from "@/lib/site-check/probe/script-secrets";
import { secretKindOf } from "@/lib/site-check/probe/secrets";
import { pagesWithRole } from "@/lib/site-check/scan/scan";
import { shopSiteOf } from "@/lib/site-check/shop/site";

/**
 * The probe of the files that tell what a verified site offers AI assistants and agents (`ai-files.ts` holds the verdicts): through the guarded fetcher of the check and its ledger, made after the probe of
 * the exposed files and inside the same window of time (`PROBES_BUDGET_MS`). The requests: the three of the first version (`/llms.txt`, `/.well-known/tdmrep.json`, the start page for Markdown), six
 * well-known files of the standards for agents, two more for a site the check recognised as a shop, and then at most three skill files of an index that lists them, one request each: 14 at most, 9 for a site
 * that is no shop and has no skills index, 11 for a shop without one. No redirect is followed. The answer of a request is judged and dropped on the spot: the result holds the address and the verdict, never a byte, a header or a status of
 * what the site sent beyond the status of a failed request for Markdown, and nothing here writes a log line. What looks like a key or a token is named by its kind only (`probe/secrets.ts`).
 */

/** The time the requests may take at most when the exposed-files probe has used its whole window, and the longest a single request may take. */
const AI_PROBE_BUDGET_MS = 4000;
const AI_PROBE_REQUEST_MS = 4000;
/** The window the exposed-files probe and this one share: the check reserves it as a whole, and what the first probe leaves is this one's. */
const PROBES_BUDGET_MS = PROBE_BUDGET_MS + AI_PROBE_BUDGET_MS + SCRIPT_PROBE_BUDGET_MS;
/** Requests in flight to the site: the probe is polite, it is not in a hurry. The four of the checking terms. */
const AI_PROBE_CONCURRENCY = 4;

const MARKDOWN = "text/markdown";
/** The `Accept` header of a skill file: the file is Markdown. */
const SKILL_ACCEPT = "text/markdown, text/plain;q=0.9, */*;q=0.1";

interface AiProbeOptions {
    /** The time left in the window the probes share, in milliseconds; the probe takes at most that. Without it, `AI_PROBE_BUDGET_MS`. */
    budgetMs?: number | undefined;
    /** The network seams of the check's page loads (the transport and the resolver, which a test replaces). */
    fetch?: FetchOptions | undefined;
    /** True when the check recognised a shop: the files of the commerce protocols are asked for then, and for no other site. */
    isShop?: boolean | undefined;
    /** The first bytes of the page the site answered for an address that does not exist, when the scan has it: an answer that is the same page is a soft 404. */
    softNotFound?: Buffer | undefined;
    /** The page the site redirects an address that does not exist to: a file redirected to that same page is no file. Any other redirect is no file either, and is noted. */
    missingTarget?: string | undefined;
}

interface Request {
    accept?: string | undefined;
    /** The most bytes of the answer the verdict reads; a longer answer counts as cut. */
    cap?: number | undefined;
    digest?: string | undefined;
    kind: AiFileKind;
    url: string;
}

const askFor = async (
    fetcher: Fetcher,
    origin: string,
    request: Request,
    { missingTarget, softNotFound }: Pick<AiProbeOptions, "missingTarget" | "softNotFound">,
): Promise<{ entry: AiProbedFile; skills?: SkillRef[] | undefined }> => {
    const { accept, cap, digest, kind, url } = request;
    // Only the header that makes the request different: a range or another encoding could be what a server turns down. The read stops at the body cap.
    const outcome = await fetcher.get(url, "probe", { ...(accept !== undefined && { accept }), bytes: true, noRedirect: true });

    if ("incomplete" in outcome) {
        return { entry: { kind, outcome: "not-tested", path: url, reason: outcome.incomplete.reason } };
    }

    const { page } = outcome;

    if (
        missingTarget !== undefined &&
        kind !== "markdown" &&
        page.status >= 300 &&
        page.status < 400 &&
        URL.parse(page.headers["location"] ?? "", url)?.href === missingTarget
    ) {
        return { entry: { kind, outcome: "absent", path: url } };
    }

    // The bytes of the answer live in this scope only: the verdict is all that is kept.
    const bytes = page.bytes ?? Buffer.alloc(0);
    const verdict = classifyAiFile(
        kind,
        { bytes, headers: page.headers, status: page.status, truncated: page.truncated === true || (cap !== undefined && bytes.length > cap) },
        softNotFound,
        { origin, url },
        digest,
    );
    // What looks like a key or a token is looked for in a file that is there, and only its kind is kept.
    const secret = verdict.outcome === "found" && kind !== "markdown" ? secretKindOf(bytes.toString("utf8")) : undefined;
    const facts = { ...verdict.facts, ...(secret !== undefined && { secret }) };

    return {
        entry: {
            ...(Object.keys(facts).length > 0 && { facts }),
            kind,
            outcome: verdict.outcome,
            path: url,
            ...(verdict.reason !== undefined && { reason: verdict.reason }),
        },
        skills: verdict.skills,
    };
};

/**
 * Asks for the files on `origin` and the start page at `startUrl` for Markdown. The first three requests (the files of the first version) come first, so that a short window never takes them from a check that
 * had them. Never throws: a failure is a probe that did not run.
 */
const probeAiFiles = async (
    origin: string,
    startUrl: string,
    { budgetMs = AI_PROBE_BUDGET_MS, fetch, isShop, missingTarget, softNotFound }: AiProbeOptions = {},
): Promise<AiFilesProbe> => {
    if (budgetMs <= 0) {
        return { reason: "deadline" };
    }

    const fetcher = createFetcher({
        ...fetch,
        concurrency: AI_PROBE_CONCURRENCY,
        concurrencyPerHost: AI_PROBE_CONCURRENCY,
        deadlineMs: Math.min(budgetMs, PROBES_BUDGET_MS),
        maxBodyBytes: AGENT_FILE_BYTES,
        requestTimeoutMs: AI_PROBE_REQUEST_MS,
    });
    const common = { missingTarget, softNotFound };

    try {
        const requests: Request[] = [
            ...AI_FILES.map((file): Request => ({ cap: file.kind === "tdmrep" ? TDMREP_BYTES : undefined, kind: file.kind, url: `${origin}${file.path}` })),
            { accept: MARKDOWN, kind: "markdown", url: startUrl },
            ...[...AGENT_FILES, ...(isShop === true ? SHOP_FILES : [])].map((file): Request => ({
                accept: file.accept,
                cap: AGENT_FILE_BYTES,
                kind: file.kind,
                url: `${origin}${file.path}`,
            })),
        ];
        const first = await Promise.all(
            requests.map(async (request) => askFor(fetcher, origin, request, request.kind === "markdown" ? { softNotFound } : common)),
        );
        // The skill files an index lists, which are asked for only when the index is one of the version with digests and valid.
        const skills = first.flatMap((answer) => answer.skills ?? []);
        const second = await Promise.all(
            skills.map(async (skill) =>
                askFor(fetcher, origin, { accept: SKILL_ACCEPT, cap: AGENT_FILE_BYTES, digest: skill.digest, kind: "skill-file", url: skill.url }, common),
            ),
        );

        return { entries: [...first, ...second].map((answer) => answer.entry), ...(isShop === true && { isShop: true as const }), origin };
    } catch {
        return { reason: "error" };
    } finally {
        fetcher.dispose();
    }
};

/**
 * The probe of a scan, under the same conditions as the probe of the exposed files (`verifiedSiteOf`): the start page was read and answered 200, on the verified host. `until` is the instant in
 * milliseconds by which the probes must be done, and `windowEndsAt` the end of the window the two probes share: this one may use what the first left of it, never less than its own part
 * (`AI_PROBE_BUDGET_MS`) and never past `until`. With none left the probe does not run. `isShop` says whether the check treats the site as a shop (the pages look like one, or the owner said it sells online); without it the pages decide.
 */
const probeAiScan = async (
    scan: HttpScan,
    {
        fetch,
        isShop,
        until,
        windowEndsAt,
    }: { fetch?: FetchOptions | undefined; isShop?: boolean | undefined; until?: number | undefined; windowEndsAt?: number | undefined },
): Promise<AiFilesProbe> => {
    const site = verifiedSiteOf(scan);

    if ("reason" in site) {
        return site;
    }

    const missing = pagesWithRole(scan, "not-found").find((page) => page.status === 200 && (page.chain?.length ?? 0) > 0);
    const now = Date.now();
    const shared = windowEndsAt === undefined ? AI_PROBE_BUDGET_MS : Math.max(AI_PROBE_BUDGET_MS, windowEndsAt - now);
    const remaining = until === undefined ? shared : Math.min(shared, until - now);

    return probeAiFiles(site.origin, site.startUrl, {
        budgetMs: remaining,
        fetch,
        isShop: isShop ?? shopSiteOf(scan).detection.isShop,
        missingTarget: missing?.finalUrl,
        softNotFound: site.softNotFound,
    });
};

export type { AiProbeOptions };
export { AI_PROBE_BUDGET_MS, probeAiFiles, probeAiScan, PROBES_BUDGET_MS };
