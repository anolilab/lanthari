import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it } from "vitest";

import { hasOlderRuns, historyOf, mergeRuns, moreRuns, olderThan, RUNS_DEFAULT, RUNS_PAGE, RUNS_PAGE_MAX, runsLimit, runsToFetch } from "../../lunora/lib/run-history";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };

let current: ReturnType<typeof harness> | undefined;

afterEach(() => {
    current?.close();
    current = undefined;
});

const harness = () => lunoraTest(schema, { functions: {}, shardKey: ORG }).withIdentity(owner);

/** A site with `count` finished runs, one a day, the first at 1. `ownedBy` is the organisation the rows name as theirs. */
const siteWithRuns = async (count: number, ownedBy = ORG) => {
    const t = (current = harness());
    const siteId = await t.run(async (ctx) => {
        const id = await ctx.db.insert("sites", {
            address: "https://kunde.example.de",
            cadence: "daily",
            createdAt: 1,
            createdBy: "u1",
            host: "kunde.example.de",
            language: "de",
            minAlertSeverity: "low",
            name: "Kunde",
            organizationId: ownedBy,
            paused: false,
            recipients: [],
            verification: { state: "verified", token: "t" },
        });

        for (let index = 1; index <= count; index += 1) {
            // eslint-disable-next-line no-await-in-loop -- the rows are written one after the other
            await ctx.db.insert("runs", { findings: [], organizationId: ownedBy, siteId: id, siteVerified: true, startedAt: index, state: "complete", trigger: "schedule" });
        }

        return id;
    });

    return { siteId, t };
};

describe("the run list's limit", () => {
    it("is 30 when none is sent, the newest first", async () => {
        const { siteId, t } = await siteWithRuns(45);
        const list = await t.query(runs.list, { siteId });

        expect(list).toHaveLength(RUNS_DEFAULT);
        expect(list[0]?.startedAt).toBe(45);
        expect(list.at(-1)?.startedAt).toBe(16);
    });

    it("returns more with a larger limit, and the same newest ones first", async () => {
        const { siteId, t } = await siteWithRuns(45);
        const list = await t.query(runs.list, { limit: 40, siteId });

        expect(list).toHaveLength(40);
        expect(list.map((run) => run.startedAt)).toStrictEqual(Array.from({ length: 40 }, (_, index) => 45 - index));
        expect(await t.query(runs.list, { limit: 5, siteId })).toHaveLength(5);
        expect(await t.query(runs.list, { limit: 100, siteId })).toHaveLength(45);
    });

    it("is cut to 100 a page", async () => {
        const { siteId, t } = await siteWithRuns(105);

        expect(await t.query(runs.list, { limit: RUNS_PAGE_MAX, siteId })).toHaveLength(100);
        expect(await t.query(runs.list, { limit: 1000, siteId })).toHaveLength(100);
        expect(await t.query(runs.list, { limit: Number.MAX_SAFE_INTEGER, siteId })).toHaveLength(100);
    });

    it("refuses 0, a negative, a fraction and a number that is none", async () => {
        const { siteId, t } = await siteWithRuns(2);

        for (const limit of [0, -1, -30, 1.5, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
            // eslint-disable-next-line no-await-in-loop -- one refusal after the other
            await expect(t.query(runs.list, { limit, siteId })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        }
    });

    it("still answers only the organisation's own site", async () => {
        const { siteId, t } = await siteWithRuns(1);

        await expect(t.withIdentity({ ...owner, activeOrganizationId: "org_2" }).query(runs.list, { limit: 400, siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
});

describe("walking back with a cursor", () => {
    it("reaches every run of a daily Agency site's two years, 100 at a time, each once and newest first", async () => {
        const { siteId, t } = await siteWithRuns(730);
        const seen: number[] = [];
        let before: number | undefined;

        for (let pages = 0; pages < 20; pages += 1) {
            // eslint-disable-next-line no-await-in-loop -- each page starts behind the oldest run of the one before
            const page = await t.query(runs.list, { ...(before === undefined ? {} : { before }), limit: RUNS_PAGE_MAX, siteId });

            seen.push(...page.map((run) => run.startedAt));

            if (page.length < RUNS_PAGE_MAX) {
                break;
            }

            before = olderThan(page);
        }

        expect(seen).toStrictEqual(Array.from({ length: 730 }, (_, index) => 730 - index));
    });

    it("answers the 30 before the cursor by default, and nothing behind the oldest run", async () => {
        const { siteId, t } = await siteWithRuns(45);
        const page = await t.query(runs.list, { before: 20, siteId });

        expect(page.map((run) => run.startedAt)).toStrictEqual(Array.from({ length: 19 }, (_, index) => 19 - index));
        expect(await t.query(runs.list, { before: 1, siteId })).toStrictEqual([]);
    });

    it("leaves the answer of a call without a cursor as it was", async () => {
        const { siteId, t } = await siteWithRuns(45);

        expect((await t.query(runs.list, { siteId })).map((run) => run.startedAt)).toStrictEqual(Array.from({ length: 30 }, (_, index) => 45 - index));
    });

    it("refuses a cursor that is no time", async () => {
        const { siteId, t } = await siteWithRuns(2);

        for (const before of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
            // eslint-disable-next-line no-await-in-loop -- one refusal after the other
            await expect(t.query(runs.list, { before, siteId })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        }
    });

    it("refuses a caller whose organisation's shard is not the one the site is stored on", async () => {
        const { siteId, t } = await siteWithRuns(3);

        await expect(t.withIdentity({ ...owner, activeOrganizationId: "org_2" }).query(runs.list, { before: 100, siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("does not hand over a site that says it belongs to another organisation, though it is stored on the caller's shard", async () => {
        const { siteId, t } = await siteWithRuns(3, "org_2");

        // The caller is on the right shard, so the shard guard lets them in: the check on the site's owner is what refuses.
        await expect(t.query(runs.list, { siteId })).rejects.toMatchObject({ code: "NOT_FOUND" });
        await expect(t.query(runs.list, { before: 100, siteId })).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
});

describe("the site page's history", () => {
    it("asks for one run more than it shows, to tell whether older ones exist", () => {
        expect(runsToFetch(RUNS_PAGE)).toBe(31);
        expect(runsToFetch(RUNS_PAGE_MAX)).toBe(RUNS_PAGE_MAX);
    });

    it("offers older runs while the answer held more than is shown", () => {
        expect(hasOlderRuns(31, 30)).toBe(true);
        expect(hasOlderRuns(30, 30)).toBe(false);
        expect(hasOlderRuns(12, 30)).toBe(false);
    });

    it("walks a history of 730 runs to the end with the button's pages of 30, with no cap", async () => {
        const { siteId, t } = await siteWithRuns(730);
        let shown = await t.query(runs.list, { limit: runsToFetch(RUNS_PAGE), siteId });
        let more = hasOlderRuns(shown.length, RUNS_PAGE);
        let presses = 0;

        shown = shown.slice(0, RUNS_PAGE);

        while (more) {
            // eslint-disable-next-line no-await-in-loop -- each press asks behind the oldest run shown
            const page = await t.query(runs.list, { before: olderThan(shown), limit: runsToFetch(RUNS_PAGE), siteId });

            more = hasOlderRuns(page.length, RUNS_PAGE);
            shown = mergeRuns(shown, page.slice(0, RUNS_PAGE));
            presses += 1;
        }

        expect(shown).toHaveLength(730);
        expect(new Set(shown.map((run) => String(run._id))).size).toBe(730);
        expect(presses).toBe(24);
    });

    it("keeps a run once when the newest page and the older ones overlap, newest first", () => {
        const run = (id: string, startedAt: number) => ({ _id: id, startedAt });

        expect(mergeRuns([run("c", 3), run("b", 2)], [run("b", 2), run("a", 1)]).map((entry) => entry._id)).toStrictEqual(["c", "b", "a"]);
        expect(olderThan([run("c", 3), run("a", 1)])).toBe(1);
        expect(olderThan([])).toBeUndefined();
    });

    it("keeps offering the button when a check finishes while the page is open and before it is pressed", () => {
        const run = (startedAt: number) => ({ _id: `r${String(startedAt)}`, startedAt });
        // 45 runs; the page asks for 31 and shows 30.
        const live = (newest: number) => Array.from({ length: 31 }, (_, index) => run(newest - index));

        expect(moreRuns(live(45).length, 0, false)).toBe(true);
        // A new run (46) arrives: the answer is still 31 long, the button stays.
        expect(moreRuns(live(46).length, 0, false)).toBe(true);
        expect(historyOf(live(46), [])).toHaveLength(30);
        // A site with 12 runs has nothing older.
        expect(moreRuns(12, 0, false)).toBe(false);
    });

    it("keeps every run when a new check pushes the oldest live one out, each shown once, and ends the walk when a page came back short", () => {
        const run = (startedAt: number) => ({ _id: `r${String(startedAt)}`, startedAt });
        const range = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, index) => run(from - index));
        // The person pressed with runs 45 down to 16 shown and read the page behind them (15 down to 1); then run 46 arrived.
        const kept = historyOf(range(45, 15), range(15, 1));
        const shown = historyOf(range(46, 16), kept);

        expect(shown.map((entry) => entry.startedAt)).toEqual(range(46, 1).map((entry) => entry.startedAt));
        expect(moreRuns(31, kept.length, false)).toBe(true);
        expect(moreRuns(31, kept.length, true)).toBe(false);
    });

    it("accepts what the page sends", () => {
        expect(runsLimit(undefined)).toBe(RUNS_DEFAULT);
        expect(runsLimit(runsToFetch(RUNS_PAGE))).toBe(31);
    });
});
