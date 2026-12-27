import type { Fetcher, FetchOptions } from "@/lib/site-check/fetch.server";
import { createFetcher } from "@/lib/site-check/fetch.server";
import type { ExposedFilesProbe, HttpScan, NotRunReason, ProbedPath } from "@/lib/site-check/http-types";
import type { ProbeFile } from "@/lib/site-check/probe/exposed-files";
import { classify, EXPOSED_FILES, PROBE_BYTES, SECURITY_TXT_FILES } from "@/lib/site-check/probe/exposed-files";
import { hostWithoutWww, pagesWithRole, startPage } from "@/lib/site-check/scan/scan";

/**
 * The probe of fixed paths of a check of a verified domain (`exposed-files.ts` holds the list and the verdicts): at most 12 requests, each a GET for the first
 * bytes, through the guarded fetcher of the check and its ledger. No redirect is followed. The answer of a path is judged and dropped on the spot: the
 * result holds the path and the verdict, never a byte, a header or a status of what the site sent, and nothing here writes a log line.
 */

/** The time the probe may take at most, and the longest a single request may take. */
const PROBE_BUDGET_MS = 6000;
const PROBE_REQUEST_MS = 4000;
/** Requests in flight to the site: the probe is polite, it is not in a hurry. */
const PROBE_CONCURRENCY = 2;

interface ProbeOptions {
    /** The time left in the check, in milliseconds; the probe takes at most `PROBE_BUDGET_MS` of it. Without it, the whole budget. */
    budgetMs?: number | undefined;
    /** The network seams of the check's page loads (the transport and the resolver, which a test replaces). */
    fetch?: FetchOptions | undefined;
    /** The first bytes of the page the site answered for an address that does not exist, when the scan has it: an answer that is the same page is a soft 404. */
    softNotFound?: Buffer | undefined;
}

const probeFile = async (fetcher: Fetcher, origin: string, file: ProbeFile, softNotFound: Buffer | undefined): Promise<ProbedPath> => {
    const outcome = await fetcher.get(`${origin}${file.path}`, "probe", { bytes: true, noRedirect: true, range: PROBE_BYTES });

    if ("incomplete" in outcome) {
        return { kind: file.kind, outcome: "not-tested", path: file.path, reason: outcome.incomplete.reason };
    }

    const { page } = outcome;
    // The bytes of the answer live in this scope only: the verdict is all that is kept.
    const verdict = classify(
        file,
        { bytes: (page.bytes ?? Buffer.alloc(0)).subarray(0, PROBE_BYTES), headers: page.headers, status: page.status, truncated: page.truncated === true },
        Date.now(),
        softNotFound,
    );

    return {
        ...(verdict.facts !== undefined && { facts: verdict.facts }),
        kind: file.kind,
        outcome: verdict.outcome,
        path: file.path,
        ...(verdict.reason !== undefined && { reason: verdict.reason }),
    };
};

/**
 * Asks for the fixed paths on `origin`, the one the start page landed on. The legacy security.txt location is asked for only when the first has no file. Never throws:
 * a failure is a probe that did not run.
 */
const probeExposedFiles = async (origin: string, { budgetMs = PROBE_BUDGET_MS, fetch, softNotFound }: ProbeOptions = {}): Promise<ExposedFilesProbe> => {
    if (budgetMs <= 0) {
        return { reason: "deadline" };
    }

    const fetcher = createFetcher({
        ...fetch,
        concurrency: PROBE_CONCURRENCY,
        concurrencyPerHost: PROBE_CONCURRENCY,
        deadlineMs: Math.min(budgetMs, PROBE_BUDGET_MS),
        maxBodyBytes: PROBE_BYTES,
        requestTimeoutMs: PROBE_REQUEST_MS,
    });

    try {
        const [first, legacy] = SECURITY_TXT_FILES;
        const exposed = await Promise.all(EXPOSED_FILES.map(async (file) => probeFile(fetcher, origin, file, softNotFound)));
        const wellKnown = first === undefined ? undefined : await probeFile(fetcher, origin, first, softNotFound);
        const legacyEntry = wellKnown?.outcome === "absent" && legacy !== undefined ? await probeFile(fetcher, origin, legacy, softNotFound) : undefined;

        return { entries: [...exposed, ...(wellKnown === undefined ? [] : [wellKnown]), ...(legacyEntry === undefined ? [] : [legacyEntry])], origin };
    } catch {
        return { reason: "error" };
    } finally {
        fetcher.dispose();
    }
};

/** The site the probes of a verified check ask: the origin the start page landed on and the first bytes of the page the scan got for an address that does not exist. */
interface VerifiedSite {
    origin: string;
    /** The soft-404 baseline: an answer that is the same page is no file. */
    softNotFound: Buffer | undefined;
    /** The address the start page was read at. */
    startUrl: string;
}

/**
 * The site a probe may ask, or the reason it may not: only when the start page was read and answered 200 (otherwise there is no site to ask about) and landed on the host that was asked for or its
 * `www.` twin. Verification proves that exact host and nothing next to it, so a start page that moved to a sibling host (`alice.example.app` to `bob.example.app`) gets no request and the reason is
 * `other-host`. The page the scan got for an address that does not exist is the soft-404 baseline.
 */
const verifiedSiteOf = (scan: HttpScan): VerifiedSite | { reason: NotRunReason } => {
    const start = startPage(scan);

    if (start === undefined || start.status !== 200 || !URL.canParse(start.finalUrl)) {
        return { reason: "start-page" };
    }

    if (!URL.canParse(scan.origin) || hostWithoutWww(new URL(start.finalUrl).hostname) !== hostWithoutWww(new URL(scan.origin).hostname)) {
        return { reason: "other-host" };
    }

    const [notFound] = pagesWithRole(scan, "not-found");

    return {
        origin: new URL(start.finalUrl).origin,
        softNotFound: notFound?.status === 200 ? Buffer.from(notFound.body).subarray(0, PROBE_BYTES) : undefined,
        startUrl: start.finalUrl,
    };
};

/**
 * The probe of a scan, on the origin the start page landed on (`verifiedSiteOf`). `until` is the instant in milliseconds by which the check must be done; with none left the probe does not run.
 */
const probeScan = async (scan: HttpScan, { fetch, until }: { fetch?: FetchOptions | undefined; until?: number | undefined }): Promise<ExposedFilesProbe> => {
    const site = verifiedSiteOf(scan);

    if ("reason" in site) {
        return site;
    }

    return probeExposedFiles(site.origin, { budgetMs: until === undefined ? undefined : until - Date.now(), fetch, softNotFound: site.softNotFound });
};

export type { ProbeOptions, VerifiedSite };
export { PROBE_BUDGET_MS, probeExposedFiles, probeScan, verifiedSiteOf };
