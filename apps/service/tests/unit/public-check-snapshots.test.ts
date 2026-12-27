import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { newSnapshotToken, readSnapshot, reuseOf, saveOf, verifySnapshotToken } from "../../lunora/lib/check-snapshots";
import { SNAPSHOT } from "../../lunora/lib/public-check-limits";
import * as publicChecks from "../../lunora/public-checks";
import schema from "../../lunora/schema";

/**
 * The stored result of the free check: kept seven days behind a random link, reused for the same page within six hours, deleted when its time is
 * over or for a host on request. The report is the one the Worker stores; the browser never sends one.
 */

const ROOT = "__root__";
const SECRET = "test-secret-of-the-worker";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 11, 1, 10);

let current: ReturnType<typeof root> | undefined;

const root = () => lunoraTest(schema, { shardKey: ROOT });

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
});

afterEach(() => {
    current?.close();
    current = undefined;
    vi.useRealTimers();
});

type T = ReturnType<typeof root>;

const save = async (t: T, over: Partial<{ json: string; locale: "de" | "en"; origin: string; token: string }> = {}) => {
    const token = over.token ?? (await newSnapshotToken(SECRET));

    return t.run((ctx) => ctx.runMutation(publicChecks.save, { json: '{"a":1}', locale: "de", origin: "https://beispiel.de", token, ...over }));
};
const rows = (t: T) => t.run((ctx) => ctx.db.query("public_check_snapshots").collect());

describe("the link's token", () => {
    it("is 128 random bits and a signature, never the same twice, and only a token this server signed is looked up", async () => {
        const tokens = new Set(await Promise.all(Array.from({ length: 200 }, () => newSnapshotToken(SECRET))));

        expect(tokens.size).toBe(200);

        for (const token of tokens) {
            expect(token).toMatch(/^[A-Za-z0-9_-]{22}\.[0-9a-f]{16}$/);
            expect(await verifySnapshotToken(SECRET, token)).toBe(true);
            // Another secret signs differently: a token made elsewhere, or by a guess, fails before the store is asked.
            expect(await verifySnapshotToken("another-secret", token)).toBe(false);
        }

        const [good] = [...tokens] as [string];
        const [id = "", mac = ""] = good.split(".");

        for (const value of ["", "short", `${id}`, `${id}.`, `${id}.${mac.slice(1)}`, `${id}.${mac.replace(/./, mac[0] === "a" ? "b" : "a")}`, `${good}x`, `${good}/../x`, `${id.slice(1)}.${mac}`]) {
            expect(await verifySnapshotToken(SECRET, value)).toBe(false);
        }

        expect(await verifySnapshotToken("", good)).toBe(false);
    });

    it("cannot be made without a secret to sign with", async () => {
        await expect(newSnapshotToken("")).rejects.toThrow("no secret to sign a link with");
    });
});

describe("keeping and finding a result", () => {
    it("keeps it for the period and gives the same snapshot for the same page and language within the reuse window", async () => {
        const t = (current = root());
        const first = await save(t);

        expect(first.expiresAt - first.createdAt).toBe(SNAPSHOT.keepDays * DAY);
        expect(first.created).toBe(true);

        vi.setSystemTime(T0 + HOUR);
        const again = await save(t);

        // Two checks that ran at once, or a repeat within the window: one row, one link, and the caller is told that the row was not its own.
        expect(again.token).toBe(first.token);
        expect(again.created).toBe(false);
        expect(await rows(t)).toHaveLength(1);

        const other = await save(t, { locale: "en" });

        expect(other.token).not.toBe(first.token);
        expect(await rows(t)).toHaveLength(2);
    });

    it("stores a new snapshot once the reuse window is over, and finds only one made at or after `since`", async () => {
        const t = (current = root());
        const first = await save(t);

        vi.setSystemTime(T0 + SNAPSHOT.reuseHours * HOUR + 1);
        const second = await save(t);

        expect(second.token).not.toBe(first.token);

        const since = T0 + SNAPSHOT.reuseHours * HOUR;
        const found = await t.run((ctx) => ctx.runQuery(publicChecks.find, { locale: "de", origin: "https://beispiel.de", since }));

        expect(found?.token).toBe(second.token);
        expect(await t.run((ctx) => ctx.runQuery(publicChecks.find, { locale: "de", origin: "https://beispiel.de", since: Date.now() + 1 }))).toBeNull();
        expect(await t.run((ctx) => ctx.runQuery(publicChecks.find, { locale: "en", origin: "https://beispiel.de", since: 0 }))).toBeNull();
        expect(await t.run((ctx) => ctx.runQuery(publicChecks.find, { locale: "de", origin: "https://anders.de", since: 0 }))).toBeNull();
    });
});

describe("reading by link", () => {
    it("gives the snapshot while it lives, and the same nothing for an unknown link and an expired one", async () => {
        const t = (current = root());
        const saved = await save(t);

        expect((await t.run((ctx) => ctx.runQuery(publicChecks.read, { token: saved.token })))?.json).toBe('{"a":1}');

        const stranger = await newSnapshotToken(SECRET);
        const unknown = await t.run((ctx) => ctx.runQuery(publicChecks.read, { token: stranger }));

        // The nightly prune has not run: a read refuses an expired row on its own, so a link never lives past its seven days.
        vi.setSystemTime(T0 + SNAPSHOT.keepDays * DAY + 1);
        const expired = await t.run((ctx) => ctx.runQuery(publicChecks.read, { token: saved.token }));

        expect(unknown).toBeNull();
        expect(expired).toBeNull();
        expect(await rows(t)).toHaveLength(1);
    });

    it("does not reuse an expired snapshot", async () => {
        const t = (current = root());

        await save(t);
        vi.setSystemTime(T0 + SNAPSHOT.keepDays * DAY + 1);

        expect(await t.run((ctx) => ctx.runQuery(publicChecks.find, { locale: "de", origin: "https://beispiel.de", since: 0 }))).toBeNull();
    });
});

describe("deleting", () => {
    it("the nightly prune removes only expired snapshots and works through a backlog a batch at a time", async () => {
        const t = (current = root());

        await t.run(async (ctx) => {
            for (let index = 0; index < 21; index += 1) {
                // eslint-disable-next-line no-await-in-loop -- rows are written one after the other
                await ctx.db.insert("public_check_snapshots", { createdAt: T0 - 9 * DAY, expiresAt: T0 - 2 * DAY, json: "{}", locale: "de", origin: `https://alt${String(index)}.de`, token: `old-${String(index)}`.padEnd(22, "x") });
            }
        });
        const live = await save(t);

        expect((await t.run((ctx) => ctx.runMutation(publicChecks.prune, {}))).deleted).toBe(20);
        expect(t.scheduler.list().map((job) => job.functionPath)).toEqual(["public_checks:prune"]);
        expect((await t.run((ctx) => ctx.runMutation(publicChecks.prune, {}))).deleted).toBe(1);
        expect((await rows(t)).map((row) => row.token)).toEqual([live.token]);
    });

    it("removeHost deletes every snapshot of a website, with and without www, in both languages, however the host is written, and nothing of another host", async () => {
        const t = (current = root());

        await save(t);
        await save(t, { locale: "en" });
        await save(t, { origin: "https://www.beispiel.de" });
        await save(t, { origin: "https://xn--mnchen-3ya.de" });
        const kept = await save(t, { origin: "https://beispiel.de.example.org" });
        const other = await save(t, { origin: "https://anders.de" });

        expect(await t.run((ctx) => ctx.runMutation(publicChecks.removeHost, { host: " https://Beispiel.DE/impressum " }))).toEqual({ deleted: 3 });
        expect(await t.run((ctx) => ctx.runMutation(publicChecks.removeHost, { host: "münchen.de" }))).toEqual({ deleted: 1 });
        expect((await rows(t)).map((row) => row.token).toSorted()).toEqual([kept.token, other.token].toSorted());
    });

    it("removeHost works through more rows than one round holds", async () => {
        const t = (current = root());

        await t.run(async (ctx) => {
            for (let index = 0; index < 45; index += 1) {
                // eslint-disable-next-line no-await-in-loop -- rows are written one after the other
                await ctx.db.insert("public_check_snapshots", { createdAt: T0 - index, expiresAt: T0 + DAY, json: "{}", locale: "de", origin: "https://beispiel.de", token: `t-${String(index)}`.padEnd(22, "x") });
            }
        });

        expect(await t.run((ctx) => ctx.runMutation(publicChecks.removeHost, { host: "beispiel.de" }))).toEqual({ deleted: 45 });
        expect(await rows(t)).toHaveLength(0);
    });

    it("blockHost deletes the host's snapshots and writes it on the block list once, however it is written, with and without www", async () => {
        const t = (current = root());
        const blocks = () => t.run((ctx) => ctx.db.query("public_check_blocks").collect());
        const isBlocked = (host: string) => t.run((ctx) => ctx.runQuery(publicChecks.blocked, { host }));

        await save(t);
        await save(t, { locale: "en" });
        await save(t, { origin: "https://www.beispiel.de" });
        const other = await save(t, { origin: "https://anders.de" });

        expect(await isBlocked("beispiel.de")).toBe(false);
        expect(await t.run((ctx) => ctx.runMutation(publicChecks.blockHost, { host: " https://WWW.Beispiel.DE/impressum ", note: "Anfrage vom 22.12.2026" }))).toEqual({ blocked: true, deleted: 3, host: "beispiel.de" });
        expect((await rows(t)).map((row) => row.token)).toEqual([other.token]);
        expect((await blocks()).map(({ createdAt, host, note }) => ({ createdAt, host, note }))).toEqual([{ createdAt: T0, host: "beispiel.de", note: "Anfrage vom 22.12.2026" }]);
        expect(await isBlocked("beispiel.de")).toBe(true);
        expect(await isBlocked("anders.de")).toBe(false);
        expect(await isBlocked("shop.beispiel.de")).toBe(false);

        // Again, for the bare host: one row still, the note replaced, nothing left to delete.
        expect(await t.run((ctx) => ctx.runMutation(publicChecks.blockHost, { host: "beispiel.de", note: "zweite Mail" }))).toEqual({ blocked: true, deleted: 0, host: "beispiel.de" });
        expect((await blocks()).map((row) => row.note)).toEqual(["zweite Mail"]);

        // A host that is not a host blocks nothing.
        expect(await t.run((ctx) => ctx.runMutation(publicChecks.blockHost, { host: "ht tp://%%" }))).toEqual({ blocked: false, deleted: 0, host: null });
        expect(await blocks()).toHaveLength(1);
    });

    it("unblockHost takes the host off the list, in any spelling, and does not bring the snapshots back", async () => {
        const t = (current = root());

        await save(t);
        await t.run((ctx) => ctx.runMutation(publicChecks.blockHost, { host: "beispiel.de" }));
        await t.run((ctx) => ctx.runMutation(publicChecks.blockHost, { host: "anders.de" }));

        expect(await t.run((ctx) => ctx.runMutation(publicChecks.unblockHost, { host: "www.Beispiel.de" }))).toEqual({ removed: 1 });
        expect(await t.run((ctx) => ctx.runMutation(publicChecks.unblockHost, { host: "beispiel.de" }))).toEqual({ removed: 0 });
        expect(await t.run((ctx) => ctx.runQuery(publicChecks.blocked, { host: "beispiel.de" }))).toBe(false);
        expect(await t.run((ctx) => ctx.runQuery(publicChecks.blocked, { host: "anders.de" }))).toBe(true);
        expect((await t.run((ctx) => ctx.db.query("public_check_blocks").collect())).map((row) => row.host)).toEqual(["anders.de"]);
        expect(await rows(t)).toHaveLength(0);
    });

    it("blockHost and unblockHost run on the root shard only", async () => {
        const t = lunoraTest(schema, { shardKey: "org_1" });

        await expect(t.run((ctx) => ctx.runMutation(publicChecks.blockHost, { host: "beispiel.de" }))).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.run((ctx) => ctx.runMutation(publicChecks.unblockHost, { host: "beispiel.de" }))).rejects.toMatchObject({ code: "FORBIDDEN" });
        expect(await t.run((ctx) => ctx.db.query("public_check_blocks").collect())).toHaveLength(0);
        t.close();
    });

    it("prune and removeHost run on the root shard only", async () => {
        const t = lunoraTest(schema, { shardKey: "org_1" });

        await expect(t.run((ctx) => ctx.runMutation(publicChecks.prune, {}))).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.run((ctx) => ctx.runMutation(publicChecks.removeHost, { host: "beispiel.de" }))).rejects.toMatchObject({ code: "FORBIDDEN" });
        t.close();
    });
});

describe("the glue between the check and the store", () => {
    const row = (json: string, extra: Partial<{ created: boolean }> = {}) => ({ createdAt: 5, created: true, expiresAt: 50, json, token: "tok", ...extra });

    it("hands the stored report back parsed, with its token and dates", async () => {
        const log = vi.fn();
        const reuse = reuseOf(async () => row('{"findings":[]}'), log);

        expect(await reuse("https://beispiel.de", "de", 0)).toEqual({ checkedAt: 5, expiresAt: 50, report: { findings: [] }, token: "tok" });
        expect(log).not.toHaveBeenCalled();
    });

    it("treats a store that fails, answers nothing, holds unreadable JSON, or does not answer in time as no stored result, and logs only the error's name", async () => {
        const log = vi.fn();

        expect(await reuseOf(async () => null, log)("https://beispiel.de", "de", 0)).toBeUndefined();
        expect(await reuseOf(async () => row("{not json"), log)("https://beispiel.de", "de", 0)).toBeUndefined();
        expect(
            await reuseOf(async () => {
                throw new TypeError("secret detail https://beispiel.de");
            }, log)("https://beispiel.de", "de", 0),
        ).toBeUndefined();
        expect(log).toHaveBeenCalledWith("free_check_snapshot_read_failed", { error: "TypeError" });
        expect(JSON.stringify(log.mock.calls)).not.toContain("secret detail");

        const slow = reuseOf(() => new Promise(() => undefined), log, 20);

        expect(await slow("https://beispiel.de", "de", 0)).toBeUndefined();
        expect(log).toHaveBeenCalledWith("free_check_snapshot_read_failed", { error: "TimeoutError" });
    });

    it("stores the report as JSON under a signed token, and loses the link, not the check, when the store fails, has no secret, or is slow", async () => {
        const log = vi.fn();
        const saveRow = vi.fn(async (args: { json: string; locale: "de" | "en"; origin: string; token: string }) => ({ created: true, createdAt: 7, expiresAt: 70, json: args.json, token: args.token }));
        const saved = await saveOf(SECRET, saveRow, log)("https://beispiel.de", "en", { findings: [1] });

        expect(saveRow).toHaveBeenCalledWith({ json: '{"findings":[1]}', locale: "en", origin: "https://beispiel.de", token: expect.stringMatching(/^[A-Za-z0-9_-]{22}\.[0-9a-f]{16}$/) });
        expect(saved).toMatchObject({ checkedAt: 7, expiresAt: 70 });
        expect(saved?.keptReport).toBeUndefined();

        expect(
            await saveOf(
                SECRET,
                async () => {
                    throw new Error("down");
                },
                log,
            )("https://beispiel.de", "de", {}),
        ).toBeUndefined();
        expect(log).toHaveBeenCalledWith("free_check_snapshot_save_failed", { error: "Error" });

        expect(await saveOf("", saveRow, log)("https://beispiel.de", "de", {})).toBeUndefined();
        expect(await saveOf(SECRET, () => new Promise(() => undefined), log, 20)("https://beispiel.de", "de", {})).toBeUndefined();
        expect(log).toHaveBeenCalledWith("free_check_snapshot_save_failed", { error: "TimeoutError" });
    });

    it("gives the report that is already stored when another check of the page was first, so the link and the report agree", async () => {
        const saved = await saveOf(SECRET, async () => row('{"from":"the other check"}', { created: false }), vi.fn())("https://beispiel.de", "de", { from: "mine" });

        expect(saved).toMatchObject({ checkedAt: 5, keptReport: { from: "the other check" }, token: "tok" });
    });
});

describe("what the read route answers for a link", () => {
    it("gives the report and its dates for a token this server signed, and asks the store for nothing else", async () => {
        const token = await newSnapshotToken(SECRET);
        const read = vi.fn(async () => ({ createdAt: 5, expiresAt: 50, json: '{"a":1}', locale: "en" as const, origin: "https://beispiel.de", token }));

        expect(await readSnapshot(SECRET, token, read)).toEqual({ checkedAt: 5, expiresAt: 50, locale: "en", origin: "https://beispiel.de", report: { a: 1 } });

        const forged = await readSnapshot(SECRET, `${"A".repeat(22)}.${"0".repeat(16)}`, read);
        const badShape = await readSnapshot(SECRET, "x".repeat(300), read);
        const otherSecret = await readSnapshot("another-secret", token, read);

        expect([forged, badShape, otherSecret]).toEqual([undefined, undefined, undefined]);
        // Only the first call reached the store: a made-up token is turned away before the database is asked.
        expect(read).toHaveBeenCalledTimes(1);
    });

    it("answers an unknown and an expired link, and unreadable JSON, the same way: nothing", async () => {
        const token = await newSnapshotToken(SECRET);

        expect(await readSnapshot(SECRET, token, async () => null)).toBeUndefined();
        expect(await readSnapshot(SECRET, token, async () => ({ createdAt: 1, expiresAt: 2, json: "{broken", locale: "de" as const, origin: "https://beispiel.de", token }))).toBeUndefined();
    });
});
