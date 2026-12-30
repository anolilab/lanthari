import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as inventory from "../../lunora/inventory";
import { readBatches } from "../../lunora/lib/a11y-rotation";
import { callEngineAccessibility } from "../../lunora/lib/engine";
import { readReport } from "../../lunora/lib/report";
import type { EngineShot } from "../../lunora/lib/shot-image";
import { MAX_SHOT_BYTES, MAX_SHOTS_PER_RUN } from "../../lunora/lib/shot-image";
import type { ShotsBucket } from "../../lunora/lib/shots";
import { storeRunShots, storeShots } from "../../lunora/lib/shots";
import type { EngineReport } from "../../lunora/lib/findings";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { report } from "../support/report";

/**
 * The pictures of the rotation's batch pages (plan 035, part B): a batch asks for them only where the check does, the run keeps 30 pictures in all,
 * the sample's and every batch's together, and a batch that gets no answer adds none.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const HOST = "kunde.example.de";
const START = `https://${HOST}/`;
const page = (index: number): string => `https://${HOST}/a/${String(index).padStart(2, "0")}`;
const pages = (from: number, to: number): string[] => Array.from({ length: to - from }, (_value, index) => page(from + index));

/** A picture with the shape of a JPEG: its start marker, a body and its end marker. */
const JPEG = Array.from({ length: 200 }, (_value, index) => (index < 4 ? [0xff, 0xd8, 0xff, 0xe0][index]! : index >= 198 ? [0xff, 0xd9][index - 198]! : 7));
const BASE64 = btoa(String.fromCharCode(...JPEG));
const wire = (address: string, selector: string) => ({ base64: BASE64, height: 40, mime: "image/jpeg", page: address, selector, width: 60 });

/** The part of an R2 bucket the code uses, over a map. */
class FakeBucket implements ShotsBucket {
    readonly objects = new Map<string, Uint8Array>();

    async delete(keys: string | string[]): Promise<void> {
        for (const key of Array.isArray(keys) ? keys : [keys]) {
            this.objects.delete(key);
        }
    }

    async get(key: string) {
        return this.objects.has(key) ? { body: null } : null;
    }

    async list({ limit = 1000, prefix = "" }: { cursor?: string; limit?: number; prefix?: string } = {}) {
        const keys = [...this.objects.keys()].filter((key) => key.startsWith(prefix));

        return { objects: keys.slice(0, limit).map((key) => ({ key })), truncated: keys.length > limit };
    }

    async put(key: string, value: Uint8Array): Promise<void> {
        this.objects.set(key, value);
    }
}

describe("the batch call", () => {
    const answerWith = (body: unknown, init?: ResponseInit) => vi.fn(async () => Response.json(body, init));
    const scannedPage = (address: string) => ({ role: "rotation", state: "scanned", url: address });

    it("asks for pictures only when told to, and takes the pictures of its own pages only then", async () => {
        const fetchFn = answerWith({ attempted: [page(1)], ms: 1, pages: [scannedPage(page(1))], shots: [wire(page(1), "img.a"), wire(page(9), "img.b"), wire(page(1), "img.a")] });
        const asked = await callEngineAccessibility(fetchFn, "http://engine.test", { origin: START, pages: [page(1)], screenshots: true }, undefined);
        const not = await callEngineAccessibility(fetchFn, "http://engine.test", { origin: START, pages: [page(1)] }, undefined);
        const bodies = fetchFn.mock.calls.map((call) => JSON.parse(String((call as unknown as [string, RequestInit])[1].body)) as Record<string, unknown>);

        expect(bodies[0]).toMatchObject({ screenshots: true });
        expect(bodies[1]).not.toHaveProperty("screenshots");
        // A picture of a page the answer does not hold, and a repeat, are left out.
        expect(asked?.shots?.map((shot) => [shot.page, shot.selector])).toStrictEqual([[page(1), "img.a"]]);
        // What the engine sends anyway is not taken when none was asked for.
        expect(not).not.toHaveProperty("shots");
        expect(JSON.stringify(not)).not.toContain(BASE64);
    });

    it("takes no picture from a batch that was refused, failed or answers something that is not its shape", async () => {
        const call = async (fetchFn: Parameters<typeof callEngineAccessibility>[0]) => callEngineAccessibility(fetchFn, "http://engine.test", { origin: START, pages: [page(1)], screenshots: true }, undefined);
        const shots = [wire(page(1), "img.a")];

        expect(await call(answerWith({ error: "browser_unavailable", shots }))).toBeUndefined();
        expect(await call(answerWith({ attempted: [page(1)], pages: [scannedPage(page(1))], shots }, { status: 502 }))).toBeUndefined();
        expect(await call(answerWith({ attempted: "no", pages: [], shots }))).toBeUndefined();
        expect(await call(async () => Promise.reject(new Error("down")))).toBeUndefined();
    });
});

describe("the run's cap of 30, for the sample and the batches together", () => {
    const scope = { organizationId: ORG, runId: "run_1" };
    const engineShot = (address: string, selector: string): EngineShot => ({ bytes: Uint8Array.from(JPEG), height: 40, page: address, selector, width: 60 });
    const finding = (places: { page: string; selector: string }[]) => ({
        ...report({ findings: [{ observation: "Die Regel `image-alt` meldet Elemente.", ruleId: "a11y-violation", severity: "medium" }] }).findings[0],
        locations: places,
        locationsTotal: places.length,
    });
    const reportOf = (...places: { page: string; selector: string }[][]): EngineReport => ({ ...report(), findings: places.map((list) => finding(list)) }) as unknown as EngineReport;
    const bucketHolding = async (sampleCount: number, batches: number) => {
        const bucket = new FakeBucket();
        const sample = Array.from({ length: sampleCount }, (_value, index) => ({ page: START, selector: `s${String(index)}` }));
        const fetchFn = vi.fn(async (_input: string, init?: RequestInit) => {
            const { pages: given } = JSON.parse(String(init?.body)) as { pages: string[] };

            return Response.json({ attempted: given, ms: 1, pages: given.map((address) => ({ role: "rotation", state: "scanned", url: address })), shots: given.map((address) => wire(address, "img")) });
        });
        const read = await readBatches(fetchFn, { addresses: pages(0, batches * 60), baseUrl: "http://engine.test", origin: START, screenshots: true, secret: undefined });
        // As `runs.execute` does: the sample's pictures first, the batches' in what is left. One report holds the places of both.
        const places = [...sample, ...pages(0, batches * 60).map((address) => ({ page: address, selector: "img" }))];
        const first = await storeShots(bucket, scope, reportOf(places), sample.map((place) => engineShot(place.page, place.selector)));
        const second = await storeShots(bucket, scope, first.report, read.shots, MAX_SHOTS_PER_RUN - first.stored);

        return { batchStored: second.stored, bucket, calls: fetchFn.mock.calls.length, sampleStored: first.stored };
    };

    it("takes no more than the room it is given, none for 0, and never more than 30 whatever the room says", async () => {
        const places = Array.from({ length: 40 }, (_value, index) => ({ page: page(index), selector: "img" }));
        const shots = places.map((place) => engineShot(place.page, place.selector));

        for (const [limit, expected] of [[0, 0], [5, 5], [30, 30], [99, 30], [-3, 0]] as const) {
            const bucket = new FakeBucket();
            const stored = await storeShots(bucket, scope, reportOf(places), shots, limit);

            expect(stored.stored).toBe(expected);
            expect(bucket.objects.size).toBe(expected);
        }
    });

    it("a sample that stored 25 leaves 5 to the batches", async () => {
        const held = await bucketHolding(25, 3);

        expect([held.sampleStored, held.batchStored]).toStrictEqual([25, 5]);
        expect(held.bucket.objects.size).toBe(MAX_SHOTS_PER_RUN);
    });

    it("keeps the sample's and three batches' pictures within 30 in the bucket, whatever the sample took", async () => {
        for (const sample of [0, 10, 30]) {
            // eslint-disable-next-line no-await-in-loop -- a few cases, one after the other
            const held = await bucketHolding(sample, 3);

            expect(held.calls).toBe(3);
            expect(held.sampleStored + held.batchStored).toBe(MAX_SHOTS_PER_RUN);
            expect(held.bucket.objects.size).toBe(MAX_SHOTS_PER_RUN);
        }
    });

    describe("stored for the run in one call", () => {
        const sampleAt = (...selectors: string[]) => selectors.map((selector) => engineShot(START, selector));
        const batchAt = (...addresses: string[]) => addresses.map((address) => engineShot(address, "img"));
        const imagesIn = (stored: { report: EngineReport }) => stored.report.findings.flatMap((entry) => (entry["locations"] as { image?: unknown; page: string; selector: string }[]).filter((place) => place.image !== undefined).map((place) => `${place.page} ${place.selector}`));

        it("stores the sample's pictures first and the batches' in what is left, counting both", async () => {
            const bucket = new FakeBucket();
            const places = [...sampleAt(...Array.from({ length: 25 }, (_value, index) => `s${String(index)}`)).map((shot) => ({ page: shot.page, selector: shot.selector })), ...pages(0, 10).map((address) => ({ page: address, selector: "img" }))];
            const stored = await storeRunShots(bucket, scope, reportOf(places), sampleAt(...Array.from({ length: 25 }, (_value, index) => `s${String(index)}`)), batchAt(...pages(0, 10)));

            expect(stored.stored).toBe(MAX_SHOTS_PER_RUN);
            expect(bucket.objects.size).toBe(MAX_SHOTS_PER_RUN);
            expect(imagesIn(stored)).toHaveLength(MAX_SHOTS_PER_RUN);
        });

        it("leaves out a batch picture of a place the sample's pictures name, even when the sample's was not stored", async () => {
            const bucket = new FakeBucket();
            const tooBig = { ...engineShot(START, "img.a"), bytes: new Uint8Array(MAX_SHOT_BYTES + 1) };
            const stored = await storeRunShots(bucket, scope, reportOf([{ page: START, selector: "img.a" }, { page: page(1), selector: "img" }]), [tooBig], [engineShot(START, "img.a"), ...batchAt(page(1))]);

            expect(stored.stored).toBe(1);
            expect(imagesIn(stored)).toStrictEqual([`${page(1)} img`]);
        });

        it("stores nothing without a bucket, and drops the pictures the engine's report already named, with or without pictures to store", async () => {
            const named = reportOf([{ page: START, selector: "img.a" }]);
            const places = (named.findings[0] as unknown as { locations: Record<string, unknown>[] }).locations;

            places[0] = { ...places[0], image: { height: 40, id: "a".repeat(32), width: 60 } };

            for (const bucket of [undefined, new FakeBucket()]) {
                // eslint-disable-next-line no-await-in-loop -- two cases, one after the other
                const stored = await storeRunShots(bucket, scope, named, undefined, []);

                expect(stored.stored).toBe(0);
                expect(imagesIn(stored)).toStrictEqual([]);
            }

            expect(imagesIn({ report: named })).toStrictEqual([`${START} img.a`]);
        });
    });
});

describe("the batches' pictures together", () => {
    /** An engine whose batch answers `perBatch` pictures, on the first pages it was asked for, and which records whether each batch asked for them. */
    const engine = (perBatch: number, failing: ReadonlySet<number> = new Set()) => {
        const asked: unknown[] = [];
        const fetchFn = vi.fn(async (_input: string, init?: RequestInit) => {
            const { pages: given, screenshots } = JSON.parse(String(init?.body)) as { pages: string[]; screenshots?: boolean };

            asked.push(screenshots);

            if (failing.has(asked.length)) {
                return Response.json({ error: "browser_unavailable", shots: given.map((address) => wire(address, "img")) });
            }

            return Response.json({ attempted: given, ms: 1, pages: given.map((address) => ({ role: "rotation", state: "scanned", url: address })), shots: given.slice(0, perBatch).map((address) => wire(address, "img")) });
        });

        return { asked, fetchFn };
    };

    it("never holds more than 30 pictures in all, however many batches answer them, and asks for none once it holds 30", async () => {
        const full = engine(60);
        const read = await readBatches(full.fetchFn, { addresses: pages(0, 180), baseUrl: "http://engine.test", origin: START, screenshots: true, secret: undefined });

        expect(read.shots).toHaveLength(MAX_SHOTS_PER_RUN);
        expect(full.asked).toStrictEqual([true, undefined, undefined]);

        const some = engine(12);
        const spread = await readBatches(some.fetchFn, { addresses: pages(0, 180), baseUrl: "http://engine.test", origin: START, screenshots: true, secret: undefined });

        // 12, 12 and the 6 of the third that still fit.
        expect(spread.shots).toHaveLength(MAX_SHOTS_PER_RUN);
        expect(some.asked).toStrictEqual([true, true, true]);
    });

    it("asks for none, and holds none, when pictures are off", async () => {
        const off = engine(60);
        const read = await readBatches(off.fetchFn, { addresses: pages(0, 120), baseUrl: "http://engine.test", origin: START, secret: undefined });

        expect(off.asked).toStrictEqual([undefined, undefined]);
        expect(read.shots).toStrictEqual([]);
    });

    it("adds the pictures of the batches that answered, and none of one that failed", async () => {
        const some = engine(5, new Set([2]));
        const read = await readBatches(some.fetchFn, { addresses: pages(0, 180), baseUrl: "http://engine.test", origin: START, screenshots: true, secret: undefined });

        expect(read.unanswered).toStrictEqual(pages(60, 120));
        expect(read.shots.map((shot) => shot.page)).toStrictEqual([...pages(0, 5), ...pages(120, 125)]);
    });
});

/** The website as the fake engine knows it. */
const world = { batches: [] as { pages: string[]; screenshots?: boolean }[], checkFails: false, checks: [] as Record<string, unknown>[], onCheck: undefined as (() => Promise<void>) | undefined, sample: 0 };
const tokens = new Map<string, string>();

const network = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target = new URL(String(input));

    if (target.hostname === "engine.test") {
        const body = JSON.parse(String(init?.body)) as { a11yPages?: { state: string; url: string }[]; pages?: string[]; screenshots?: boolean };

        if (target.pathname === "/accessibility") {
            const asked = body.pages ?? [];

            world.batches.push({ pages: asked, ...(body.screenshots === undefined ? {} : { screenshots: body.screenshots }) });

            return Response.json({ attempted: asked, ms: 1, pages: asked.map((address) => ({ role: "rotation", state: "scanned", url: address })), ...(body.screenshots === true ? { shots: asked.map((address) => wire(address, "img")) } : {}) });
        }

        world.checks.push(body);
        await world.onCheck?.();

        if (world.checkFails) {
            return new Response("down", { status: 502 });
        }

        const joined = (body.a11yPages ?? []).filter((entry) => entry.state === "scanned").map((entry) => entry.url);
        const sample = Array.from({ length: world.sample }, (_value, index) => `s${String(index)}`);
        const base = report({
            findings: [
                { observation: "Die Regel `image-alt` meldet Elemente.", ruleId: "a11y-violation", severity: "medium" },
                { observation: "Die Regel `color-contrast` meldet Elemente.", ruleId: "a11y-violation", severity: "medium" },
            ],
        });
        // The engine lists at most 25 places of a finding.
        const locations = [joined.slice(0, 25).map((address) => ({ page: address, selector: "img" })), sample.map((selector) => ({ page: START, selector }))];

        return Response.json({
            inventory: { a11yScanned: [START, ...joined], attempted: [START], judged: [START], read: [START], source: "sitemap", truncated: false, urls: [START, ...pages(0, 40)].map((address) => ({ section: "/", url: address })) },
            ms: 5,
            report: { ...base, findings: base.findings.map((finding, index) => ({ ...finding, anchor: index === 0 ? "image-alt" : "color-contrast", locations: locations[index], locationsTotal: locations[index]!.length })) },
            ...(body.screenshots === true && world.sample > 0 ? { shots: sample.map((selector) => wire(START, selector)) } : {}),
            startLoaded: true,
        });
    }

    if (target.hostname === "cloudflare-dns.com") {
        return Response.json({ Status: 0 });
    }

    const token = tokens.get(target.hostname);

    return target.pathname === "/" && token ? new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head></html>`, { headers: { "content-type": "text/html" } }) : new Response("nope", { status: 404 });
}) as typeof fetch;

let bucket = new FakeBucket();
const harness = (withBucket = true) =>
    lunoraTest(schema, {
        env: { ENGINE_URL: "http://engine.test", ...(withBucket ? { SHOTS_BUCKET: bucket } : {}) },
        fetch: network,
        functions: {
            "inventory:record": inventory.record,
            "runs:execute": runs.execute,
            "runs:fail": runs.fail,
            "runs:finish": runs.finish,
            "runs:runTarget": runs.runTarget,
            "runs:runState": runs.runState,
            "runs:scheduled": runs.scheduled,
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
    tokens.clear();
    bucket = new FakeBucket();
    world.batches = [];
    world.checkFails = false;
    world.onCheck = undefined;
    world.checks = [];
    world.sample = 0;
});

afterEach(() => {
    current?.close();
    current = undefined;
    vi.useRealTimers();
});

const settle = async (t: Harness): Promise<void> => {
    for (let round = 0; round < 3; round += 1) {
        await t.scheduler.advance(1000);
    }
};

/** A verified Pro site whose first check (it knows no page list yet, so it reads no batch) has run. */
const siteOn = async (withBucket = true) => {
    const t = (current = harness(withBucket));

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "pro" }));

    const siteId = await t.mutation(sites.create, { address: HOST, cadence: "weekly", language: "de" });

    tokens.set(HOST, (await t.query(sites.get, { siteId })).site.verification.token);
    await t.action(verification.check, { siteId });
    await settle(t);

    return { siteId, t };
};

/** The next check, an hour later; the report of its run, and the run. */
const check = async (t: Harness, siteId: Awaited<ReturnType<typeof siteOn>>["siteId"]) => {
    vi.setSystemTime(Date.now() + 3_600_000);
    await t.mutation(runs.start, { siteId });
    await settle(t);

    const [run] = await t.query(runs.list, { siteId });
    const stored = readReport((await t.query(runs.get, { runId: run!._id })).report ?? "");

    return { run: run!, stored };
};

const keysOf = (run: { _id: unknown }): string[] => [...bucket.objects.keys()].filter((key) => key.startsWith(`${ORG}/${String(run._id)}/`));

const imagesOf = (stored: ReturnType<typeof readReport>) =>
    (stored?.findings ?? []).flatMap((finding) => (finding.locations ?? []).flatMap((location) => (location.image === undefined ? [] : [{ id: location.image.id, page: location.page }])));

describe("a verified site's check with batches", () => {
    it("stores the picture of a batch page under the run's own prefix, and the finding's place names it, without a byte in the report", async () => {
        const { siteId, t } = await siteOn();

        // The first check read no batch, so it asked the engine for no picture of one.
        expect(world.batches).toStrictEqual([]);

        const { run, stored } = await check(t, siteId);
        const images = imagesOf(stored);

        expect(world.batches).toHaveLength(1);
        expect(world.batches[0]).toMatchObject({ screenshots: true });
        // The batch's pages come back to the check without their pictures: they are sent next to them.
        expect(JSON.stringify(world.checks.at(-1)?.["a11yPages"])).not.toContain(BASE64);
        expect(images.length).toBeGreaterThan(0);
        expect(images.every((image) => image.page.startsWith(`https://${HOST}/a/`))).toBe(true);
        expect([...bucket.objects.keys()].sort()).toStrictEqual(images.map((image) => `${ORG}/${String(run._id)}/${image.id}`).sort());
        expect(JSON.stringify(stored)).not.toContain(BASE64);
    });

    it("asks no batch for pictures without a bucket, and stores none", async () => {
        const { siteId, t } = await siteOn(false);
        const { stored } = await check(t, siteId);

        expect(world.batches).toHaveLength(1);
        expect(world.batches[0]).not.toHaveProperty("screenshots");
        expect(imagesOf(stored)).toStrictEqual([]);
        expect(bucket.objects.size).toBe(0);
    });

    it("keeps 30 pictures of a run in all: a sample that uses 25 leaves 5 to the batches", async () => {
        world.sample = 25;

        const { siteId, t } = await siteOn();
        // The first check, which read no batch, took the sample's 25 pictures under its own run.
        const { run, stored } = await check(t, siteId);
        const images = imagesOf(stored);

        expect(images.filter((image) => image.page === START)).toHaveLength(25);
        expect(images.filter((image) => image.page !== START)).toHaveLength(5);
        expect(keysOf(run)).toHaveLength(MAX_SHOTS_PER_RUN);
        expect(bucket.objects.size).toBe(25 + MAX_SHOTS_PER_RUN);
    });

    it("gives the batches the whole 30 when the sample has no picture, and never more", async () => {
        const { siteId, t } = await siteOn();
        const { stored } = await check(t, siteId);

        // 30 pages in a batch on Pro, each with a picture; the report lists 25 places of a finding, and each has its picture.
        expect(imagesOf(stored)).toHaveLength(25);
        expect(bucket.objects.size).toBe(25);
    });

    it("deletes the batches' pictures when the run was deleted while the check was working, and the run's prefix is empty", async () => {
        const { siteId, t } = await siteOn();

        world.onCheck = async () => {
            await t.run(async (ctx) => {
                for (const row of await ctx.db.query("runs").collect()) {
                    await ctx.db.delete("runs", row._id);
                }
            });
        };
        vi.setSystemTime(Date.now() + 3_600_000);
        await t.mutation(runs.start, { siteId });
        await settle(t);

        // The batch was read and answered pictures, and the run is gone before they are stored under it or after: nothing stays.
        expect(world.batches).toHaveLength(1);
        expect(bucket.objects.size).toBe(0);
    });

    it("leaves nothing in the bucket for a check that failed after its pictures were stored", async () => {
        const { siteId, t } = await siteOn();

        world.sample = 3;

        const put = vi.spyOn(bucket, "put");
        const finish = vi.spyOn(runs.finish as unknown as { handler: () => Promise<boolean | null> }, "handler").mockRejectedValue(new Error("the database is down"));

        vi.setSystemTime(Date.now() + 3_600_000);
        await t.mutation(runs.start, { siteId });
        await settle(t);

        const [run] = await t.query(runs.list, { siteId });

        // The pictures were in the bucket when the check failed, and the failure took them out again.
        finish.mockRestore();
        expect(put).toHaveBeenCalled();
        expect(run?.state).toBe("failed");
        expect(bucket.objects.size).toBe(0);
    });

    it("leaves nothing in the bucket for a check that failed after its batches were read", async () => {
        const { siteId, t } = await siteOn();

        world.checkFails = true;
        vi.setSystemTime(Date.now() + 3_600_000);
        await t.mutation(runs.start, { siteId });
        await settle(t);

        const [run] = await t.query(runs.list, { siteId });

        expect(world.batches.length).toBeGreaterThan(0);
        expect(run?.state).toBe("failed");
        expect(bucket.objects.size).toBe(0);
    });
});
