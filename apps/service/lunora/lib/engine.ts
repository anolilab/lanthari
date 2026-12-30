/**
 * The engine port. A run asks "check this origin" and gets a report or a fixed error code; how the check is
 * executed is the adapter's business. Today's adapter calls an HTTP server (`ENGINE_URL`): the local engine
 * for development. The Cloudflare Container adapter implements the same function (plan 009, Part 6).
 *
 * Errors carry fixed codes only; raw engine messages never reach a customer.
 */
import type { CheckHeader } from "./check-header.js";
import { checkHeaderOf } from "./check-header.js";
import type { EngineReport } from "./findings.js";
import type { StoredVisit } from "./crawler-visit.js";
import { outcomesOf } from "./crawler-visit.js";
import type { CountryArea, LegalArea } from "./legal-area.js";
import type { LinkReport, LinkRotation } from "./link-list.js";
import type { LoginResult } from "./site-login.js";
import { LOGIN_RESULTS } from "./site-login.js";
import { parseEngineReport } from "./findings.js";
import type { EngineShot } from "./shot-image.js";
import { evidenceContentType, isEvidencePath } from "./evidence-paths.js";
import { isRecord, parseShots } from "./shot-image.js";

/**
 * `site_unreachable`: the engine ran, but the site's start page did not load, so every rule ran on nothing. `robots_blocked`: the check asked the engine to follow the
 * site's robots.txt (`respectRobots`), and the file closes the start page to the checker; nothing was read, which is the site's own choice and no failure. `robots_unreadable`: the same, and
 * the file answers with a server error or not at all, which only the site's operator can mend (a section for the checker's name would not help).
 */
export type EngineErrorCode = "engine_bad_response" | "engine_refused" | "engine_timeout" | "engine_unavailable" | "engine_unconfigured" | "robots_blocked" | "robots_unreadable" | "site_unreachable";

export class EngineError extends Error {
    readonly code: EngineErrorCode;

    constructor(code: EngineErrorCode) {
        super(code);
        this.code = code;
    }
}

/** The pages of a site as the engine lists them: the whole list, the pages it read and the pages whose findings it could settle. */
export interface EngineInventory {
    /** The pages the accessibility scan scanned, sample and batches together (`ReportedInventory.a11yScanned` in the engine). Missing when the engine's browser scan did not run, and from an older engine (see `scannedPagesOf`). */
    a11yScanned?: string[];
    /** The pages this check tried to read, as listed: the ones it read, and the ones that did not answer or could not be read. They move to the back of the rotation. */
    attempted: string[];
    /** The pages this check could judge, written as in a finding's `page` (where the page ended up after redirects). */
    judged: string[];
    /** The addresses of the list this check read. */
    read: string[];
    /**
     * For a rule that reads a browser result of its own, the pages that result judged (`ReportedInventory.ruleJudged` in the engine). Missing
     * from an engine that does not send it, which judges no page for these rules.
     */
    ruleJudged: Record<string, string[]>;
    source: "links" | "sitemap";
    /** The list is cut at its cap, or the sitemap was, or an entry of it could not be taken in. */
    truncated: boolean;
    urls: { lastmod?: string; section: string; url: string }[];
}

/** A stored login as the engine takes it. The password is in `credentials` only: it goes into the request body and nowhere else. */
export interface EngineLoginCredentials {
    loginUrl: string;
    password: string;
    passwordSelector?: string | undefined;
    submitSelector?: string | undefined;
    successCheck: { kind: "selector" | "url-prefix"; value: string };
    username: string;
    usernameSelector?: string | undefined;
}

/** What a run tells the engine about the site's stored login: the details and the pages, or why it does not ask for the login this time. */
export type EngineLogin = { credentials: EngineLoginCredentials; paths: string[] } | { skipped: "paused" | "unreadable" | "unsafe-link" };

/** A page as `POST /accessibility` answers it. The service hands it back to the engine unread, so its fields are not typed here. */
export type EngineA11yPage = Readonly<Record<string, unknown>>;

/** What `POST /accessibility` takes: the verified site and 1 to 60 addresses of it to scan in the browser, one to three at a time. Nothing else of a check runs. */
export interface EngineAccessibilityInput {
    /** The site's check header, as `EngineInput.checkHeader`: a batch reads the verified site's own pages for a verified check. Never logged, stored or put into an error. */
    checkHeader?: CheckHeader | undefined;
    origin: string;
    pages: string[];
    /** Ask for a picture of the first element of each violated rule, as the check does (`screenshots` of `EngineInput`); sent only when true. */
    screenshots?: boolean | undefined;
    tabs?: number | undefined;
}

/** What `POST /accessibility` answers: the pages it scanned and the addresses it started on (and, when asked, their pictures in `shots`), or the scan's error code. */
export type EngineAccessibilityOutput = { attempted: string[]; ms: number; pages: EngineA11yPage[]; shots?: unknown[] } | { error: "browser_unavailable" | "load_failed" | "no_pages" };

export interface EngineInput {
    /**
     * The pages the accessibility batches of this run read, at most 500, as `POST /accessibility` answered them. The engine joins them to its
     * accessibility scan of the sample; they are never judged alone. Left out of the request when empty.
     */
    a11yPages?: EngineA11yPage[] | undefined;
    /** Pages to read in full in all, by the plan. */
    budget: number;
    locale: "de" | "en";
    /**
     * Whose law the owner says binds the site, when it is not Germany. Sent as `area`; left out for Germany and for a site with none, so the
     * request of such a site is the one an engine from before the setting takes. An engine that does not know the field checks the site as German.
     */
    legalArea?: LegalArea | undefined;
    /**
     * The countries whose own rules the check asks for (`areaRulesFor`). Sent as `areaRules` with the area; left out when none is, so the request is
     * the one an engine that does not know the field takes.
     */
    areaRules?: ReadonlyArray<CountryArea> | undefined;
    /** Same-site addresses the owner named for the imprint or the privacy policy; sent as `legalPageUrls` and left out when none is set. */
    legalPageUrls?: { imprint?: string; privacy?: string } | undefined;
    /**
     * The owner's statement that a Swiss site is offered to people in the EU or observes them. Sent as `euTarget: true` with the area `ch` and its rules on
     * (`runs.ts`), left out otherwise, so the request is the one an engine that does not know the field takes.
     */
    euTarget?: boolean | undefined;
    /**
     * The site's secret check header (`X-Lanthari-Check`), so its owner can let the check through bot protection. Only a verified site's check sends it
     * (`runs.ts`, the condition of `exposedFiles`); never the free check. Sent as `checkHeader` and otherwise left out, so an engine that does not know the
     * field takes the request it always took. Never logged, stored in a run, shown or put into an error.
     */
    checkHeader?: CheckHeader | undefined;
    /**
     * The visit under AI crawlers' names (`lib/crawler-visit.ts`), for a verified site's check only: `due` asks the engine to make it, with the time the service claimed it (the day the report names);
     * `last` is the result the service holds, which the row shows when no visit is made. Sent as `crawlerVisit` and otherwise left out, so an engine that does not know the field takes the request it always
     * took and makes no visit. Never sent with `respectRobots`.
     */
    crawlerVisit?: { due?: { at: number } | undefined; last?: StoredVisit | undefined } | undefined;
    /** The site's stored login, when it has one. Never logged, stored or put into an error. */
    login?: EngineLogin | undefined;
    origin: string;
    /**
     * Ask the engine to probe the fixed paths of the exposed-files rules (at most 12, the first bytes only). Only a verified site's check asks: the probe reads addresses no link names,
     * which only the site's owner may have read. Sent as `exposedFiles: true` and otherwise left out; the engine ignores it together with `respectRobots`.
     */
    exposedFiles?: boolean | undefined;
    /** The links the site's list holds (`lib/link-list.ts`): the window to ask first and the broken ones to carry. Without it the check asks only for the links of the pages it reads. */
    links?: LinkRotation | undefined;
    /** Same-origin paths always checked besides the engine's own sample. */
    pinned: string[];
    /**
     * Have the engine follow the site's robots.txt on every page, the start page included. Only the one-off free check asks, which needs no proof of the domain
     * (`http.ts`); a verified site's check never does. Sent as `respectRobots: true` and otherwise left out, so every other request is the one an engine from before the flag takes.
     * An engine that answers a request with it and does not say it followed the file (`robotsApplied`) is not trusted: that answer is an `engine_unavailable`, and nothing is read ungated.
     */
    respectRobots?: true | undefined;
    /** Addresses to read after the section pages, in order: the ones never read, then the ones read longest ago. */
    rotation: string[];
    /**
     * Ask the engine for a picture of the first element of each violated accessibility rule of the sample's pages (at most 30, `lib/shots.ts`).
     * Only a verified site's own check asks: never the free one-off check, which has no bucket to keep them in.
     */
    screenshots?: boolean | undefined;
    /** Ask for one JPEG screenshot of each settled consent state for the evidence package; sent only for a verified site's own check. */
    evidence?: boolean | undefined;
}

/** What the engine says one page it read says of itself. The content facts are all there or none: a page that could not be judged carries its status alone. */
export interface EnginePageFact {
    canonical?: string;
    robots?: string;
    status: number;
    title?: string;
    url: string;
    vendors?: string[];
}

/** The text of the privacy policy or the imprint, as lines. */
export interface EngineLegalText {
    kind: "imprint" | "privacy";
    lines: string[];
    truncated: boolean;
    url: string;
}

/** The facts of the pages a check read (`pageFactsOf` of the engine). `version` names how they were made; the service takes another one as a new baseline. */
export interface EnginePageFacts {
    pages: EnginePageFact[];
    texts: EngineLegalText[];
    version: number;
}

/** One evidence artifact the engine sends: a redacted HAR or a state screenshot, base64 under a relative path. */
export interface EngineEvidenceFile {
    base64: string;
    contentType: string;
    path: string;
}

export interface EngineOutput {
    /** Evidence files for the run's package: redacted HARs per consent state and state screenshots. Not part of the report; the service stores them beside the pictures. */
    evidence?: EngineEvidenceFile[] | undefined;
    /** What the engine says of the visit it made, read defensively: the outcome for each crawler. Missing when the engine made none or said nothing usable: a missing field means nothing, and the service gives the claim back. */
    crawlerVisit?: StoredVisit["outcomes"] | undefined;
    inventory?: EngineInventory | undefined;
    /** What the login came to, when the engine made one: a fixed code. */
    login?: LoginResult | undefined;
    /** The login step ran in the engine and gave no answer (it threw or ran out of time): the engine did reach the login, so this is not an unreachable engine. */
    loginTimedOut?: true | undefined;
    /** What the pages that were read say of themselves; missing when the engine sent none or none that could be read. */
    pageFacts?: EnginePageFacts | undefined;
    /** What the link check asked and found; missing when the engine sent none or none that could be read. */
    links?: LinkReport | undefined;
    ms: number;
    report: EngineReport;
    /** The pictures the engine took, checked and decoded; only when the request asked for them, and none otherwise. Not part of the report: the run stores them (`storeShots`). */
    shots?: EngineShot[] | undefined;
}

const MAX_EVIDENCE_FILES = 8;
const MAX_EVIDENCE_BASE64 = 700_000;

/** Evidence files from the engine answer, kept only when path, base64 length and content type are of the expected shape; never more than eight. */
export const parseEvidenceFiles = (value: unknown): EngineEvidenceFile[] => {
    if (!Array.isArray(value)) {
        return [];
    }

    const seen = new Set<string>();
    const files: EngineEvidenceFile[] = [];

    for (const entry of value.slice(0, MAX_EVIDENCE_FILES)) {
        if (typeof entry !== "object" || entry === null) {
            continue;
        }

        const { base64, contentType, path } = entry as { base64?: unknown; contentType?: unknown; path?: unknown };

        if (
            typeof path !== "string" ||
            !isEvidencePath(path) ||
            seen.has(path) ||
            typeof base64 !== "string" ||
            base64.length === 0 ||
            base64.length > MAX_EVIDENCE_BASE64 ||
            !/^[A-Za-z0-9+/]+={0,2}$/u.test(base64)
        ) {
            continue;
        }

        const expected = evidenceContentType(path);

        if (expected === undefined || contentType !== expected) {
            continue;
        }

        seen.add(path);
        files.push({ base64, contentType: expected, path });
    }

    return files;
};

const MAX_URLS = 10_000;
const MAX_LISTED = 500;
/** Longest address taken in; a finding's page is cut at the same length (`MAX_PAGE_LENGTH` in `findings.ts`), so a cut address still matches it. */
const MAX_ADDRESS = 2048;

/** The strings of a list, at most `limit`. An address that is too long is shortened (`cut`) or left out (`drop`); anything that is not a string is left out. */
const stringsOf = (value: unknown, limit: number, cut: "cut" | "drop"): string[] =>
    (Array.isArray(value) ? value : [])
        .filter((entry): entry is string => typeof entry === "string" && (cut === "cut" || entry.length <= MAX_ADDRESS))
        .map((entry) => entry.slice(0, MAX_ADDRESS))
        .slice(0, limit);

const isEntry = (entry: unknown): entry is { lastmod?: string | null; section: string; url: string } =>
    typeof entry === "object" &&
    entry !== null &&
    typeof (entry as { url?: unknown }).url === "string" &&
    (entry as { url: string }).url.length <= MAX_ADDRESS &&
    typeof (entry as { section?: unknown }).section === "string" &&
    (entry as { section: string }).section.length <= MAX_ADDRESS &&
    (typeof (entry as { lastmod?: unknown }).lastmod === "string" || (entry as { lastmod?: unknown }).lastmod === undefined || (entry as { lastmod?: unknown }).lastmod === null);

/**
 * Reads the engine's page list defensively. An entry that is not its shape, or an address that is too long, is left out on its own,
 * never the whole list; and a list that lost an entry says it is cut (`truncated`), so nothing is closed from it as if it were whole.
 * Only an answer with no usable shape at all is `undefined`: then the check judges no page (see `settleSite`).
 */
const MAX_RULE_LISTS = 40;

/** The per-rule lists of judged pages, at most `MAX_RULE_LISTS` of them. An entry that is not a list of strings is left out; the rule then judges no page. */
const ruleListsOf = (value: unknown): Record<string, string[]> =>
    typeof value !== "object" || value === null || Array.isArray(value)
        ? {}
        : Object.fromEntries(
              Object.entries(value)
                  .filter(([rule, list]) => rule.length <= 100 && Array.isArray(list))
                  .slice(0, MAX_RULE_LISTS)
                  .map(([rule, list]) => [rule, stringsOf(list, MAX_LISTED, "cut")]),
          );

export const parseInventory = (value: unknown): EngineInventory | undefined => {
    if (typeof value !== "object" || value === null) {
        return undefined;
    }

    const { a11yScanned, attempted, judged, read, ruleJudged, source, truncated, urls } = value as Record<string, unknown>;

    if ((source !== "links" && source !== "sitemap") || typeof truncated !== "boolean" || !Array.isArray(urls) || !Array.isArray(judged) || !Array.isArray(read)) {
        return undefined;
    }

    // A judged address is cut, not left out, as a finding's page is: a left-out one would never settle its finding.
    const judgedPages = stringsOf(judged, MAX_LISTED, "cut");
    const readPages = stringsOf(read, MAX_LISTED, "drop");
    // An engine that does not say what it tried (an older one) has at least tried what it read.
    const attemptedPages = Array.isArray(attempted) ? stringsOf(attempted, MAX_LISTED * 2, "drop") : readPages;
    const entries = urls.slice(0, MAX_URLS).filter((entry) => isEntry(entry));

    return {
        ...(Array.isArray(a11yScanned) && { a11yScanned: stringsOf(a11yScanned, MAX_LISTED, "cut") }),
        attempted: attemptedPages,
        judged: judgedPages,
        read: readPages,
        ruleJudged: ruleListsOf(ruleJudged),
        source,
        truncated: truncated || entries.length !== urls.length,
        urls: entries.map(({ lastmod, section, url }) => (typeof lastmod === "string" ? { lastmod: lastmod.slice(0, 40), section, url } : { section, url })),
    };
};

const ASKED_STATES: ReadonlySet<string> = new Set(["broken", "excluded", "ok", "unanswered", "unclear"]);
const MAX_ASKED = 400;
/** The longest page address of a row of the link list; the engine sends longer ones shortened. */
const MAX_PAGE_ADDRESS = 512;
const MAX_DROPPED = 800;
const MAX_FOUND_TARGETS = 3000;
const MAX_FOUND_PAGES = 200;

/**
 * Reads what the engine says about the links of a check defensively: an entry that is not its shape is left out on its own, an address
 * that is too long is left out (a cut one would be another address), and each list is cut at a cap. Undefined when the answer has no
 * usable shape: the check then changes nothing in the link list.
 */
export const parseLinkReport = (value: unknown): LinkReport | undefined => {
    if (!isRecord(value) || !Array.isArray(value.asked) || !Array.isArray(value.found) || !Array.isArray(value.dropped)) {
        return undefined;
    }

    const address = (entry: unknown): entry is string => typeof entry === "string" && entry.length <= MAX_ADDRESS;
    const asked = value.asked.slice(0, MAX_ASKED).flatMap((entry): LinkReport["asked"] => {
        if (!isRecord(entry) || !address(entry.url) || typeof entry.isInternal !== "boolean" || typeof entry.state !== "string" || !ASKED_STATES.has(entry.state)) {
            return [];
        }

        return [
            {
                isInternal: entry.isInternal,
                pages: (Array.isArray(entry.pages) ? entry.pages : []).filter((page): page is string => typeof page === "string" && page.length <= MAX_PAGE_ADDRESS).slice(0, 3),
                ...(typeof entry.problem === "string" ? { problem: entry.problem.slice(0, 20) } : {}),
                requests: typeof entry.requests === "number" && Number.isSafeInteger(entry.requests) ? Math.min(Math.max(entry.requests, 0), 20) : 0,
                state: entry.state as LinkReport["asked"][number]["state"],
                ...(typeof entry.status === "number" && Number.isSafeInteger(entry.status) ? { status: entry.status } : {}),
                url: entry.url,
            },
        ];
    });
    let room = MAX_FOUND_TARGETS;
    const found = value.found.slice(0, MAX_FOUND_PAGES).flatMap((entry): LinkReport["found"] => {
        if (!isRecord(entry) || !address(entry.page) || !Array.isArray(entry.targets)) {
            return [];
        }

        const targets = entry.targets.filter((target) => address(target)).slice(0, room);

        room -= targets.length;

        return [{ page: entry.page, targets }];
    });
    const dropped = value.dropped.slice(0, MAX_DROPPED).flatMap((entry): LinkReport["dropped"] => (isRecord(entry) && address(entry.page) && address(entry.url) ? [{ page: entry.page, url: entry.url }] : []));

    return { asked, dropped, found, isFoundCut: value.isFoundCut === true || value.found.length > MAX_FOUND_PAGES };
};

const MAX_FACT_PAGES = 400;
const MAX_TITLE = 300;
const MAX_ROBOTS = 200;
const MAX_VENDORS = 50;
const MAX_VENDOR = 100;
const MAX_TEXT_LINES = 2000;
const MAX_TEXT_LINE = 600;
/** A stored text is at most this many bytes of lines (and a line feed each). */
export const MAX_TEXT_BYTES = 64 * 1024;

const textEncoder = new TextEncoder();

const factOf = (entry: unknown): EnginePageFact | undefined => {
    if (!isRecord(entry) || typeof entry.url !== "string" || entry.url.length > MAX_ADDRESS || typeof entry.status !== "number" || !Number.isInteger(entry.status) || entry.status < 100 || entry.status > 599) {
        return undefined;
    }

    const { canonical, robots, title, vendors } = entry;
    const isJudged =
        typeof title === "string" &&
        typeof robots === "string" &&
        typeof canonical === "string" &&
        Array.isArray(vendors) &&
        vendors.every((vendor) => typeof vendor === "string");

    return {
        status: entry.status,
        url: entry.url,
        ...(isJudged
            ? { canonical: canonical.slice(0, MAX_ADDRESS), robots: robots.slice(0, MAX_ROBOTS), title: title.slice(0, MAX_TITLE), vendors: [...new Set((vendors as string[]).map((vendor) => vendor.slice(0, MAX_VENDOR)))].slice(0, MAX_VENDORS) }
            : {}),
    };
};

const textOf = (entry: unknown): EngineLegalText | undefined => {
    if (!isRecord(entry) || (entry.kind !== "imprint" && entry.kind !== "privacy") || typeof entry.url !== "string" || entry.url.length > MAX_ADDRESS || !Array.isArray(entry.lines)) {
        return undefined;
    }

    const lines: string[] = [];
    let bytes = 0;
    let isCut = entry.truncated === true;

    for (const line of entry.lines.slice(0, MAX_TEXT_LINES)) {
        if (typeof line !== "string" || line === "") {
            continue;
        }

        const kept = line.slice(0, MAX_TEXT_LINE);

        bytes += textEncoder.encode(kept).length + 1;

        if (bytes > MAX_TEXT_BYTES) {
            isCut = true;

            break;
        }

        lines.push(kept);
    }

    return lines.length === 0 ? undefined : { kind: entry.kind, lines, truncated: isCut || entry.lines.length > MAX_TEXT_LINES, url: entry.url };
};

/**
 * Reads the engine's page facts defensively: an entry that is not its shape is left out on its own, and the texts are cut to their size.
 * Undefined when the answer has no usable shape: the check then records and compares nothing, and every page keeps what it had.
 */
export const parsePageFacts = (value: unknown): EnginePageFacts | undefined => {
    if (!isRecord(value) || !Array.isArray(value.pages) || !Array.isArray(value.texts) || typeof value.version !== "number" || !Number.isSafeInteger(value.version)) {
        return undefined;
    }

    const pages = value.pages.slice(0, MAX_FACT_PAGES).flatMap((entry): EnginePageFact[] => {
        const fact = factOf(entry);

        return fact === undefined ? [] : [fact];
    });
    const texts = value.texts.flatMap((entry): EngineLegalText[] => {
        const text = textOf(entry);

        return text === undefined ? [] : [text];
    });

    return { pages, texts: texts.filter((text, index) => texts.findIndex((other) => other.kind === text.kind) === index), version: value.version };
};

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const TIMEOUT_MS = 120_000;

const encoder = new TextEncoder();

/** The signature the engine verifies (`src/server/engine-auth.ts`): `v1=` and the hex HMAC-SHA256 of `<timestamp>.<body>` under the secret. */
export const signEngineRequest = async (secret: string, timestamp: string, body: string): Promise<string> => {
    const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { hash: "SHA-256", name: "HMAC" }, false, ["sign"]);
    const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${body}`)));

    return `v1=${Array.from(mac, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
};

/** The signature of a declared body length (`src/server/engine-auth.ts`): `v1l=` and the hex HMAC-SHA256 of `length:<timestamp>:<length>`, which the engine checks before it reads the body. */
export const signEngineLength = async (secret: string, timestamp: string, length: number): Promise<string> => {
    const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { hash: "SHA-256", name: "HMAC" }, false, ["sign"]);
    const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`length:${timestamp}:${String(length)}`)));

    return `v1l=${Array.from(mac, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
};

/** What the engine says about one alert it sent for us: the answer's status, or 0 and why there was none. */
export interface DeliverAnswer {
    reason?: "blocked" | "error" | "timeout";
    status: number;
}

/**
 * Has the engine send one alert to a customer's webhook (`POST /deliver`, signed like a check). The engine pins the connection to a
 * checked public address, so the Worker never opens a socket to an address a customer typed in. Never throws: an engine that
 * cannot be reached is an answer with no status.
 */
export const callEngineDeliver = async (
    fetchFn: Fetch,
    baseUrl: string | undefined,
    input: { body: string; headers: Record<string, string>; url: string },
    secret: string | undefined,
): Promise<DeliverAnswer> => {
    if (baseUrl === undefined || baseUrl === "" || secret === undefined || secret === "") {
        return { reason: "error", status: 0 };
    }

    const payload = JSON.stringify(input);

    try {
        const response = await fetchFn(`${baseUrl.replace(/\/$/, "")}/deliver`, {
            body: payload,
            headers: await headersFor(payload, secret),
            method: "POST",
            // The engine gives the destination 5 seconds; this covers its answer and the trip.
            signal: AbortSignal.timeout(12_000),
        });
        const answer = response.ok ? ((await response.json().catch(() => undefined)) as { reason?: unknown; status?: unknown } | undefined) : undefined;

        if (typeof answer?.status !== "number") {
            return { reason: "error", status: 0 };
        }

        const reason = answer.reason === "blocked" || answer.reason === "timeout" ? answer.reason : answer.status === 0 ? "error" : undefined;

        return { ...(reason === undefined ? {} : { reason }), status: answer.status };
    } catch {
        return { reason: "error", status: 0 };
    }
};

/**
 * The headers of a request to the engine, for the body `payload` as it is sent. Without a secret nothing is signed: a local engine without one answers
 * the request as it is. With one, the body's signature (`v1=`, which an engine from before the length was signed verifies as it always did) comes
 * with the body's length in bytes and its own signature, which the engine checks before it reads the body: without them it takes a body of a
 * small default size only. The headers are added to the old ones, so a service deployed before the engine is safe; the engine goes second.
 */
export const headersFor = async (payload: string, secret: string | undefined): Promise<Record<string, string>> => {
    const headers: Record<string, string> = { "content-type": "application/json" };

    if (secret !== undefined && secret !== "") {
        const timestamp = String(Date.now());
        const length = encoder.encode(payload).byteLength;

        headers["x-engine-timestamp"] = timestamp;
        headers["x-engine-signature"] = await signEngineRequest(secret, timestamp, payload);
        headers["x-engine-body-length"] = String(length);
        headers["x-engine-length-signature"] = await signEngineLength(secret, timestamp, length);
    }

    return headers;
};

/** A batch of `POST /accessibility` takes the engine's 45 s for its scan and the trip; the function it runs in ends at 60 s. */
export const BATCH_TIMEOUT_MS = 70_000;
/** Addresses in one batch: what `POST /accessibility` takes at most. */
export const MAX_BATCH_ADDRESSES = 60;

/** What one batch of `POST /accessibility` came to: the addresses it started on, and the pages it scanned as the engine made them (handed back to the check unread). */
export interface EngineBatch {
    attempted: string[];
    pages: EngineA11yPage[];
    /** The pictures of the batch's own pages, checked as the check's are (`parseShots`); present only when the call asked for them. */
    shots?: EngineShot[];
}

/**
 * Has the engine scan a batch of addresses in the browser alone (`POST /accessibility`, signed like a check). Never throws: a batch that
 * cannot be reached, is refused, errs or answers something that is not its shape is `undefined`, and the check goes on without it.
 */
export const callEngineAccessibility = async (fetchFn: Fetch, baseUrl: string | undefined, input: EngineAccessibilityInput, secret: string | undefined): Promise<EngineBatch | undefined> => {
    if (baseUrl === undefined || baseUrl === "") {
        return undefined;
    }

    const { checkHeader, ...rest } = input;
    const payload = JSON.stringify({ ...rest, ...checkHeaderField(checkHeader), ...(input.screenshots === true ? { screenshots: true } : { screenshots: undefined }) });

    try {
        const response = await fetchFn(`${baseUrl.replace(/\/$/, "")}/accessibility`, {
            body: payload,
            headers: await headersFor(payload, secret),
            method: "POST",
            redirect: "manual",
            signal: AbortSignal.timeout(BATCH_TIMEOUT_MS),
        });
        const body = response.ok ? ((await response.json().catch(() => undefined)) as { attempted?: unknown; error?: unknown; pages?: unknown; shots?: unknown } | undefined) : undefined;

        if (!isRecord(body) || body.error !== undefined || !Array.isArray(body.attempted) || !Array.isArray(body.pages) || body.pages.length > MAX_BATCH_ADDRESSES) {
            return undefined;
        }

        const pages = body.pages.filter((page): page is EngineA11yPage => isRecord(page) && typeof page["url"] === "string");
        // Only what was asked for is taken, and only a picture of a page this answer holds: nothing else can name one of this run's pictures.
        const own = new Set(pages.map((page) => page["url"]));

        return { attempted: stringsOf(body.attempted, MAX_BATCH_ADDRESSES, "drop"), pages, ...(input.screenshots === true ? { shots: parseShots(body.shots).filter((shot) => own.has(shot.page)) } : {}) };
    } catch {
        return undefined;
    }
};

/**
 * The area part of a check's request: left out for Germany and for a site with none, the list of countries when it is empty, and the statement
 * about the EU unless it is true for a Swiss site, so the request is the one an engine from before the setting takes. `runs.execute` decides
 * what applies (`resolveLegalArea`); these omissions keep the request itself minimal, whoever calls.
 */
const areaFields = (input: EngineInput): { area?: LegalArea; areaRules?: ReadonlyArray<CountryArea>; euTarget?: true } => {
    if (input.legalArea === undefined || input.legalArea === "de") {
        return {};
    }

    return {
        area: input.legalArea,
        ...(input.areaRules === undefined || input.areaRules.length === 0 ? {} : { areaRules: input.areaRules }),
        ...(input.legalArea === "ch" && input.euTarget === true ? { euTarget: true as const } : {}),
    };
};

/** The request field of a check header: only a header of the shape the engine accepts goes out (`checkHeaderOf`), so a value that is not one is dropped here too. The free check (`respectRobots`) never sends one, whatever the caller passes. */
const checkHeaderField = (header: CheckHeader | undefined): { checkHeader?: CheckHeader } => {
    const checked = header === undefined ? undefined : checkHeaderOf(header.value);

    return checked === undefined ? {} : { checkHeader: checked };
};

/** `secret` is `ENGINE_SECRET`, read by the caller: the engine answers only requests signed with it (or with its previous value). */
export const callHttpEngine = async (fetchFn: Fetch, baseUrl: string | undefined, input: EngineInput, secret?: string): Promise<EngineOutput> => {
    if (baseUrl === undefined || baseUrl === "") {
        throw new EngineError("engine_unconfigured");
    }

    const payload = JSON.stringify({ ...(input.a11yPages === undefined || input.a11yPages.length === 0 ? {} : { a11yPages: input.a11yPages }), ...areaFields(input), budget: input.budget, ...(input.respectRobots === true ? {} : checkHeaderField(input.checkHeader)), ...(input.respectRobots === true || (input.crawlerVisit?.due === undefined && input.crawlerVisit?.last === undefined) ? {} : { crawlerVisit: { ...(input.crawlerVisit.due === undefined ? {} : { due: input.crawlerVisit.due }), ...(input.crawlerVisit.last === undefined ? {} : { last: input.crawlerVisit.last }) } }), ...(input.exposedFiles === true ? { exposedFiles: true } : {}), ...(input.legalPageUrls === undefined ? {} : { legalPageUrls: input.legalPageUrls }), ...(input.links === undefined ? {} : { links: input.links }), locale: input.locale, ...(input.login === undefined ? {} : { login: input.login }), pinned: input.pinned, ...(input.respectRobots === true ? { respectRobots: true } : {}), rotation: input.rotation, ...(input.evidence === true ? { evidence: true } : {}), ...(input.screenshots === true ? { screenshots: true } : {}), url: input.origin });
    const headers = await headersFor(payload, secret);
    let response: Response;

    try {
        response = await fetchFn(`${baseUrl.replace(/\/$/, "")}/check`, {
            body: payload,
            headers,
            method: "POST",
            // A signed request is answered by the engine itself: a redirect from it is never followed, so the signature and a login in the body go nowhere else.
            // `manual`, not `error`: the Workers runtime refuses `error` and throws; a 3xx comes back as a response that is not `ok`.
            redirect: "manual",
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
    } catch (error) {
        // The cut-off is told apart from an engine that cannot be reached: a site that keeps the engine busy that long is not our outage.
        throw new EngineError(error instanceof Error && error.name === "TimeoutError" ? "engine_timeout" : "engine_unavailable");
    }

    if (!response.ok) {
        throw new EngineError("engine_unavailable");
    }

    const body = (await response.json().catch(() => undefined)) as { crawlerVisit?: unknown; elsewhere?: unknown; evidence?: unknown; inventory?: unknown; links?: unknown; login?: unknown; ms?: number; pageFacts?: unknown; refused?: string; report?: unknown; robotsApplied?: unknown; robotsBlocked?: unknown; shots?: unknown; startLoaded?: boolean } | undefined;

    if (body?.refused !== undefined) {
        throw new EngineError("engine_refused");
    }

    if (input.respectRobots === true) {
        // An engine from before the flag ignores it and reads the site whatever its robots.txt says: a check that must follow the file never takes such an answer. A rolling deploy fails the free check for a while instead.
        if (body?.robotsApplied !== true) {
            throw new EngineError("engine_unavailable");
        }

        if (body.robotsBlocked === "disallowed" || body.robotsBlocked === "unreadable") {
            throw new EngineError(body.robotsBlocked === "disallowed" ? "robots_blocked" : "robots_unreadable");
        }
    }

    // Without the start page the report says "not tested" for every rule: stored, it would read as a run that happened. An address that leads to another website is the
    // exception: the engine read nothing there, judged nothing, and its report is the one row that says so (naming the host), so that report is the answer.
    if (body?.startLoaded === false && typeof body.elsewhere !== "string") {
        throw new EngineError("site_unreachable");
    }

    const report = parseEngineReport(body?.report);

    if (report === undefined) {
        throw new EngineError("engine_bad_response");
    }

    const evidence = input.evidence === true ? parseEvidenceFiles(body?.evidence) : [];

    return {
        ...(evidence.length > 0 && { evidence }),
        ...(visitOutcomes(body?.crawlerVisit) === undefined ? {} : { crawlerVisit: visitOutcomes(body?.crawlerVisit) }),
        inventory: parseInventory(body?.inventory),
        links: parseLinkReport(body?.links),
        login: loginResultOf(body?.login),
        ...(loginTimedOutOf(body?.login) && { loginTimedOut: true as const }),
        ms: typeof body?.ms === "number" ? body.ms : 0,
        pageFacts: parsePageFacts(body?.pageFacts),
        report,
        ...(input.screenshots === true ? { shots: parseShots(body?.shots) } : {}),
    };
};

/** The outcomes of the visit as the engine sends them (`{ at, outcomes }`): only the outcomes are taken, the time is the service's own. */
const visitOutcomes = (value: unknown): StoredVisit["outcomes"] | undefined => (typeof value === "object" && value !== null ? outcomesOf((value as { outcomes?: unknown }).outcomes) : undefined);

/** The code of a login's result as the engine sends it (`{ outcome }`), or undefined for anything else. */
export const loginResultOf = (value: unknown): LoginResult | undefined => {
    const outcome = typeof value === "object" && value !== null ? (value as { outcome?: unknown }).outcome : undefined;

    return LOGIN_RESULTS.find((result) => result === outcome);
};

/** Whether the engine says its login step ran and gave no answer (`{ outcome: "unavailable", timedOut: true }`). */
const loginTimedOutOf = (value: unknown): boolean => typeof value === "object" && value !== null && (value as { timedOut?: unknown }).timedOut === true && loginResultOf(value) === "unavailable";

const LOOPBACK = new Set(["127.0.0.1", "::1", "[::1]", "localhost"]);

/**
 * Whether the link to the engine may carry a password. Signing does not encrypt, so the link must: `https:`, which a TLS front or a private
 * binding to the container gives, or plain `http:` on this machine in development. Anything else is not used, whatever `ENGINE_URL` says:
 * the login is then skipped, never sent. Production's `ENGINE_URL` is set by whoever deploys; this is the check in code that it is not a plain
 * HTTP address on a network.
 */
export const isLoginLinkAllowed = (baseUrl: string | undefined, isDevelopment: boolean): boolean => {
    if (baseUrl === undefined || baseUrl === "") {
        return false;
    }

    try {
        const url = new URL(baseUrl);

        return url.protocol === "https:" || (isDevelopment && url.protocol === "http:" && LOOPBACK.has(url.hostname));
    } catch {
        return false;
    }
};

/**
 * Logs in alone with a test account's details (`POST /login-test`, signed like a check) and answers the code of the result. Never throws,
 * and never carries more than a code: an engine that cannot be reached is `unavailable`. The details are in the request body only.
 *
 * `checkHeader` is the verified site's secret header (`checkHeaderForRun`), sent as the other signed routes send it: the engine's login page then carries it to the
 * site's own https addresses only. Without a secret nothing is sent at all (the check above), so a header never goes to an engine that does not check the signature.
 */
export const callEngineLoginTest = async (fetchFn: Fetch, baseUrl: string | undefined, input: { checkHeader?: CheckHeader | undefined; credentials: EngineLoginCredentials; url: string }, secret: string | undefined): Promise<LoginResult> => {
    if (baseUrl === undefined || baseUrl === "" || secret === undefined || secret === "") {
        return "unavailable";
    }

    const { checkHeader, ...rest } = input;
    const payload = JSON.stringify({ ...rest, ...checkHeaderField(checkHeader) });

    try {
        const response = await fetchFn(`${baseUrl.replace(/\/$/, "")}/login-test`, {
            body: payload,
            headers: await headersFor(payload, secret),
            method: "POST",
            redirect: "manual",
            signal: AbortSignal.timeout(45_000),
        });

        return response.ok ? (loginResultOf(await response.json().catch(() => undefined)) ?? "unavailable") : "unavailable";
    } catch {
        return "unavailable";
    }
};
