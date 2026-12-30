import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { countStub, internal, noteHostStub } from "../support/internal-shim";

/* The first checks of one organisation's sites start one after another: all checks share one engine. */

const ORG = "org_1";
const MINUTE = 60_000;

const harness = () =>
    lunoraTest(schema, {
        functions: {
            "metrics:increment": countStub,
            "referrals:noteHost": noteHostStub,
            // The check itself never ends here: a site whose first check is running has no result yet, like in production.
            "runs:execute": noteHostStub,
            "runs:scheduled": internal.runs.scheduled,
            "sites:recordVerification": sites.recordVerification,
            "trials:noteHost": noteHostStub,
            "verification:recheck": verification.recheck,
        } as never,
        shardKey: ORG,
    }).withIdentity({ activeOrganizationId: ORG, orgRole: "owner", userId: "u1" });

type Harness = ReturnType<typeof harness>;
let current: Harness | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-24T10:00:00Z"));
});

afterEach(() => {
    current?.close();
    vi.useRealTimers();
});

const prove = async (t: Harness, siteId: Awaited<ReturnType<typeof add>>) => t.run((ctx) => ctx.runMutation(sites.recordVerification, { method: "file", ok: true, organizationId: ORG, siteId }));

const add = async (t: Harness, address: string) => t.mutation(sites.create, { address, cadence: "daily", language: "de" });

const site = async (t: Harness, siteId: Awaited<ReturnType<typeof add>>) => (await t.query(sites.get, { siteId })).site;

/** Minutes from now to the site's next check. */
const wait = async (t: Harness, siteId: Awaited<ReturnType<typeof add>>) => (((await site(t, siteId)).nextRunAt ?? Number.NaN) - Date.now()) / MINUTE;

const start = async (addresses: string[]) => {
    const t = (current = harness());

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

    return { ids: await Promise.all(addresses.map((address) => add(t, address))), t };
};

describe("firstCheckIn", () => {
    it("is now for the only site, and a gap after the latest of the others", () => {
        expect(runs.firstCheckIn([], 1000)).toBe(0);
        expect(runs.firstCheckIn([{}, { firstCheckAt: 1000 }], 1000)).toBe(3 * MINUTE);
        expect(runs.firstCheckIn([{ firstCheckAt: 0 }, { firstCheckAt: 6 * MINUTE }], MINUTE)).toBe(8 * MINUTE);
        expect(runs.firstCheckIn([{ firstCheckAt: 0 }], 60 * MINUTE)).toBe(0);
    });
});

describe("sites proven in a row", () => {
    it("start their first checks three minutes apart, the first one at once", async () => {
        const { ids, t } = await start(["a.example.de", "b.example.de", "c.example.de"]);

        for (const siteId of ids) {
            await prove(t, siteId);
        }

        expect(await Promise.all(ids.map((siteId) => wait(t, siteId)))).toEqual([0, 3, 6]);
    });

    it("wait a gap, not a cadence, behind a first check that is running and has no result yet", async () => {
        const { ids, t } = await start(["a.example.de", "b.example.de"]);

        await prove(t, ids[0]!);
        await t.scheduler.advance(1);
        vi.setSystemTime(Date.now() + MINUTE);

        // The running check has moved the site's next check a day out.
        expect(await wait(t, ids[0]!)).toBeGreaterThan(23 * 60);

        await prove(t, ids[1]!);
        expect(await wait(t, ids[1]!)).toBe(2);
    });

    it("do not wait for a first check long ago", async () => {
        const { ids, t } = await start(["a.example.de", "b.example.de"]);

        await prove(t, ids[0]!);
        vi.setSystemTime(Date.now() + 60 * MINUTE);
        await prove(t, ids[1]!);

        expect(await wait(t, ids[1]!)).toBe(0);
    });

    it("take a new turn when they were paused before their first check and are resumed", async () => {
        const { ids, t } = await start(["a.example.de", "b.example.de"]);

        await prove(t, ids[0]!);
        await prove(t, ids[1]!);
        await t.mutation(sites.setPaused, { paused: true, siteId: ids[0]! });
        await t.mutation(sites.setPaused, { paused: false, siteId: ids[0]! });

        expect(await wait(t, ids[0]!)).toBe(6);
    });
});
