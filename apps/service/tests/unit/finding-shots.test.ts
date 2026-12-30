import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { workItem } from "../../lunora/mcp/views";
import * as metrics from "../../lunora/metrics";
import * as privacy from "../../lunora/privacy";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as shots from "../../lunora/shots";
import { MAX_ATTEMPTS } from "../../lunora/shots";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { callHttpEngine } from "../../lunora/lib/engine";
import type { EngineReport } from "../../lunora/lib/findings";
import { readReport } from "../../lunora/lib/report";
import { SHARE_USER_PREFIX, shareIdentity, makeToken } from "../../lunora/lib/share-token";
import type { EngineShot } from "../../lunora/lib/shot-image";
import { MAX_SHOT_BYTES, MAX_SHOTS_PER_RUN, parseShots } from "../../lunora/lib/shot-image";
import { ERASE_ROUNDS, erasePrefix, SHOT_HEADERS, shotId, shotKey, shotResponse, storeShots } from "../../lunora/lib/shots";
import type { ShotsBucket } from "../../lunora/lib/shots";
import { callShotsErase, countStub, counted, internal as refs } from "../support/internal-shim";
import { report } from "../support/report";

/**
 * The pictures of findings (plan 035, part B): what the engine's answer may hold and what the service keeps of it, the key layout, the caps the
 * server enforces itself, erasure with the run, the site and the organisation, and who may read a picture. R2 itself cannot run here: a map
 * that implements the part of the bucket the code uses stands in, and the routes that serve a picture are covered in `shot-routes.test.ts`.
 */

const ORG = "org_1";
const HOST = "kunde.example.de";
const PAGE = `https://${HOST}/`;
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };

/** A picture with the shape of a JPEG: its start marker, a body of a plausible length and its end marker. */
const jpegOf = (length: number, start: ReadonlyArray<number> = [0xff, 0xd8, 0xff, 0xe0], end: ReadonlyArray<number> = [0xff, 0xd9]): number[] =>
    Array.from({ length }, (_value, index) => (index < start.length ? start[index]! : index >= length - end.length ? end[index - (length - end.length)]! : 7));
const JPEG = jpegOf(200);
const base64Of = (bytes: ReadonlyArray<number>): string => {
    let text = "";

    for (const byte of bytes) {
        text += String.fromCharCode(byte);
    }

    return btoa(text);
};
const JPEG_BASE64 = base64Of(JPEG);

/** The part of an R2 bucket the code uses, over a map. `failing` makes writes of one key fail. */
class FakeBucket implements ShotsBucket {
    readonly objects = new Map<string, Uint8Array>();
    failing = new Set<string>();
    /** How many of the next calls of `delete` fail, and how many were made. */
    failDeletes = 0;
    deleteCalls = 0;

    async delete(keys: string | string[]): Promise<void> {
        this.deleteCalls += 1;

        if (this.failDeletes > 0) {
            this.failDeletes -= 1;

            throw new Error("bucket error");
        }

        for (const key of Array.isArray(keys) ? keys : [keys]) {
            this.objects.delete(key);
        }
    }

    async get(key: string) {
        const bytes = this.objects.get(key);

        return bytes === undefined ? null : { body: new Blob([bytes as BlobPart]).stream() };
    }

    async list({ limit = 1000, prefix = "" }: { cursor?: string; limit?: number; prefix?: string } = {}) {
        const keys = [...this.objects.keys()].filter((key) => key.startsWith(prefix));

        return { objects: keys.slice(0, limit).map((key) => ({ key })), truncated: keys.length > limit };
    }

    async put(key: string, value: Uint8Array): Promise<void> {
        if ([...this.failing].some((part) => key.endsWith(part))) {
            throw new Error("bucket error");
        }

        this.objects.set(key, value);
    }
}

const place = (selector: string, page = PAGE) => ({ page, selector, snippet: "<img>" });
const axe = (name: string, locations: unknown[], extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    ...report({ findings: [{ observation: `Die Regel \`${name}\` meldet Elemente.`, ruleId: "a11y-violation", severity: "high" }] }).findings[0],
    locations,
    locationsTotal: locations.length,
    ...extra,
});
const reportOf = (...findings: Record<string, unknown>[]): EngineReport => ({ ...report(), findings }) as unknown as EngineReport;
const shot = (selector: string, page = PAGE, bytes: ReadonlyArray<number> = JPEG): EngineShot => ({
    bytes: Uint8Array.from(bytes),
    height: 40,
    page,
    selector,
    width: 60,
});
const wire = (selector: string, extra: Record<string, unknown> = {}) => ({
    base64: JPEG_BASE64,
    height: 40,
    mime: "image/jpeg",
    page: PAGE,
    selector,
    width: 60,
    ...extra,
});

describe("the pictures the engine answers", () => {
    it("takes a small JPEG with a page and a selector", () => {
        const [taken] = parseShots([wire("img.a")]);

        expect(taken).toMatchObject({ height: 40, page: PAGE, selector: "img.a", width: 60 });
        expect([...(taken?.bytes ?? [])]).toStrictEqual(JPEG);
    });

    it("leaves out, one by one, what is not a JPEG within the limits: its type, its first bytes, its weight, its size, its page or selector, and a repeat", () => {
        const heavy = base64Of(jpegOf(MAX_SHOT_BYTES + 1));
        const fits = base64Of(jpegOf(MAX_SHOT_BYTES));
        const taken = parseShots([
            wire("img.png", { mime: "image/png" }),
            wire("img.text", { base64: base64Of([0x68, 0x69, 0x21, 0x21]) }),
            wire("img.heavy", { base64: heavy }),
            wire("img.fits", { base64: fits }),
            wire("img.not-base64", { base64: "not base64!!" }),
            wire("img.three-bytes", { base64: "/9j/" }),
            wire("img.tiny", { base64: base64Of(jpegOf(20)) }),
            wire("img.cut", { base64: base64Of(jpegOf(200, [0xff, 0xd8, 0xff, 0xe0], [1, 2])) }),
            wire("img.wide", { width: 601 }),
            wire("img.tall", { height: 401 }),
            wire("img.flat", { height: 0 }),
            wire("img.float", { width: 1.5 }),
            wire("", {}),
            wire("img.nopage", { page: "" }),
            wire("img.ok"),
            wire("img.ok"),
            "text",
            undefined,
        ]);

        expect(taken.map((entry) => entry.selector)).toStrictEqual(["img.fits", "img.ok"]);
        expect(taken[0]?.bytes.length).toBe(MAX_SHOT_BYTES);
    });

    it("reads no more than 30, however many are sent", () => {
        const many = Array.from({ length: 45 }, (_value, index) => wire(`img.n${String(index)}`));

        expect(parseShots(many)).toHaveLength(MAX_SHOTS_PER_RUN);
        expect(parseShots("x")).toStrictEqual([]);
        expect(parseShots(undefined)).toStrictEqual([]);
    });
});

describe("the engine call", () => {
    const answering = (body: unknown): typeof fetch => (async () => Response.json(body)) as typeof fetch;
    const input = { budget: 20, locale: "de" as const, origin: PAGE, pinned: [], rotation: [] };
    const answer = { ms: 5, report: report(), shots: [wire("img.a")], startLoaded: true };

    it("asks for pictures only when told to, and takes the ones it gets only then", async () => {
        const requests: string[] = [];
        const recording: typeof fetch = (async (_url: unknown, init?: RequestInit) => {
            requests.push(String(init?.body));

            return Response.json(answer);
        }) as typeof fetch;

        const asked = await callHttpEngine(recording, "http://engine", { ...input, screenshots: true });
        const not = await callHttpEngine(recording, "http://engine", input);

        expect(JSON.parse(requests[0]!)).toMatchObject({ screenshots: true });
        expect(JSON.parse(requests[1]!)).not.toHaveProperty("screenshots");
        expect(asked.shots).toHaveLength(1);
        // The free one-off check never asks, and what an engine sends anyway is not taken: no picture can reach its answer.
        expect(not).not.toHaveProperty("shots");
        expect(JSON.stringify(not)).not.toContain(JPEG_BASE64);
    });

    it("hands in no pictures when the answer has none that fit", async () => {
        const output = await callHttpEngine(answering({ ...answer, shots: [wire("img.a", { mime: "image/gif" })] }), "http://engine", {
            ...input,
            screenshots: true,
        });

        expect(output.shots).toStrictEqual([]);
    });
});

describe("storing the pictures of a run", () => {
    const scope = { organizationId: ORG, runId: "run_1" };

    it("puts each picture under the organisation, the run and an id of the finding, the page and the selector, and names it in the report", async () => {
        const bucket = new FakeBucket();
        const finding = axe("image-alt", [place("img.a"), place("img.b")]);
        const { report: stored, stored: count } = await storeShots(bucket, scope, reportOf(finding), [shot("img.a"), shot("img.b")]);
        const locations = (stored.findings[0] as { locations: { image?: { height: number; id: string; width: number }; selector: string }[] }).locations;

        expect(count).toBe(2);
        expect([...bucket.objects.keys()].sort()).toStrictEqual(locations.map((location) => shotKey(ORG, "run_1", location.image!.id)).sort());

        for (const key of bucket.objects.keys()) {
            expect(key).toMatch(/^org_1\/run_1\/[0-9a-f]{32}$/);
        }

        expect(locations[0]?.image).toMatchObject({ height: 40, width: 60 });
        expect(locations[0]?.image?.id).not.toBe(locations[1]?.image?.id);
        // The report holds an id and a size, never a byte.
        expect(JSON.stringify(stored)).not.toContain(JPEG_BASE64);
        expect(readReport(JSON.stringify(stored))?.findings[0]?.locations?.[0]?.image).toStrictEqual(locations[0]?.image);
    });

    it("gives the same element of two findings two pictures with two ids, and the same id on the next run for the same finding", async () => {
        const bucket = new FakeBucket();
        const first = axe("image-alt", [place("img.a")]);
        const second = axe("color-contrast", [place("img.a")]);
        const { report: stored } = await storeShots(bucket, scope, reportOf(first, second), [shot("img.a")]);
        const ids = stored.findings.map((entry) => (entry as { locations: { image: { id: string } }[] }).locations[0]!.image.id);

        expect(new Set(ids).size).toBe(2);
        expect(bucket.objects.size).toBe(2);
        expect(ids[0]).toBe(await shotId("a11y-violation|image-alt", PAGE, "img.a"));
    });

    it("stores at most 30 pictures of a run, in the order of the report, whatever it is handed", async () => {
        const bucket = new FakeBucket();
        const places = Array.from({ length: 25 }, (_value, index) => place(`img.n${String(index)}`));
        const more = Array.from({ length: 25 }, (_value, index) => place(`img.m${String(index)}`));
        const everything = [...places, ...more].map((entry) => shot(entry.selector));
        const { report: stored, stored: count } = await storeShots(bucket, scope, reportOf(axe("image-alt", places), axe("color-contrast", more)), everything);
        const named = stored.findings
            .flatMap((entry) => (entry as { locations: { image?: unknown }[] }).locations)
            .filter((entry) => entry.image !== undefined);

        expect(count).toBe(MAX_SHOTS_PER_RUN);
        expect(bucket.objects.size).toBe(MAX_SHOTS_PER_RUN);
        expect(named).toHaveLength(MAX_SHOTS_PER_RUN);
        // The first finding's 25 come first.
        expect((stored.findings[0] as { locations: { image?: unknown }[] }).locations.every((entry) => entry.image !== undefined)).toBe(true);
    });

    it("does not store a picture over 150 KB, even when it is handed in", async () => {
        const bucket = new FakeBucket();
        const heavy = shot(
            "img.heavy",
            PAGE,
            Array.from({ length: MAX_SHOT_BYTES + 1 }, () => 1),
        );
        const fits = shot(
            "img.fits",
            PAGE,
            Array.from({ length: MAX_SHOT_BYTES }, () => 1),
        );
        const { stored } = await storeShots(bucket, scope, reportOf(axe("image-alt", [place("img.heavy"), place("img.fits")])), [heavy, fits]);

        expect(stored).toBe(1);
        expect([...bucket.objects.values()].map((bytes) => bytes.length)).toStrictEqual([MAX_SHOT_BYTES]);
    });

    it("names a picture only where its page and selector match, and a place whose picture did not go into the bucket keeps no name", async () => {
        const bucket = new FakeBucket();
        const finding = axe("image-alt", [place("img.a"), place("img.a", "https://kunde.example.de/b"), place("img.c")]);

        bucket.failing.add(await shotId("a11y-violation|image-alt", PAGE, "img.c"));

        const { report: stored, stored: count } = await storeShots(bucket, scope, reportOf(finding), [shot("img.a"), shot("img.c"), shot("img.other")]);
        const locations = (stored.findings[0] as { locations: { image?: unknown }[] }).locations;

        expect(count).toBe(1);
        expect(locations.map((location) => location.image !== undefined)).toStrictEqual([true, false, false]);
    });

    it("shows no picture on a finding of the logged-in step, whose places may share an address and a selector with a public page", async () => {
        const bucket = new FakeBucket();
        const behind = axe("image-alt", [place("img.a")], { ruleId: "a11y-logged-in-violation" });
        const open = axe("color-contrast", [place("img.a")]);
        const { report: stored } = await storeShots(bucket, scope, reportOf(behind, open), [shot("img.a")]);
        const images = stored.findings.map((entry) => (entry as { locations: { image?: unknown }[] }).locations[0]?.image);

        expect(images[0]).toBeUndefined();
        expect(images[1]).toBeDefined();
        expect(bucket.objects.size).toBe(1);
    });

    it("leaves the report as it was when there is nothing to store", async () => {
        const original = reportOf(axe("image-alt", [place("img.a")]));

        expect((await storeShots(new FakeBucket(), scope, original, [])).report).toBe(original);
        expect((await storeShots(new FakeBucket(), scope, reportOf({ ...axe("x", []), locations: undefined }), [shot("img.a")])).stored).toBe(0);
    });
});

describe("the findings an API key or an MCP token reads", () => {
    it("name the places without their pictures, which open only in the app", () => {
        const finding = axe("image-alt", [{ ...place("img.a"), image: { height: 40, id: "a".repeat(32), width: 60 } }, place("img.b")]);
        const item = workItem({ fix: undefined, group: "a11y", title: "t", ...finding } as never, "open");

        expect(item.locations).toStrictEqual([place("img.a"), place("img.b")]);
        expect(item.locationsTotal).toBe(2);
        expect(JSON.stringify(item)).not.toContain("a".repeat(32));
    });
});

describe("the answer for a picture", () => {
    it("is the image, never cached or kept, never read as another type", async () => {
        const bucket = new FakeBucket();

        await bucket.put("org_1/run_1/abc", Uint8Array.from(JPEG));

        const response = await shotResponse(bucket, "org_1/run_1/abc");

        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).toBe("private, no-store");
        expect(response.headers.get("x-content-type-options")).toBe("nosniff");
        expect(response.headers.get("content-type")).toBe("image/jpeg");
        expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
        expect(SHOT_HEADERS["cache-control"]).not.toContain("public");
        expect([...new Uint8Array(await response.arrayBuffer())]).toStrictEqual(JPEG);
    });

    it("is a plain 404, the same for a missing object, no bucket and a bucket that errs", async () => {
        const erring = { get: async () => Promise.reject(new Error("down")) } as unknown as ShotsBucket;

        for (const bucket of [new FakeBucket(), undefined, erring]) {
            const response = await shotResponse(bucket, "org_1/run_1/none");

            expect(response.status).toBe(404);
            expect(response.headers.get("cache-control")).toBe("no-store");
            await expect(response.json()).resolves.toStrictEqual({ error: "not_found" });
        }
    });
});

/** A network with one site that proves ownership, and an engine that answers with `engine.next`, remembering what it was asked. */
const engine = {
    bodies: [] as Record<string, unknown>[],
    extra: {} as Record<string, unknown>,
    next: report() as unknown,
    onAsked: undefined as (() => Promise<void>) | undefined,
};
const tokens = new Map<string, string>();
const network = (): typeof fetch =>
    (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));

        if (url.hostname === "engine.test") {
            engine.bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
            await engine.onAsked?.();

            return Response.json({ ms: 5, report: engine.next, startLoaded: true, ...engine.extra });
        }

        if (url.hostname === "cloudflare-dns.com") {
            return Response.json({ Status: 0 });
        }

        const token = tokens.get(url.hostname);

        return url.pathname === "/" && token
            ? new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head></html>`, { headers: { "content-type": "text/html" } })
            : new Response("nope", { status: 404 });
    }) as typeof fetch;

let bucket = new FakeBucket();
const harness = (withBucket = true) =>
    lunoraTest(schema, {
        env: { ENGINE_URL: "http://engine.test", ...(withBucket ? { SHOTS_BUCKET: bucket } : {}) },
        fetch: network(),
        functions: {
            "metrics:increment": countStub,
            "privacy:eraseOrganization": privacy.eraseOrganization,
            "runs:eraseSiteRuns": runs.eraseSiteRuns,
            "runs:execute": runs.execute,
            "runs:fail": runs.fail,
            "runs:finish": runs.finish,
            "runs:runTarget": runs.runTarget,
            "runs:runState": runs.runState,
            "runs:scheduled": runs.scheduled,
            "shots:erase": shots.erase,
            "shim:callShotsErase": callShotsErase,
            "sites:recordVerification": sites.recordVerification,
            "sites:reserveCheck": sites.reserveCheck,
            "sites:verificationTarget": sites.verificationTarget,
            "verification:recheck": verification.recheck,
        },
        shardKey: ORG,
    }).withIdentity(owner);

type Harness = ReturnType<typeof harness>;
let current: Harness | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T10:00:00Z"));
    bucket = new FakeBucket();
    counted.length = 0;
    engine.bodies = [];
    engine.extra = {};
    engine.next = report();
    engine.onAsked = undefined;
    tokens.clear();
});

afterEach(() => {
    current?.close();
    vi.useRealTimers();
});

const verifiedSite = async (t: Harness, plan = "pro", host = HOST) => {
    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan }));

    const siteId = await t.mutation(sites.create, { address: host, cadence: plan === "free" ? "monthly" : "weekly", language: "de" });

    tokens.set(host, (await t.query(sites.get, { siteId })).site.verification.token);
    await t.action(verification.check, { siteId });

    return siteId;
};

const settle = async (t: Harness): Promise<void> => {
    for (let round = 0; round < 4; round += 1) {
        await t.scheduler.advance(1000);
    }
};

const pictured = (): void => {
    engine.next = reportOf(axe("image-alt", [place("img.a"), place("img.b")]));
    engine.extra = { shots: [wire("img.a"), wire("img.b")] };
};

const storedReport = async (t: Harness, runId: unknown): Promise<string> => (await t.query(runs.get, { runId: runId as never })).report ?? "";

describe("a verified site's check", () => {
    it("asks the engine for pictures, stores them under its organisation and run, and the stored report names them without holding a byte", async () => {
        pictured();

        const t = (current = harness());
        const siteId = await verifiedSite(t);

        await settle(t);

        const [run] = await t.query(runs.list, { siteId });
        const json = await storedReport(t, run!._id);
        const images = (readReport(json)?.findings[0]?.locations ?? []).map((location) => location.image);

        expect(engine.bodies[0]).toMatchObject({ screenshots: true });
        expect(images).toHaveLength(2);
        expect([...bucket.objects.keys()].sort()).toStrictEqual(images.map((image) => shotKey(ORG, String(run!._id), image!.id)).sort());
        expect(json).not.toContain(JPEG_BASE64);
    });

    it("does not ask without a bucket, and a report from an engine that sends none has no picture", async () => {
        pictured();

        const t = (current = harness(false));
        const siteId = await verifiedSite(t);

        await settle(t);

        const [run] = await t.query(runs.list, { siteId });

        expect(engine.bodies[0]).not.toHaveProperty("screenshots");
        expect(readReport(await storedReport(t, run!._id))?.findings[0]?.locations?.every((location) => location.image === undefined)).toBe(true);
        expect(bucket.objects.size).toBe(0);
    });

    it("drops a picture the engine's report already names on a place: the service names only what it stored, with a bucket and without", async () => {
        const claimed = { height: 40, id: "c".repeat(32), width: 60 };

        for (const withBucket of [true, false]) {
            bucket = new FakeBucket();
            engine.next = reportOf(axe("image-alt", [{ ...place("img.a"), image: claimed }, place("img.b")]));
            engine.extra = withBucket ? { shots: [wire("img.b")] } : {};

            const t = (current = harness(withBucket));
            const siteId = await verifiedSite(t);

            await settle(t);

            const [run] = await t.query(runs.list, { siteId });
            const [first, second] = readReport(await storedReport(t, run!._id))?.findings[0]?.locations ?? [];

            expect(first?.image).toBeUndefined();
            expect(second?.image === undefined).toBe(!withBucket);
            current.close();
        }
    });

    it("does not ask for a site whose ownership is not proven", async () => {
        const t = (current = harness());

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "pro" }));

        const siteId = await t.mutation(sites.create, { address: HOST, cadence: "weekly", language: "de" });
        const runId = await t.run(async (ctx) =>
            ctx.db.insert("runs", { findings: [], organizationId: ORG, siteId, siteVerified: false, startedAt: ctx.now, state: "running", trigger: "manual" }),
        );

        pictured();
        await t.run((ctx) => ctx.scheduler.runAfter(0, refs.runs.execute as never, { organizationId: ORG, runId }, { shardKey: ORG }));
        await settle(t);

        expect(await t.run((ctx) => ctx.runQuery(runs.runTarget, { organizationId: ORG, runId }))).toMatchObject({ isVerified: false });
        expect(engine.bodies[0]).not.toHaveProperty("screenshots");
        expect(bucket.objects.size).toBe(0);
    });

    it("keeps at most 30 pictures of 150 KB however many the engine answers, and none that are not JPEG", async () => {
        const places = Array.from({ length: 25 }, (_value, index) => place(`img.n${String(index)}`));
        const more = Array.from({ length: 25 }, (_value, index) => place(`img.m${String(index)}`));

        engine.next = reportOf(axe("image-alt", places), axe("color-contrast", more));
        engine.extra = { shots: [...places, ...more].map((entry, index) => wire(entry.selector, index === 3 ? { mime: "image/png" } : {})) };

        const t = (current = harness());
        const siteId = await verifiedSite(t);

        await settle(t);

        expect(bucket.objects.size).toBeLessThanOrEqual(MAX_SHOTS_PER_RUN);
        expect(bucket.objects.size).toBeGreaterThan(0);
        expect([...bucket.objects.values()].every((bytes) => bytes.length <= MAX_SHOT_BYTES)).toBe(true);
        void siteId;
    });

    it("deletes the pictures it stored when the run was deleted while the engine was working", async () => {
        pictured();

        const t = (current = harness());
        const siteId = await verifiedSite(t);

        engine.onAsked = async () => {
            await t.run(async (ctx) => {
                for (const row of await ctx.db.query("runs").collect()) {
                    await ctx.db.delete("runs", row._id);
                }
            });
        };
        await settle(t);

        expect(await t.run((ctx) => ctx.db.query("run_reports").collect())).toHaveLength(0);
        expect(bucket.objects.size).toBe(0);
        void siteId;
    });

    it("tries again later to delete them when the bucket errs while it does", async () => {
        pictured();

        const t = (current = harness());

        await verifiedSite(t);

        engine.onAsked = async () => {
            bucket.failDeletes = 1;
            await t.run(async (ctx) => {
                for (const row of await ctx.db.query("runs").collect()) {
                    await ctx.db.delete("runs", row._id);
                }
            });
        };
        await settle(t);

        // The first try at the run's prefix failed, and a job of its own owns the rest.
        expect(bucket.objects.size).toBe(2);

        await t.scheduler.advance(60_000);

        expect(bucket.objects.size).toBe(0);
    });

    it("deletes the pictures it stored when the run could not be finished because something threw after they were stored", async () => {
        pictured();

        const finish = vi.spyOn(refs.runs.finish as unknown as { handler: () => Promise<boolean | null> }, "handler").mockRejectedValue(new Error("the run could not be stored"));
        const t = (current = harness());
        const siteId = await verifiedSite(t);

        await settle(t);

        const calls = finish.mock.calls.length;

        finish.mockRestore();

        const [run] = await t.query(runs.list, { siteId });

        expect(calls).toBeGreaterThan(0);
        expect(run?.state).toBe("failed");
        expect(bucket.objects.size).toBe(0);
    });

    /** The count of a check is handed to the scheduler by the action. Making the hand-off throw is the failure of a root shard or a scheduler that is down. */
    const handOffFails = () =>
        vi.spyOn(metrics as unknown as { increment: unknown }, "increment", "get").mockImplementation(() => {
            throw new Error("the scheduler is down");
        });

    it("finishes the run and keeps its pictures although the count of the check cannot be handed on", async () => {
        pictured();

        const handOff = handOffFails();
        const t = (current = harness());
        const siteId = await verifiedSite(t);

        await settle(t);

        const attempts = handOff.mock.calls.length;

        handOff.mockRestore();

        const [run] = await t.query(runs.list, { siteId });

        expect(attempts).toBeGreaterThan(0);
        expect(run?.state).toMatch(/^(complete|partial)$/);
        expect(bucket.objects.size).toBe(2);
        expect(counted).toEqual([]);
    });

    it("fails the run once and deletes the pictures it stored although the count of the failure cannot be handed on", async () => {
        pictured();

        const handOff = handOffFails();
        const finish = vi.spyOn(refs.runs.finish as unknown as { handler: () => Promise<unknown> }, "handler").mockRejectedValue(new Error("the run could not be stored"));
        const t = (current = harness());
        const siteId = await verifiedSite(t);

        await settle(t);

        const attempts = handOff.mock.calls.length;

        finish.mockRestore();
        handOff.mockRestore();

        const [run] = await t.query(runs.list, { siteId });

        expect(attempts).toBeGreaterThan(0);
        expect(run).toMatchObject({ error: "engine_error", state: "failed" });
        expect(bucket.objects.size).toBe(0);
    });

    it("deletes the pictures even when failing the run itself does not go through", async () => {
        pictured();

        const finish = vi.spyOn(refs.runs.finish as unknown as { handler: () => Promise<unknown> }, "handler").mockRejectedValue(new Error("the run could not be stored"));
        const fail = vi.spyOn(refs.runs.fail as unknown as { handler: () => Promise<unknown> }, "handler").mockRejectedValue(new Error("the database is down"));
        const t = (current = harness());

        await verifiedSite(t);
        await settle(t);

        const calls = fail.mock.calls.length;

        finish.mockRestore();
        fail.mockRestore();

        expect(calls).toBeGreaterThan(0);
        expect(bucket.objects.size).toBe(0);
        expect(counted).toEqual([]);
    });

    it("keeps the pictures when another delivery of the same job finished the run first", async () => {
        pictured();

        const t = (current = harness());
        const siteId = await verifiedSite(t);

        // While this delivery waits for the engine, the other one stores the run (its report names the pictures under the same keys).
        engine.onAsked = async () => {
            engine.onAsked = undefined;
            await t.run(async (ctx) => {
                const [row] = await ctx.db.query("runs").collect();

                await ctx.runMutation(runs.finish, { organizationId: ORG, report: JSON.stringify(report()), runId: row!._id });
            });
        };
        await settle(t);

        const [run] = await t.query(runs.list, { siteId });

        expect(run?.state).toMatch(/^(complete|partial)$/);
        expect(await t.run((ctx) => ctx.db.query("run_reports").collect())).toHaveLength(1);
        expect(bucket.objects.size).toBe(2);
    });

    it("says whether the run was stored: not when it is gone or finished already", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t);

        await settle(t);

        const [run] = await t.query(runs.list, { siteId });

        expect(await t.run((ctx) => ctx.runMutation(runs.finish, { organizationId: ORG, report: JSON.stringify(report()), runId: run!._id }))).toBe(null);
    });
});

/** Puts a picture under a run, the way a check does. */
const keep = async (organizationId: string, runId: string, id = "0".repeat(32)): Promise<string> => {
    const key = shotKey(organizationId, runId, id);

    await bucket.put(key, Uint8Array.from(JPEG));

    return key;
};

describe("erasing the pictures", () => {
    it("deletes a run's pictures with the run when the history is pruned, and no other run's", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t, "free");
        const old = await t.run(async (ctx) =>
            ctx.db.insert("runs", {
                findings: [],
                finishedAt: ctx.now - 100 * 86_400_000,
                organizationId: ORG,
                siteId,
                siteVerified: true,
                startedAt: ctx.now - 100 * 86_400_000,
                state: "complete",
                trigger: "schedule",
            }),
        );

        await keep(ORG, String(old));
        const recent = await keep(ORG, "another_run");

        await settle(t);

        expect([...bucket.objects.keys()]).toStrictEqual([recent]);
    });

    it("deletes every picture of a site's runs when the site is removed, and not another site's", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t);
        const other = await verifiedSite(t, "pro", "anderer.example.de").catch(() => undefined);
        const mine = await t.run(async (ctx) =>
            ctx.db.insert("runs", {
                findings: [],
                organizationId: ORG,
                siteId,
                siteVerified: true,
                startedAt: ctx.now,
                state: "complete",
                trigger: "schedule",
            }),
        );
        const theirs =
            other === undefined
                ? undefined
                : await t.run(async (ctx) =>
                      ctx.db.insert("runs", {
                          findings: [],
                          organizationId: ORG,
                          siteId: other,
                          siteVerified: true,
                          startedAt: ctx.now,
                          state: "complete",
                          trigger: "schedule",
                      }),
                  );

        await keep(ORG, String(mine));

        const kept = theirs === undefined ? undefined : await keep(ORG, String(theirs));

        await t.mutation(sites.remove, { siteId });
        await settle(t);

        expect([...bucket.objects.keys()]).toStrictEqual(kept === undefined ? [] : [kept]);
    });

    it("empties the organisation's whole prefix when the organisation is erased, and nothing of another organisation", async () => {
        const t = (current = harness());

        await verifiedSite(t);
        await keep(ORG, "run_a");
        await keep(ORG, "run_b", "1".repeat(32));

        const foreign = await keep("org_2", "run_c");

        await t.run((ctx) => ctx.runMutation(privacy.eraseOrganization, { organizationId: ORG }));
        await settle(t);

        expect([...bucket.objects.keys()]).toStrictEqual([foreign]);
    });

    it("refuses a job for another organisation's prefix, and does nothing without a bucket", async () => {
        const t = (current = harness());
        const foreign = await keep("org_2", "run_c");

        expect(await t.action(callShotsErase, { organizationId: ORG, prefixes: ["org_2/", "org_2/run_c/"] })).toStrictEqual({ deleted: 0, retrying: false });
        expect([...bucket.objects.keys()]).toStrictEqual([foreign]);
        expect(await erasePrefix(bucket, "org_2/")).toStrictEqual({ deleted: 1, failed: false, more: false });

        const bare = (current = harness(false));

        expect(await bare.action(callShotsErase, { organizationId: ORG, prefixes: [`${ORG}/`] })).toStrictEqual({ deleted: 0, retrying: false });
    });

    it("deletes in rounds of a thousand until the prefix is empty", async () => {
        for (let index = 0; index < 2500; index += 1) {
            await bucket.put(`org_1/run_x/${String(index).padStart(32, "0")}`, Uint8Array.from(JPEG));
        }

        expect(await erasePrefix(bucket, "org_1/")).toStrictEqual({ deleted: 2500, failed: false, more: false });
        expect(bucket.objects.size).toBe(0);
    });

    it("says there may be more when its rounds run out, and says apart that the bucket erred", async () => {
        for (let index = 0; index < 2500; index += 1) {
            await bucket.put(`org_1/run_x/${String(index).padStart(32, "0")}`, Uint8Array.from(JPEG));
        }

        expect(await erasePrefix(bucket, "org_1/", 1)).toStrictEqual({ deleted: 1000, failed: false, more: true });

        bucket.failDeletes = 1;

        expect(await erasePrefix(bucket, "org_1/")).toStrictEqual({ deleted: 0, failed: true, more: true });
        expect(ERASE_ROUNDS).toBeGreaterThanOrEqual(1);
    });

    it("goes on for as long as each job deletes something: more than the old limit of six jobs of twenty rounds is erased in full", async () => {
        const total = MAX_ATTEMPTS * ERASE_ROUNDS * 1000 + 5000;
        const t = (current = harness());

        for (let index = 0; index < total; index += 1) {
            bucket.objects.set(`${ORG}/run_x/${String(index).padStart(32, "0")}`, Uint8Array.from(JPEG));
        }

        const first = await t.action(callShotsErase, { organizationId: ORG, prefixes: [`${ORG}/`] });

        expect(first).toStrictEqual({ deleted: ERASE_ROUNDS * 1000, retrying: true });

        for (let round = 0; round < 40 && bucket.objects.size > 0; round += 1) {
            // eslint-disable-next-line no-await-in-loop -- one job after the other, each scheduled by the one before
            await t.scheduler.advance(60_000);
        }

        expect(bucket.objects.size).toBe(0);
    }, 60_000);

    it("says so in the log when it gives up, with the organisation and what is left, and not before", async () => {
        const t = (current = harness());
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

        await keep(ORG, "run_b");
        bucket.failDeletes = 1000;
        await t.action(callShotsErase, { organizationId: ORG, prefixes: [`${ORG}/run_b/`] });

        for (let round = 0; round < MAX_ATTEMPTS - 2; round += 1) {
            // eslint-disable-next-line no-await-in-loop -- one retry after the other, each later than the one before
            await t.scheduler.advance(60_000 * 2 ** round);
        }

        expect(logged).not.toHaveBeenCalled();

        for (let round = MAX_ATTEMPTS - 2; round < MAX_ATTEMPTS + 2; round += 1) {
            // eslint-disable-next-line no-await-in-loop -- see above
            await t.scheduler.advance(60_000 * 2 ** round);
        }

        expect(logged).toHaveBeenCalledTimes(1);
        expect(logged.mock.calls[0]).toMatchObject([expect.stringContaining("[shots]"), { organizationId: ORG, prefixes: [`${ORG}/run_b/`] }]);
        logged.mockRestore();
    });


    it("tries again after a minute when the bucket errs, and gives up after a few tries", async () => {
        const t = (current = harness());
        const key = await keep(ORG, "run_a");

        bucket.failDeletes = 1;

        expect(await t.action(callShotsErase, { organizationId: ORG, prefixes: [`${ORG}/run_a/`] })).toStrictEqual({ deleted: 0, retrying: true });
        expect([...bucket.objects.keys()]).toStrictEqual([key]);

        await t.scheduler.advance(60_000);

        expect(bucket.objects.size).toBe(0);

        // A bucket that never answers is tried `MAX_ATTEMPTS` times in all, then left to the bucket's own 760-day rule.
        await keep(ORG, "run_b");
        bucket.failDeletes = 1000;
        bucket.deleteCalls = 0;
        await t.action(callShotsErase, { organizationId: ORG, prefixes: [`${ORG}/run_b/`] });

        for (let round = 0; round < MAX_ATTEMPTS + 2; round += 1) {
            // eslint-disable-next-line no-await-in-loop -- one retry after the other, each later than the one before
            await t.scheduler.advance(60_000 * 2 ** round);
        }

        expect(bucket.deleteCalls).toBe(MAX_ATTEMPTS);
        expect(bucket.objects.size).toBe(1);
    });
});

describe("who may read a picture", () => {
    const ID = "a".repeat(32);
    let counter = 0;
    const runOf = async (t: Harness | ReturnType<typeof lunoraTest>, organizationId = ORG) =>
        t.run(async (ctx) => {
            counter += 1;

            const host = `s${String(counter)}.example.de`;
            const siteId = await ctx.db.insert("sites", {
                address: `https://${host}`,
                cadence: "weekly",
                host,
                language: "de",
                name: host,
                organizationId,
                paused: false,
                recipients: [],
                verification: { state: "verified", token: "t" },
            } as never);

            return ctx.db.insert("runs", {
                findings: [],
                organizationId,
                siteId,
                siteVerified: true,
                startedAt: ctx.now,
                state: "complete",
                trigger: "schedule",
            });
        });
    const world = async () => {
        const t = (current = harness());
        const runId = await runOf(t);

        return { runId, t };
    };

    it("answers an owner, an admin, a member and a viewer of the organisation with the key under the run's own prefix", async () => {
        const { runId, t } = await world();

        for (const orgRole of ["owner", "admin", "member", "viewer"]) {
            expect(await t.withIdentity({ ...owner, orgRole, userId: `u_${orgRole}` }).query(runs.shotAccess, { id: ID, runId })).toBe(
                shotKey(ORG, String(runId), ID),
            );
        }
    });

    it("refuses another organisation, a client, a share link's pseudo user, an API key, an MCP token, an unknown role and no session", async () => {
        const { runId, t } = await world();
        const call = async (identity: Record<string, unknown> | null) => t.withIdentity(identity as never).query(runs.shotAccess, { id: ID, runId });

        await expect(call({ ...owner, activeOrganizationId: "org_2", userId: "u9" })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(call({ ...owner, orgRole: "client", userId: "u_client" })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(call({ ...owner, orgRole: "share", userId: `${SHARE_USER_PREFIX}${String(runId)}` })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
        await expect(call({ ...owner, apiClient: "key:1", apiScopes: "read", userId: "key:1" })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(call({ ...owner, mcpClient: "token:1", mcpScopes: "read", userId: "token:1" })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(call({ ...owner, orgRole: "stranger", userId: "u_x" })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(call(null)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    });

    it("answers a run of another organisation, and an id that is not one of ours, as not found", async () => {
        const { runId, t } = await world();
        const foreign = await runOf(t, "org_2");

        await expect(t.query(runs.shotAccess, { id: ID, runId: foreign })).rejects.toMatchObject({ code: "NOT_FOUND" });

        for (const id of ["", "../org_2/run/abc", `${ID}/x`, "A".repeat(32), "a".repeat(31), "a".repeat(33), `${ID}%2f`]) {
            await expect(t.query(runs.shotAccess, { id, runId })).rejects.toMatchObject({ code: "NOT_FOUND" });
        }
    });

    describe("through a share link", () => {
        const sharer = (t: Harness, run: unknown, organizationId = ORG) =>
            t.withIdentity({ activeOrganizationId: organizationId, orgRole: "share", userId: `${SHARE_USER_PREFIX}${String(run)}` } as never);

        it("shows nothing while the plan has no share links, as the report is not shown", async () => {
            const { runId, t } = await world();

            expect(await sharer(t, runId).query(runs.sharedShotAccess, { id: ID })).toBeNull();
        });

        it("answers the key of the token's own run only, and nothing for an id that is not ours, a missing run or a person", async () => {
            const { runId, t } = await world();
            const other = await runOf(t);

            await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

            expect(await sharer(t, runId).query(runs.sharedShotAccess, { id: ID })).toBe(shotKey(ORG, String(runId), ID));
            expect(await sharer(t, other).query(runs.sharedShotAccess, { id: ID })).toBe(shotKey(ORG, String(other), ID));
            expect(await sharer(t, runId).query(runs.sharedShotAccess, { id: "g".repeat(32) })).toBeNull();
            expect(await sharer(t, "run_that_does_not_exist").query(runs.sharedShotAccess, { id: ID })).toBeNull();
            await expect(sharer(t, runId, "org_2").query(runs.sharedShotAccess, { id: ID })).rejects.toMatchObject({ code: "FORBIDDEN" });
            await expect(t.query(runs.sharedShotAccess, { id: ID })).rejects.toMatchObject({ code: "FORBIDDEN" });
        });

        it("takes the token from the path of a picture, and from no other path", async () => {
            const secret = "share-secret-with-more-than-thirty-two-characters";
            const token = await makeToken(secret, ORG, "run_1", Date.now() + 60_000);
            const at = async (path: string, headers: Record<string, string> = {}) =>
                shareIdentity(secret, new Request(`https://app.test${path}`, { headers }), Date.now());

            await expect(at(`/shared-report/${token}/shots/${ID}`)).resolves.toMatchObject({ activeOrganizationId: ORG, userId: `${SHARE_USER_PREFIX}run_1` });
            await expect(at(`/shared-report/${token}/shots/${"G".repeat(32)}`)).resolves.toBeUndefined();
            await expect(at(`/shared-report/${token}/shots/${ID}/more`)).resolves.toBeUndefined();
            await expect(at(`/shared-report/${token}`)).resolves.toBeUndefined();
            await expect(at(`/report-shots/run_1/${ID}`)).resolves.toBeUndefined();
            await expect(at(`/shared-report/${token}x/shots/${ID}`)).resolves.toBeUndefined();
            await expect(at("/", { "x-share-token": token })).resolves.toMatchObject({ userId: `${SHARE_USER_PREFIX}run_1` });
        });

        it("lets the token in the path of a picture win over a header, and ignores a header there that names another run", async () => {
            const secret = "share-secret-with-more-than-thirty-two-characters";
            const own = await makeToken(secret, ORG, "run_1", Date.now() + 60_000);
            const other = await makeToken(secret, ORG, "run_2", Date.now() + 60_000);
            const at = async (path: string, headers: Record<string, string> = {}) =>
                shareIdentity(secret, new Request(`https://app.test${path}`, { headers }), Date.now());

            await expect(at(`/shared-report/${own}/shots/${ID}`, { "x-share-token": other })).resolves.toMatchObject({ userId: `${SHARE_USER_PREFIX}run_1` });
            await expect(at(`/shared-report/${own}/shots/${ID}`, { "x-share-token": "garbage" })).resolves.toMatchObject({ userId: `${SHARE_USER_PREFIX}run_1` });
            await expect(at(`/shared-report/${"x".repeat(10)}/shots/${ID}`, { "x-share-token": other })).resolves.toBeUndefined();
        });
    });
});

describe("a finding carried over from an earlier check", () => {
    it("shows none of the earlier check's pictures: they are kept under that run, which a share link of this run may not open", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t);
        const picture = { height: 40, id: "b".repeat(32), width: 60 };
        const finding = axe("image-alt", [{ ...place("img.a"), image: picture }]);
        const [earlier, later] = await t.run(async (ctx) => {
            const before = await ctx.db.insert("runs", {
                findings: [],
                organizationId: ORG,
                siteId,
                siteVerified: true,
                startedAt: ctx.now - 1000,
                state: "complete",
                trigger: "schedule",
            });
            const after = await ctx.db.insert("runs", {
                findings: [
                    {
                        group: "a11y",
                        key: "a11y-violation|image-alt",
                        lastSeenAt: ctx.now - 1000,
                        lastSeenRunId: before,
                        ruleId: "a11y-violation",
                        severity: "high",
                        title: "t",
                    },
                ],
                organizationId: ORG,
                siteId,
                siteVerified: true,
                startedAt: ctx.now,
                state: "complete",
                trigger: "schedule",
            } as never);

            await ctx.db.insert("run_reports", { createdAt: ctx.now, json: JSON.stringify(reportOf(finding)), organizationId: ORG, runId: before, siteId });
            await ctx.db.insert("run_reports", { createdAt: ctx.now, json: JSON.stringify(report()), organizationId: ORG, runId: after, siteId });

            return [before, after];
        });
        const own = (await t.query(runs.get, { runId: earlier })).report;
        const carried = (await t.query(runs.get, { runId: later, withCarried: true })).report;

        // The check that took the picture shows it; the one that carries the finding does not.
        expect(readReport(own ?? "")?.findings[0]?.locations?.[0]?.image).toStrictEqual(picture);

        const shown = readReport(carried ?? "")?.findings.find(
            (entry) => entry.carried !== undefined || (entry["anchor"] as string | undefined) === "a11y-violation|image-alt",
        );

        expect(shown?.locations?.[0]).toMatchObject({ page: PAGE, selector: "img.a" });
        expect(shown?.locations?.[0]?.image).toBeUndefined();
        expect(carried).not.toContain(picture.id);
    });
});
