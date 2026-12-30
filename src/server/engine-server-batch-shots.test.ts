import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { missingAccessibilityScan } from "@/lib/site-check/a11y/page";
import type { BatchOutcome, SampleOutcome } from "@/lib/site-check/a11y/scan-site.server";
import { pass, scanned } from "@/lib/site-check/rules/a11y/fixture";
import { LENGTH_HEADER, LENGTH_SIGNATURE_HEADER, signBody, SIGNATURE_HEADER, signLength, TIMESTAMP_HEADER } from "@/server/engine-auth";
import type { Check } from "@/server/engine-server";
import { createEngineServer, defaultCheck, parseInput } from "@/server/engine-server";
import { publicResolver } from "@/server/engine-fixture";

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
vi.mock(import("@/lib/site-check/start-answer.server"), () => ({ askStartPage: async () => undefined }) as never);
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
const shot = { base64: "AAAA", height: 40, mime: "image/jpeg" as const, width: 40 };
const violation = (withShot: boolean) =>
    pass({
        violations: [{ id: "image-alt", impact: "serious", nodeCount: 1, nodes: [{ selector: "img.logo", ...(withShot ? { shot } : {}), snippet: "<img>" }] }],
    });

const check = vi.fn<Check>(async () => ({ report: { ok: "report" }, startLoaded: true }));
const server = createEngineServer(check, { resolve: publicResolver, secrets: [SECRET] });

const base = (): string => {
    const address = server.address();

    if (typeof address !== "object" || address === null) {
        throw new Error("not listening");
    }

    return `http://127.0.0.1:${String(address.port)}`;
};

const post = async (path: string, value: unknown): Promise<Response> => {
    const body = JSON.stringify(value);
    const timestamp = String(Date.now());

    return fetch(`${base()}${path}`, {
        body,
        headers: {
            "content-type": "application/json",
            [LENGTH_HEADER]: String(Buffer.byteLength(body)),
            [LENGTH_SIGNATURE_HEADER]: signLength(SECRET, timestamp, Buffer.byteLength(body)),
            [SIGNATURE_HEADER]: signBody(SECRET, timestamp, Buffer.from(body)),
            [TIMESTAMP_HEADER]: timestamp,
        },
        method: "POST",
    });
};

beforeAll(async () => new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve)));
afterAll(async () => new Promise((resolve) => server.close(resolve)));
beforeEach(() => {
    for (const mock of [captureState, measurePerformance, runSiteChecks, scanBatch, scanLoggedIn, scanSample]) {
        mock.mockClear();
    }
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

describe("the pictures of findings", () => {
    const batch = (pages: ReadonlyArray<string>, withShot = true): BatchOutcome => ({
        attempted: [...pages],
        ok: true,
        scan: {
            axeVersion: "4.14.1",
            information: missingAccessibilityScan("error").information,
            pages: pages.map((url) => scanned(new URL(url).pathname, "rotation", { baseline: violation(withShot) })),
            rules: [],
        },
    });

    it("a sample page's finding has a picture when the check asks for pictures", async () => {
        scanSample.mockResolvedValue({
            attempted: [`${ORIGIN}/`],
            ok: true,
            scan: {
                axeVersion: "4.14.1",
                information: missingAccessibilityScan("error").information,
                pages: [scanned("/", "start", { baseline: violation(true) })],
                rules: [],
            },
        } satisfies SampleOutcome);
        runSiteChecks.mockResolvedValue(checked);

        const answered = await defaultCheck(ORIGIN, parseInput({ locale: "de", screenshots: true, url: ORIGIN })!);

        expect(answered.shots?.map((entry) => [entry.page, entry.selector])).toStrictEqual([[`${ORIGIN}/`, "img.logo"]]);
    });

    it("POST /accessibility asks its scan for pictures when the request does, and answers them by page and selector next to pages that hold none", async () => {
        scanBatch.mockResolvedValue(batch([`${ORIGIN}/a`]));

        const response = await post("/accessibility", { origin: ORIGIN, pages: [`${ORIGIN}/a`], screenshots: true });
        const answered = (await response.json()) as { pages: unknown[]; shots?: unknown };

        expect(response.status).toBe(200);
        expect(scanBatch).toHaveBeenCalledWith(ORIGIN, [`${ORIGIN}/a`], expect.objectContaining({ screenshots: true }), { probes: false });
        expect(answered.shots).toStrictEqual([{ ...shot, page: `${ORIGIN}/a`, selector: "img.logo" }]);
        // The pages go back to the service and into a check's `a11yPages`: no byte of a picture is inside them.
        expect(JSON.stringify(answered.pages)).not.toContain(shot.base64);
        expect(answered.pages).toHaveLength(1);
    });

    it.each([["true"], [1], [null], [{}], [["x"]]])("refuses a `screenshots` that is %j, as a check does, and scans nothing", async (screenshots) => {
        const response = await post("/accessibility", { origin: ORIGIN, pages: [`${ORIGIN}/a`], screenshots });

        expect(response.status).toBe(400);
        expect(scanBatch).not.toHaveBeenCalled();
    });

    it("ignores a `screenshots` that is false: no picture is asked for or answered", async () => {
        scanBatch.mockResolvedValue(batch([`${ORIGIN}/a`]));

        const response = await post("/accessibility", { origin: ORIGIN, pages: [`${ORIGIN}/a`], screenshots: false });

        expect(response.status).toBe(200);
        expect(scanBatch).toHaveBeenCalledWith(ORIGIN, [`${ORIGIN}/a`], expect.objectContaining({ screenshots: undefined }), { probes: false });
        expect(await response.json()).not.toHaveProperty("shots");
    });

    it("answers no `shots` when the pictures are off, and none when they are on but the scan took none", async () => {
        scanBatch.mockResolvedValue(batch([`${ORIGIN}/a`]));

        expect(await (await post("/accessibility", { origin: ORIGIN, pages: [`${ORIGIN}/a`] })).json()).not.toHaveProperty("shots");

        scanBatch.mockResolvedValue(batch([`${ORIGIN}/a`], false));

        expect(await (await post("/accessibility", { origin: ORIGIN, pages: [`${ORIGIN}/a`], screenshots: true })).json()).not.toHaveProperty("shots");
    });

    it("answers at most 30 pictures, and none of a refused or failed batch", async () => {
        const many = Array.from({ length: 40 }, (_value, index) => `${ORIGIN}/p${String(index)}`);

        scanBatch.mockResolvedValue(batch(many));

        const answered = (await (await post("/accessibility", { origin: ORIGIN, pages: many, screenshots: true })).json()) as { shots: unknown[] };

        expect(answered.shots).toHaveLength(30);

        scanBatch.mockResolvedValue({ error: "browser_unavailable", ok: false } satisfies BatchOutcome);
        expect(await (await post("/accessibility", { origin: ORIGIN, pages: many, screenshots: true })).json()).toStrictEqual({ error: "browser_unavailable" });

        scanBatch.mockClear();
        expect(await (await post("/accessibility", { origin: "http://127.0.0.1", pages: ["http://127.0.0.1/a"], screenshots: true })).json()).toMatchObject({
            refused: "checkUrl",
        });
        expect(scanBatch).not.toHaveBeenCalled();
    });

    it("answers no picture to a request without the engine's signature: the route's authentication is unchanged", async () => {
        scanBatch.mockResolvedValue(batch([`${ORIGIN}/a`]));

        const body = JSON.stringify({ origin: ORIGIN, pages: [`${ORIGIN}/a`], screenshots: true });
        const unsigned = await fetch(`${base()}/accessibility`, { body, headers: { "content-type": "application/json" }, method: "POST" });
        const timestamp = String(Date.now());
        const wrong = await fetch(`${base()}/accessibility`, {
            body,
            headers: {
                "content-type": "application/json",
                [LENGTH_HEADER]: String(Buffer.byteLength(body)),
                [LENGTH_SIGNATURE_HEADER]: signLength("another-secret-with-more-than-thirty-two-chars", timestamp, Buffer.byteLength(body)),
                [SIGNATURE_HEADER]: signBody("another-secret-with-more-than-thirty-two-chars", timestamp, Buffer.from(body)),
                [TIMESTAMP_HEADER]: timestamp,
            },
            method: "POST",
        });

        for (const refused of [unsigned, wrong]) {
            expect(refused.status).toBe(401);
            expect(await refused.text()).not.toContain(shot.base64);
        }

        expect(scanBatch).not.toHaveBeenCalled();
    });
});
