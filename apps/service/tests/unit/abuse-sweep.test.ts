import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as abuse from "../../lunora/abuse";
import { addressRange } from "../../lunora/lib/range-cap";
import schema from "../../lunora/schema";

/**
 * The counters of the free check and of the organisation cap hold an address (the visitor, or the /24 or /64 range). `take` removes five
 * expired rows per call, so on a quiet night a row could stay; the nightly sweep deletes every row whose window is over.
 */

const ROOT = "__root__";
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

const rows = (t: ReturnType<typeof root>) => t.run((ctx) => ctx.db.query("usage_counters").collect());
const sweep = (t: ReturnType<typeof root>) => t.run((ctx) => ctx.runMutation(abuse.sweep, {}));

describe("the nightly sweep of the counters", () => {
    it("deletes the counters of an address range once their window is over, with no further check to trigger it", async () => {
        const t = (current = root());
        const range = addressRange("203.0.113.77");

        expect(range).toBe("203.0.113.0/24");
        await t.run((ctx) => ctx.runMutation(abuse.take, { key: `org:range:${String(range)}`, limit: 10, windowMs: DAY }));
        await t.run((ctx) => ctx.runMutation(abuse.take, { key: "pub:h:203.0.113.77", limit: 3, windowMs: HOUR }));
        await t.run((ctx) => ctx.runMutation(abuse.take, { key: "pub:d:203.0.113.77", limit: 10, windowMs: DAY }));
        expect(await rows(t)).toHaveLength(3);

        // A day later the daily windows are over but their counters are still the one after; nothing is deleted that could still be read.
        vi.setSystemTime(T0 + DAY);
        expect((await sweep(t)).deleted).toBe(1);
        expect(await rows(t)).toHaveLength(2);

        // Three days after the first count, with no check in between, nothing of the address is left.
        vi.setSystemTime(T0 + 3 * DAY);
        expect((await sweep(t)).deleted).toBe(2);
        expect(await rows(t)).toHaveLength(0);
    });

    it("keeps the counter of a window that has not ended, and the month's global one", async () => {
        const t = (current = root());

        await t.run(async (ctx) => {
            await ctx.db.insert("usage_counters", { count: 4, expiresAt: T0 + HOUR, key: "pub:h:live:1" });
            await ctx.db.insert("usage_counters", { count: 900, expiresAt: T0 + 40 * DAY, key: "pub:global:2026-12:1" });
            await ctx.db.insert("usage_counters", { count: 1, expiresAt: T0 - 3 * DAY, key: "pub:d:old:1" });
        });

        expect((await sweep(t)).deleted).toBe(1);
        expect((await rows(t)).map((row) => row.key).toSorted()).toEqual(["pub:global:2026-12:1", "pub:h:live:1"]);
    });

    it("works through a backlog a batch at a time", async () => {
        const t = (current = root());

        await t.run(async (ctx) => {
            for (let index = 0; index < 201; index += 1) {
                // eslint-disable-next-line no-await-in-loop -- rows are written one after the other
                await ctx.db.insert("usage_counters", { count: 1, expiresAt: T0 - 3 * DAY, key: `pub:d:${String(index)}:1` });
            }
        });

        expect((await sweep(t)).deleted).toBe(200);
        expect(t.scheduler.list().map((job) => job.functionPath)).toEqual(["abuse:sweep"]);
        expect((await sweep(t)).deleted).toBe(1);
        expect(await rows(t)).toHaveLength(0);
    });

    it("runs on the root shard only", async () => {
        const t = lunoraTest(schema, { shardKey: "org_1" });

        await expect(t.run((ctx) => ctx.runMutation(abuse.sweep, {}))).rejects.toMatchObject({ code: "FORBIDDEN" });
        t.close();
    });
});
