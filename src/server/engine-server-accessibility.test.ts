import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { missingAccessibilityScan } from "@/lib/site-check/a11y/page";
import type { BatchOutcome, SampleOutcome } from "@/lib/site-check/a11y/scan-site.server";
import type { A11yPage } from "@/lib/site-check/a11y/types";
import { pass, result as ruleResult, scanned, skipped } from "@/lib/site-check/rules/a11y/fixture";
import { LENGTH_HEADER, LENGTH_SIGNATURE_HEADER, signBody, SIGNATURE_HEADER, signLength, TIMESTAMP_HEADER } from "@/server/engine-auth";
import type { BatchScan } from "@/server/engine-accessibility";
import type { Check } from "@/server/engine-server";
import { createEngineServer, defaultCheck, MAX_BODY_BYTES, MAX_CHECK_BODY_BYTES, parseInput } from "@/server/engine-server";
import { publicResolver } from "@/server/engine-fixture";

/**
 * `POST /accessibility`, the browser accessibility scan of a batch of addresses and nothing else of a check, and the `a11yPages` a check takes.
 * The scan, the other browser steps and the HTTP part of the check are replaced, so no test opens a browser or reaches a network.
 */

const { captureState, measurePerformance, runSiteChecks, scanBatch, scanLoggedIn, scanSample } = vi.hoisted(() => ({
    captureState: vi.fn(),
    measurePerformance: vi.fn(),
    runSiteChecks: vi.fn(),
    scanBatch: vi.fn(),
    scanLoggedIn: vi.fn(),
    scanSample: vi.fn(),
}));

vi.mock(import("@/lib/site-check/a11y/scan-site.server"), () => ({ scanBatch, scanSample }) as never);
vi.mock(import("@/lib/site-check/capture/capture-state"), () => ({ captureState }) as never);
vi.mock(
    import("@/lib/site-check/performance/measure-site.server"),
    async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/site-check/performance/measure-site.server")>()), measurePerformance }) as never,
);
vi.mock(import("@/lib/site-check/login/logged-in.server"), () => ({ scanLoggedIn }) as never);
vi.mock(
    import("@/lib/site-check/run.server"),
    async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/site-check/run.server")>()), runSiteChecks }) as never,
);

const SECRET = "engine-secret-with-more-than-thirty-two-characters";
const ORIGIN = "https://example.test";
const OUTCOME: BatchOutcome = {
    attempted: [`${ORIGIN}/a`],
    ok: true,
    scan: { axeVersion: "4.14.1", information: missingAccessibilityScan("error").information, pages: [scanned("/a", "rotation")], rules: [] },
};

const check = vi.fn<Check>(async () => {
    return { report: { ok: "report" }, startLoaded: true };
});
const batchScan = vi.fn<BatchScan>(async () => OUTCOME);
const signed = createEngineServer(check, { accessibility: batchScan, resolve: publicResolver, secrets: [SECRET] });
const open = createEngineServer(check, { accessibility: batchScan, resolve: publicResolver, secrets: [] });
/** The default scan of the route, with the engine's browser steps replaced above. */
const real = createEngineServer(check, { resolve: publicResolver, secrets: [SECRET] });
const servers = [signed, open, real];

const base = (server: ReturnType<typeof createEngineServer>): string => {
    const address = server.address();

    if (typeof address !== "object" || address === null) {
        throw new Error("not listening");
    }

    return `http://127.0.0.1:${String(address.port)}`;
};

/** `isSized` declares the body's length and signs it, as the service does; without it the request is of the scheme before that. */
const post = async (server: ReturnType<typeof createEngineServer>, path: string, value: unknown, sign = true, isSized = false): Promise<Response> => {
    const body = typeof value === "string" ? value : JSON.stringify(value);
    const timestamp = String(Date.now());

    return fetch(`${base(server)}${path}`, {
        body,
        headers: {
            "content-type": "application/json",
            ...(sign ? { [SIGNATURE_HEADER]: signBody(SECRET, timestamp, Buffer.from(body)), [TIMESTAMP_HEADER]: timestamp } : {}),
            ...(sign && isSized
                ? { [LENGTH_HEADER]: String(Buffer.byteLength(body)), [LENGTH_SIGNATURE_HEADER]: signLength(SECRET, timestamp, Buffer.byteLength(body)) }
                : {}),
        },
        method: "POST",
    });
};

const statusOf = async (response: Promise<Response>): Promise<number | "closed"> => {
    try {
        return (await response).status;
    } catch (error) {
        // The server answers a body over its limit before the client has sent it all and closes the connection: the client may see the answer or a failed write.
        if (error instanceof TypeError) {
            return "closed";
        }

        throw error;
    }
};

beforeAll(async () => {
    await Promise.all(servers.map(async (server) => new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))));
});

afterAll(async () => {
    await Promise.all(servers.map(async (server) => new Promise((resolve) => server.close(resolve))));
});

beforeEach(() => {
    for (const mock of [batchScan, captureState, check, measurePerformance, runSiteChecks, scanBatch, scanLoggedIn, scanSample]) {
        mock.mockClear();
    }
});

const addresses = (count: number): string[] => Array.from({ length: count }, (_value, index) => `${ORIGIN}/seite-${String(index)}`);

describe("POST /accessibility", () => {
    it("scans the addresses of a signed request, in the order given, and answers the pages and what it started on", async () => {
        const pages = [`${ORIGIN}/b`, `${ORIGIN}/a`];
        const response = await post(signed, "/accessibility", { origin: ORIGIN, pages, tabs: 2 });

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toMatchObject({
            attempted: OUTCOME.attempted,
            pages: JSON.parse(JSON.stringify(OUTCOME.scan.pages)) as unknown,
        });
        expect(batchScan).toHaveBeenCalledExactlyOnceWith(ORIGIN, { pages, tabs: 2 });
        expect(check).not.toHaveBeenCalled();
    });

    it("answers a request without the secret only when the engine has none, as a check does", async () => {
        const body = { origin: ORIGIN, pages: [`${ORIGIN}/a`] };

        await expect(statusOf(post(signed, "/accessibility", body, false))).resolves.toBe(401);
        expect(batchScan).not.toHaveBeenCalled();
        await expect(statusOf(post(open, "/accessibility", body, false))).resolves.toBe(200);
        expect(batchScan).toHaveBeenCalledTimes(1);
    });

    it("refuses a body over the limit without scanning", async () => {
        const body = JSON.stringify({ origin: ORIGIN, pages: [`${ORIGIN}/a`], pad: "x".repeat(MAX_BODY_BYTES) });

        await expect(statusOf(post(signed, "/accessibility", body))).resolves.toSatisfy(
            (outcome: number | "closed") => outcome === 413 || outcome === "closed",
        );
        await expect(statusOf(post(signed, "/accessibility", body, true, true))).resolves.toSatisfy(
            (outcome: number | "closed") => outcome === 413 || outcome === "closed",
        );
        expect(batchScan).not.toHaveBeenCalled();
        await expect(statusOf(post(signed, "/accessibility", { origin: ORIGIN, pages: [`${ORIGIN}/a`] }))).resolves.toBe(200);
    });

    it.each([
        ["no pages", { origin: ORIGIN, pages: [] }],
        ["no list", { origin: ORIGIN }],
        ["61 addresses", { origin: ORIGIN, pages: addresses(61) }],
        ["an address of another site", { origin: ORIGIN, pages: [`${ORIGIN}/a`, "https://other.test/a"] }],
        ["a malformed address", { origin: ORIGIN, pages: ["https://"] }],
        ["a text that is not an address", { origin: ORIGIN, pages: ["/a"] }],
        ["a page that is not a text", { origin: ORIGIN, pages: [5] }],
        ["a non-web address", { origin: ORIGIN, pages: ["ftp://example.test/a", "javascript:alert(1)"] }],
        ["an address that is too long", { origin: ORIGIN, pages: [`${ORIGIN}/${"a".repeat(1100)}`] }],
        ["tabs 0", { origin: ORIGIN, pages: [`${ORIGIN}/a`], tabs: 0 }],
        ["tabs 4", { origin: ORIGIN, pages: [`${ORIGIN}/a`], tabs: 4 }],
        ["tabs 1.5", { origin: ORIGIN, pages: [`${ORIGIN}/a`], tabs: 1.5 }],
        ["tabs that is no number", { origin: ORIGIN, pages: [`${ORIGIN}/a`], tabs: "2" }],
        ["no origin", { pages: [`${ORIGIN}/a`] }],
        ["a body that is not JSON", "not json"],
    ])("answers 400 to %s, and scans nothing", async (_name, body) => {
        const response = await post(signed, "/accessibility", body);

        expect(response.status).toBe(400);
        await expect(response.json()).resolves.toStrictEqual({ error: "bad_request" });
        expect(batchScan).not.toHaveBeenCalled();
    });

    it("takes 60 addresses and a site written with or without www", async () => {
        const response = await post(signed, "/accessibility", { origin: "https://www.example.test", pages: addresses(60) });

        expect(response.status).toBe(200);
        expect(batchScan).toHaveBeenCalledExactlyOnceWith("https://www.example.test", { pages: addresses(60), tabs: undefined });
    });

    it("answers a site the engine may not read as refused, like a check, and scans nothing", async () => {
        const response = await post(signed, "/accessibility", { origin: "http://127.0.0.1", pages: ["http://127.0.0.1/a"] });

        await expect(response.json()).resolves.toStrictEqual({ reason: expect.any(String) as unknown, refused: "checkUrl" });
        expect(batchScan).not.toHaveBeenCalled();
    });

    it.each(["browser_unavailable", "no_pages"] as const)("answers the scan's error code %s", async (error) => {
        batchScan.mockResolvedValueOnce({ error, ok: false });

        const response = await post(signed, "/accessibility", { origin: ORIGIN, pages: [`${ORIGIN}/a`] });

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toStrictEqual({ error });
    });

    it("asks the scan for exactly those addresses with the probes off, and runs no other step of a check", async () => {
        const pages = [`${ORIGIN}/a`, `${ORIGIN}/b`];

        scanBatch.mockResolvedValue(OUTCOME);

        const response = await post(real, "/accessibility", { origin: ORIGIN, pages, tabs: 3 });

        expect(response.status).toBe(200);
        expect(scanBatch).toHaveBeenCalledExactlyOnceWith(ORIGIN, pages, { screenshots: undefined, tabs: 3 }, { probes: false });
        expect(captureState).not.toHaveBeenCalled();
        expect(measurePerformance).not.toHaveBeenCalled();
        expect(scanLoggedIn).not.toHaveBeenCalled();
        expect(runSiteChecks).not.toHaveBeenCalled();
        expect(check).not.toHaveBeenCalled();
    });

    it("answers that no browser was available when the scan throws or ENGINE_BROWSER is 0", async () => {
        scanBatch.mockRejectedValueOnce(new Error("no browser"));

        const thrown = await post(real, "/accessibility", { origin: ORIGIN, pages: [`${ORIGIN}/a`] });

        vi.stubEnv("ENGINE_BROWSER", "0");

        try {
            const off = await post(real, "/accessibility", { origin: ORIGIN, pages: [`${ORIGIN}/a`] });

            await expect(off.json()).resolves.toStrictEqual({ error: "browser_unavailable" });
        } finally {
            vi.unstubAllEnvs();
        }

        await expect(thrown.json()).resolves.toStrictEqual({ error: "browser_unavailable" });
        expect(scanBatch).toHaveBeenCalledTimes(1);
    });
});

/** What a page of a batch is as JSON, the way the service hands it back. */
const wire = (pages: A11yPage[]): unknown => JSON.parse(JSON.stringify(pages)) as unknown;
const checkBody = (a11yPages: unknown) => ({ a11yPages, locale: "de", url: ORIGIN });
const found = pass({ violations: [ruleResult("image-alt", "serious"), ruleResult("color-contrast", undefined, 3)] });

describe("the a11yPages of a check", () => {
    it("takes the pages a batch answered, as they come back through JSON, and leaves the input as it was without them", () => {
        const pages = [scanned("/a", "rotation", { baseline: found }), skipped("/b", "rotation", "deadline"), scanned("/c", "rotation", { wcag22: found })];

        expect(parseInput(checkBody(wire(pages)))?.a11yPages).toEqual(pages);
        expect(parseInput({ locale: "de", url: ORIGIN })).not.toHaveProperty("a11yPages");
        expect(parseInput(checkBody([]))?.a11yPages).toStrictEqual([]);
    });

    it("rebuilds each page from the fields the rules read: the probes, the best-practice pass and anything else a page carries are dropped", () => {
        const [page] =
            parseInput(checkBody([{ ...(wire([scanned("/a", "rotation")]) as object[])[0], bestPractice: found, extra: "x", probes: { focus: "x" } }]))
                ?.a11yPages ?? [];

        expect(page).toStrictEqual({ baseline: pass(), role: "rotation", state: "scanned", url: `${ORIGIN}/a`, wcag22: pass() });
    });

    it("drops a picture on an element: a page that comes in a request never carries an image", () => {
        const withShot = (page: Record<string, unknown>): unknown => ({
            ...page,
            baseline: {
                ...(page.baseline as object),
                violations: [
                    {
                        id: "image-alt",
                        nodeCount: 1,
                        nodes: [{ selector: "img", shot: { base64: "AAAA", height: 40, mime: "image/jpeg", width: 40 }, snippet: "<img>" }],
                    },
                ],
            },
        });
        const [page] = wire([scanned("/a", "rotation")]) as Record<string, unknown>[];
        const [taken] = parseInput(checkBody([withShot(page ?? {})]))?.a11yPages ?? [];

        expect(taken?.baseline.violations).toStrictEqual([
            { id: "image-alt", impact: undefined, nodeCount: 1, nodes: [{ selector: "img", snippet: "<img>" }] },
        ]);
        expect(JSON.stringify(taken)).not.toContain("shot");
    });

    it("takes at most 500 pages", () => {
        const page = wire([scanned("/a", "rotation")]) as unknown[];

        expect(parseInput(checkBody(Array.from({ length: 500 }, () => page[0])))?.a11yPages).toHaveLength(500);
        expect(parseInput(checkBody(Array.from({ length: 501 }, () => page[0])))).toBeUndefined();
    });

    it.each<[string, (page: Record<string, unknown>) => unknown]>([
        ["an address of another site", (page) => ({ ...page, url: "https://other.test/a" })],
        ["an address that is not a web address", (page) => ({ ...page, url: "ftp://example.test/a" })],
        ["an address that is not an address", (page) => ({ ...page, url: "/a" })],
        ["an address that is too long", (page) => ({ ...page, url: `${ORIGIN}/${"a".repeat(1100)}` })],
        ["a role other than rotation", (page) => ({ ...page, role: "start" })],
        ["a role that is not known", (page) => ({ ...page, role: "admin" })],
        ["a state that is not known", (page) => ({ ...page, state: "done" })],
        ["a reason that is not known", (page) => ({ ...page, reason: "because" })],
        ["no baseline pass", ({ baseline: _baseline, ...page }) => page],
        ["a pass that is not an object", (page) => ({ ...page, wcag22: 5 })],
        ["a count that is negative", (page) => ({ ...page, baseline: { ...(page.baseline as object), passes: -1 } })],
        ["a count that is not an integer", (page) => ({ ...page, baseline: { ...(page.baseline as object), inapplicable: 1.5 } })],
        [
            "an impact that is not known",
            (page) => ({ ...page, baseline: { ...(page.baseline as object), violations: [{ id: "x", impact: "huge", nodeCount: 1, nodes: [] }] } }),
        ],
        [
            "more than 10 elements for a rule",
            (page) => ({
                ...page,
                baseline: {
                    ...(page.baseline as object),
                    violations: [{ id: "x", nodeCount: 11, nodes: Array.from({ length: 11 }, () => ({ selector: "a", snippet: "b" })) }],
                },
            }),
        ],
        [
            "a selector over 200 characters",
            (page) => ({
                ...page,
                baseline: { ...(page.baseline as object), violations: [{ id: "x", nodeCount: 1, nodes: [{ selector: "s".repeat(201), snippet: "b" }] }] },
            }),
        ],
        ["a rule id over 100 characters", (page) => ({ ...page, baseline: { ...(page.baseline as object), ruleIds: ["r".repeat(101)] } })],
        [
            "more than 300 rules in a list",
            (page) => ({
                ...page,
                baseline: {
                    ...(page.baseline as object),
                    violations: Array.from({ length: 301 }, (_value, index) => ({ id: `r${String(index)}`, nodeCount: 1, nodes: [] })),
                },
            }),
        ],
        [
            "more than 1,200 rule ids",
            (page) => ({ ...page, baseline: { ...(page.baseline as object), ruleIds: Array.from({ length: 1201 }, (_value, index) => `r${String(index)}`) } }),
        ],
        ["a page that is not an object", () => "page"],
    ])("is refused with %s", (_name, change) => {
        const [page] = wire([scanned("/a", "rotation", { baseline: found })]) as Record<string, unknown>[];

        expect(parseInput(checkBody([wire([scanned("/ok", "rotation")]), change(page ?? {})].flat()))).toBeUndefined();
    });

    it("is refused unless it is a list", () => {
        expect(parseInput(checkBody("pages"))).toBeUndefined();
        expect(parseInput(checkBody({ 0: scanned("/a") }))).toBeUndefined();
    });

    it("takes a site written with or without www, and leaves the pages of a refused address to the answer that refuses it", () => {
        const [page] = wire([scanned("/a", "rotation")]) as Record<string, unknown>[];

        expect(parseInput({ a11yPages: [{ ...page, url: "https://www.example.test/a" }], locale: "de", url: "https://example.test" })?.a11yPages).toHaveLength(
            1,
        );
        expect(parseInput({ a11yPages: [{ ...page, url: "https://other.test/a" }], locale: "de", url: "http://localhost" })?.a11yPages).toStrictEqual([]);
    });

    it("fits 500 pages of a large site into a check body, which is more than the limit of every other request", () => {
        const heavy = (index: number): A11yPage => {
            const rules = Array.from({ length: 8 }, (_value, rule) => ({
                id: `rule-${String(rule)}-with-a-long-id`,
                impact: "serious" as const,
                nodeCount: 40,
                nodes: Array.from({ length: 10 }, (_node, node) => ({
                    selector: `main > div.section-${String(node)} > ul.list > li:nth-child(${String(index)}) > a.link-${"x".repeat(60)}`,
                    snippet: `<a class="link ${"y".repeat(80)}" href="/produkt/${String(index)}">${"z".repeat(40)}</a>`,
                })),
            }));
            const ids = Array.from({ length: 90 }, (_value, id) => `axe-rule-number-${String(id)}`);
            const both = pass({ ruleIds: ids, violations: rules });

            return scanned(`/produkt/${String(index)}`, "rotation", { baseline: both, wcag22: pass({ ruleIds: ids }) });
        };
        const pages = Array.from({ length: 500 }, (_value, index) => heavy(index));
        const bytes = Buffer.byteLength(JSON.stringify(checkBody(pages)));

        expect(bytes).toBeGreaterThan(MAX_BODY_BYTES);
        expect(bytes).toBeLessThan(MAX_CHECK_BODY_BYTES);
        expect(parseInput(checkBody(wire(pages)))?.a11yPages).toHaveLength(500);
    });

    it("is handed to the check, in the order given", async () => {
        const pages = [scanned("/b", "rotation"), scanned("/a", "rotation")];
        const response = await post(signed, "/check", checkBody(wire(pages)));

        expect(response.status).toBe(200);
        expect(check).toHaveBeenCalledExactlyOnceWith(ORIGIN, expect.objectContaining({ a11yPages: pages }));
    });

    it("is answered 400 when a page is invalid, and the check does not run", async () => {
        const response = await post(signed, "/check", checkBody([{ ...(wire([scanned("/a", "rotation")]) as object[])[0], url: "https://other.test/a" }]));

        expect(response.status).toBe(400);
        expect(check).not.toHaveBeenCalled();
    });

    it("takes a body over the limit of the other requests when its length is declared and signed, up to its own limit", async () => {
        const pad = "x".repeat(MAX_BODY_BYTES);

        await expect(statusOf(post(signed, "/check", { ...checkBody([]), pad }, true, true))).resolves.toBe(200);
        await expect(statusOf(post(signed, "/check", { ...checkBody([]), pad: "x".repeat(MAX_CHECK_BODY_BYTES) }, true, true))).resolves.toSatisfy(
            (outcome: number | "closed") => outcome === 413 || outcome === "closed",
        );
        // Without a declared length the same body is a request of the old scheme, which is not read that far.
        await expect(statusOf(post(signed, "/check", { ...checkBody([]), pad }))).resolves.toSatisfy(
            (outcome: number | "closed") => outcome === 413 || outcome === "closed",
        );
    });
});

describe("the pictures of a check", () => {
    const shot = { base64: "AAAA", height: 40, mime: "image/jpeg" as const, width: 40 };
    const pictured = (): SampleOutcome => ({
        attempted: [`${ORIGIN}/`],
        ok: true,
        scan: {
            axeVersion: "4.14.1",
            information: missingAccessibilityScan("error").information,
            pages: [
                scanned("/", "start", {
                    baseline: pass({
                        violations: [{ id: "image-alt", impact: "serious", nodeCount: 1, nodes: [{ selector: "img.logo", shot, snippet: "<img>" }] }],
                    }),
                }),
            ],
            rules: [],
        },
    });
    const checked = {
        findings: [],
        inventory: undefined,
        links: undefined,
        notTested: [],
        pageFacts: undefined,
        pages: [],
        pagesChecked: 1,
        services: undefined,
        site: "example.test",
        startLoaded: true,
    };
    const input = (screenshots: boolean | undefined) => {
        const parsed = parseInput({ locale: "de", ...(screenshots === undefined ? {} : { screenshots }), url: ORIGIN });

        if (parsed === undefined) {
            throw new Error("not an input");
        }

        return parsed;
    };

    it("asks the scan for them only when the request does, and answers them by page and selector, outside the report and the ticket", async () => {
        scanSample.mockResolvedValue(pictured());
        runSiteChecks.mockResolvedValue(checked);

        const answered = await defaultCheck(ORIGIN, input(true));

        expect(scanSample).toHaveBeenCalledWith(ORIGIN, expect.objectContaining({ screenshots: true }));
        expect(answered.shots).toStrictEqual([{ ...shot, page: `${ORIGIN}/`, selector: "img.logo" }]);
        expect(JSON.stringify(answered.report)).not.toContain("AAAA");
        // What the rules are handed is a ticket: a string, in which no picture travels.
        expect(JSON.stringify(runSiteChecks.mock.calls.at(-1)?.[1])).not.toContain("AAAA");
    });

    it("answers none, and asks the scan for none, when the request does not ask: the free one-off check", async () => {
        scanSample.mockClear();
        scanSample.mockResolvedValue(pictured());
        runSiteChecks.mockResolvedValue(checked);

        const answered = await defaultCheck(ORIGIN, input(undefined));

        expect(scanSample).toHaveBeenCalledWith(ORIGIN, expect.objectContaining({ screenshots: undefined }));
        expect(answered.shots).toBeUndefined();
    });
});
