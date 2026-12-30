import { isStateScreenshot } from "@/lib/site-check/capture/state-screenshot";
import type { CapturedRequest, ConsentCapture, ConsentState } from "@/lib/site-check/snapshot";
import { RULES_VERSION } from "@/lib/site-check/version";

/**
 * Artifacts for the evidence package of a run: one redacted HAR per captured consent state, built from the requests the
 * capture already recorded, and the files the engine returns to the service. No cookie, header, body or query value
 * enters a HAR: the address keeps its path and the names of its query parameters, nothing more.
 */

interface EvidenceHar {
    json: string;
    state: ConsentState;
}

/** One file the engine sends to the service, with its bytes as base64. */
interface EvidenceFile {
    base64: string;
    contentType: string;
    path: string;
}

interface HarEntry {
    _aborted: boolean;
    _party: string;
    _phase: string;
    _resourceType: string;
    cache: Record<string, never>;
    request: {
        bodySize: number;
        cookies: never[];
        headers: never[];
        headersSize: number;
        httpVersion: string;
        method: string;
        queryString: { name: string; value: string }[];
        url: string;
    };
    response: {
        bodySize: number;
        content: { mimeType: string; size: number };
        cookies: never[];
        headers: never[];
        headersSize: number;
        httpVersion: string;
        redirectURL: string;
        status: number;
        statusText: string;
    };
    startedDateTime: string;
    time: number;
    timings: { receive: number; send: number; wait: number };
}

const MAX_REQUESTS_PER_STATE = 500;
const MAX_QUERY_NAMES = 20;

/** The address without credentials, fragment or query values, and the names of its query parameters. */
const redactAddress = (raw: string): { queryString: { name: string; value: string }[]; url: string } => {
    try {
        const url = new URL(raw);
        const names = [...new Set(url.searchParams.keys())].slice(0, MAX_QUERY_NAMES);

        url.username = "";
        url.password = "";
        url.search = "";
        url.hash = "";

        const base = url.href;
        const query = names.length > 0 ? `?${names.map((name) => encodeURIComponent(name)).join("&")}` : "";

        return { queryString: names.map((name) => ({ name, value: "" })), url: `${base}${query}` };
    } catch {
        const cut = raw.split(/[?#]/u, 1)[0] ?? "";

        return { queryString: [], url: cut.slice(0, 2048) };
    }
};

const entryOf = (request: CapturedRequest, at: string): HarEntry => {
    const address = redactAddress(request.url);

    return {
        _aborted: request.aborted,
        _party: request.party,
        _phase: request.phase,
        _resourceType: request.resourceType,
        cache: {},
        request: {
            bodySize: 0,
            cookies: [],
            headers: [],
            headersSize: -1,
            httpVersion: "HTTP/2",
            method: "GET",
            queryString: address.queryString,
            url: address.url,
        },
        response: {
            bodySize: 0,
            content: { mimeType: "", size: 0 },
            cookies: [],
            headers: [],
            headersSize: -1,
            httpVersion: "HTTP/2",
            redirectURL: "",
            status: request.status ?? 0,
            statusText: "",
        },
        startedDateTime: at,
        time: 0,
        timings: { receive: 0, send: 0, wait: 0 },
    };
};

/** One redacted HAR 1.2 per captured consent state, from the requests of its snapshots. States that have no captured snapshot are left out. */
const consentHars = (capture: ConsentCapture, at: string = new Date().toISOString()): EvidenceHar[] => {
    const hars: EvidenceHar[] = [];

    for (const state of ["none", "reject", "accept", "gpc"] as const) {
        const entry = capture.states[state];

        if (entry.status !== "captured") {
            continue;
        }

        const requests = entry.snapshots
            .filter((snapshot) => !snapshot.challengePage)
            .flatMap((snapshot) => snapshot.requests)
            .filter((request) => request.isFrameRefused !== true)
            .slice(0, MAX_REQUESTS_PER_STATE);

        const log = {
            creator: { name: "Lanthari", version: String(RULES_VERSION) },
            entries: requests.map((request) => entryOf(request, at)),
            pages: entry.snapshots
                .filter((snapshot) => !snapshot.challengePage)
                .map((snapshot) => {
                    const address = redactAddress(snapshot.url);

                    return {
                        _state: state,
                        id: address.url,
                        startedDateTime: at,
                        title: `${state} ${snapshot.phase}`,
                    };
                })
                .slice(0, 10),
            version: "1.2",
        };

        hars.push({ json: `${JSON.stringify({ log }, undefined, 2)}\n`, state });
    }

    return hars;
};

const toBase64 = (text: string): string => Buffer.from(text, "utf8").toString("base64");

/** The files of a check for the evidence package: the HARs and the state screenshots, each base64 and under a safe relative path. */
const evidenceFiles = (hars: ReadonlyArray<EvidenceHar>, shots: ReadonlyArray<{ base64: string; state: ConsentState }> = []): EvidenceFile[] => {
    const files: EvidenceFile[] = hars.map((har) => ({
        base64: toBase64(har.json),
        contentType: "application/json",
        path: `evidence/har-${har.state}.har`,
    }));

    for (const shot of shots) {
        const bytes = Buffer.from(shot.base64, "base64");

        if (isStateScreenshot(bytes)) {
            files.push({ base64: shot.base64, contentType: "image/jpeg", path: `evidence/screenshots/${shot.state}.jpg` });
        }
    }

    return files;
};

export { consentHars, evidenceFiles, redactAddress };
export type { EvidenceFile, EvidenceHar };
