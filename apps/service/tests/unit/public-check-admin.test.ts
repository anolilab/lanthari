import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as admin from "../../lunora/public-check-admin";
import schema from "../../lunora/schema";

/**
 * The platform admin's three actions on the free check's objections, through the real actions and the real internal functions behind them, reading the ROWS:
 * a refusal changes none, and the admin's calls delete the right snapshots and write and remove the right block.
 */

const ROOT = "__root__";
const T0 = Date.UTC(2026, 11, 22, 10);
const DAY = 86_400_000;
const platform = { appRole: "admin", userId: "admin_1" };
const owner = { activeOrganizationId: "org_a", orgRole: "owner", userId: "u1" };

let opened: { close: () => void }[] = [];

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
});

afterEach(() => {
    for (const t of opened) {
        t.close();
    }

    opened = [];
    vi.useRealTimers();
});

const seeded = async () => {
    const t = lunoraTest(schema, { shardKey: ROOT });

    opened.push(t);

    await t.run(async (ctx) => {
        for (const [index, [origin, locale]] of [["https://beispiel.de", "de"], ["https://beispiel.de", "en"], ["https://www.beispiel.de", "de"], ["https://anders.de", "de"]].entries()) {
            // eslint-disable-next-line no-await-in-loop -- rows are written one after the other
            await ctx.db.insert("public_check_snapshots", { createdAt: T0, expiresAt: T0 + 7 * DAY, json: "{}", locale: locale as "de" | "en", origin: origin!, token: `t${String(index)}`.padEnd(22, "x") });
        }
    });

    return t;
};

const origins = async (t: Awaited<ReturnType<typeof seeded>>) => (await t.run((ctx) => ctx.db.query("public_check_snapshots").collect())).map((row) => `${row.origin} ${row.locale}`).toSorted();
const blocks = async (t: Awaited<ReturnType<typeof seeded>>) => (await t.run((ctx) => ctx.db.query("public_check_blocks").collect())).map((row) => row.host);

describe("the platform admin's actions on the free check", () => {
    it("refuse an organisation's owner and a caller who is not signed in, and change no row", async () => {
        const t = await seeded();
        const before = await origins(t);

        for (const caller of [t.withIdentity(owner), t.withIdentity({ ...platform, appRole: "user" })]) {
            await expect(caller.action(admin.adminBlockHost, { host: "beispiel.de" })).rejects.toMatchObject({ code: "FORBIDDEN" });
            await expect(caller.action(admin.adminRemoveHost, { host: "beispiel.de" })).rejects.toMatchObject({ code: "FORBIDDEN" });
            await expect(caller.action(admin.adminUnblockHost, { host: "beispiel.de" })).rejects.toMatchObject({ code: "FORBIDDEN" });
        }

        await expect(t.action(admin.adminBlockHost, { host: "beispiel.de" })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
        expect(await origins(t)).toEqual(before);
        expect(await blocks(t)).toEqual([]);
    });

    it("adminRemoveHost deletes the website's results in both languages and with or without www, blocks nothing, and leaves the other websites", async () => {
        const t = await seeded();

        expect(await t.withIdentity(platform).action(admin.adminRemoveHost, { host: "https://WWW.Beispiel.de/impressum" })).toEqual({ blocked: false, deleted: 3, host: "beispiel.de" });
        expect(await origins(t)).toEqual(["https://anders.de de"]);
        expect(await blocks(t)).toEqual([]);
    });

    it("adminBlockHost deletes the results and writes the host once, adminUnblockHost takes it off, and each answers what the website's state is", async () => {
        const t = await seeded();
        const as = t.withIdentity(platform);

        expect(await as.action(admin.adminBlockHost, { host: "www.beispiel.de", note: "Mail vom 22.12." })).toEqual({ blocked: true, deleted: 3, host: "beispiel.de" });
        expect(await as.action(admin.adminBlockHost, { host: "beispiel.de" })).toEqual({ blocked: true, deleted: 0, host: "beispiel.de" });
        expect(await origins(t)).toEqual(["https://anders.de de"]);
        expect(await blocks(t)).toEqual(["beispiel.de"]);
        // The removal reports the block it does not touch.
        expect(await as.action(admin.adminRemoveHost, { host: "beispiel.de" })).toEqual({ blocked: true, deleted: 0, host: "beispiel.de" });

        expect(await as.action(admin.adminUnblockHost, { host: "https://beispiel.de" })).toEqual({ blocked: false, deleted: 0, host: "beispiel.de" });
        expect(await blocks(t)).toEqual([]);
        expect(await origins(t)).toEqual(["https://anders.de de"]);
    });

    it("refuse what is not a website's host or address, and change no row", async () => {
        const t = await seeded();

        for (const host of ["ht tp://%%", "   ", `${"a".repeat(260)}.de`]) {
            // eslint-disable-next-line no-await-in-loop -- in order
            await expect(t.withIdentity(platform).action(admin.adminBlockHost, { host })).rejects.toMatchObject({ code: "BAD_REQUEST" });
        }

        expect(await blocks(t)).toEqual([]);
        expect(await origins(t)).toHaveLength(4);
    });

    it("adminRecent lists the websites whose result is still stored, newest first and page by page, without the report and its link", async () => {
        const t = lunoraTest(schema, { shardKey: ROOT });

        opened.push(t);
        await t.run(async (ctx) => {
            for (let index = 0; index < 46; index += 1) {
                const createdAt = T0 - index * 4 * 3_600_000;

                // eslint-disable-next-line no-await-in-loop -- rows are written one after the other
                await ctx.db.insert("public_check_snapshots", { createdAt, expiresAt: createdAt + 7 * DAY, json: '{"secret":1}', locale: "de", origin: `https://s${String(index)}.de`, token: `t${String(index)}`.padEnd(22, "x") });
            }
        });

        const seen: { checkedAt: number; locale: string; origin: string }[] = [];
        const sizes: number[] = [];
        let cursor: string | null = null;

        do {
            // eslint-disable-next-line no-await-in-loop -- each page starts where the one before ended
            const page: { checks: typeof seen; cursor: string | null } = await t.withIdentity(platform).action(admin.adminRecent, { cursor });

            seen.push(...page.checks);
            sizes.push(page.checks.length);
            cursor = page.cursor;
        } while (cursor !== null);

        // Seven days hold the first 42 of them (one every four hours); the older ones are over, though the nightly clean-up has not deleted them yet.
        expect(sizes).toEqual([20, 20, 2]);
        expect(seen.map((row) => row.origin)).toEqual(Array.from({ length: 42 }, (_, index) => `https://s${String(index)}.de`));
        expect(seen[0]).toEqual({ checkedAt: T0, locale: "de", origin: "https://s0.de" });
    });

    it("run on the root shard only", async () => {
        const t = lunoraTest(schema, { shardKey: "org_1" });

        opened.push(t);
        await expect(t.withIdentity(platform).action(admin.adminBlockHost, { host: "beispiel.de" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
});
