import type { ConsentCapture, ConsentState, PageSnapshot, StateCapture } from "@/lib/site-check/snapshot";

/** Synthetic snapshots for the rule tests. Every host is `example.test`; no real site's content is used. */

const ORIGIN = "https://example.test";

/** A snapshot of a quiet first-party page: no third party, no cookie, no banner. A test changes what it needs. */
const makeSnapshot = (overrides: Partial<PageSnapshot> = {}): PageSnapshot => {
    return {
        bannerCoversViewport: false,
        buttons: [],
        challengePage: false,
        cookies: [],
        forms: [],
        headers: { "content-type": "text/html; charset=utf-8" },
        headings: [{ level: 1, text: "Start" }],
        html: '<!doctype html><html lang="de"><head><title>Start</title></head><body><h1>Start</h1></body></html>',
        links: [],
        meta: [],
        phase: "first-load",
        requests: [{ aborted: false, host: "example.test", party: "first", phase: "first-load", resourceType: "document", status: 200, url: `${ORIGIN}/` }],
        setCookie: [],
        state: "none",
        status: 200,
        storage: [],
        toggles: [],
        url: `${ORIGIN}/`,
        viewport: { height: 800, width: 1280 },
        ...overrides,
    };
};

/** A state that was captured, with the given snapshots, or one quiet first-load snapshot. */
const captured = (state: ConsentState, snapshots: PageSnapshot[] = [makeSnapshot({ state })]): StateCapture => {
    return {
        snapshots: snapshots.map((snapshot) => {
            return { ...snapshot, state };
        }),
        state,
        status: "captured",
    };
};

/** All four states captured with quiet snapshots, and a recognised banner. A test replaces the states it cares about. */
const makeCapture = (overrides: Partial<ConsentCapture> = {}): ConsentCapture => {
    return {
        banner: { isRecognised: true, tool: "test-banner" },
        origin: ORIGIN,
        states: { accept: captured("accept"), gpc: captured("gpc"), none: captured("none"), reject: captured("reject") },
        ...overrides,
    };
};

export { captured, makeCapture, makeSnapshot, ORIGIN };
