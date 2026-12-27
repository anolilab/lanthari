import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as alerts from "../../lunora/alerts";
import * as findings from "../../lunora/findings";
import * as inventory from "../../lunora/inventory";
import { isListed, MAX_ROWS } from "../../lunora/lib/page-list";
import * as privacy from "../../lunora/privacy";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { report } from "../support/report";
import { countSql } from "../support/sql-count";

/*
 * Rotating through the pages of a website, judged per page: the page list the engine reports is stored, every check reads the pages
 * never read first and then the ones read longest ago, and a finding about a page counts as fixed, new or carried over by what
 * that page showed when it was read, never by which pages a check happened to pick.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const HOST = "kunde.example.de";
const url = (path: string): string => `https://${HOST}${path}`;

interface Spec {
    /** The finding's anchor when it is not the rule and the page (an address too long to name in backticks). */
    anchor?: string;
    comparedWith?: string[];
    ruleId: string;
    severity?: string;
    /** A finding about the site as a whole: it carries no page. */
    sitewide?: boolean;
    url: string;
}

/** The website as the fake engine knows it. */
interface World {
    /** Listed pages that never answer: the engine tries them and reads nothing. */
    dead: Set<string>;
    /** Raw addresses added to what the engine says it read and could judge (an address it should not send). */
    extraRead: string[];
    /** The address a listed page ends up at after its redirects. */
    finalOf: Record<string, string>;
    /** Without a page list in the answer (an engine that sends none). */
    noInventory: boolean;
    /** For the rules that read a browser result of their own, the pages that result judged; not sent when not set. */
    ruleJudged?: Record<string, string[]> | undefined;
    /** Overrides the pages a check reads; without it the start page and then the rotation in the order sent. */
    read?: string[];
    /** How many rotation addresses the engine reads in one check; the budget less the start page when not set. */
    rotationSlots?: number;
    rulesVersion: number;
    listed: string[];
    /** Where the engine says its page list came from. */
    source: "links" | "sitemap";
    requests: { budget: number; rotation: string[] }[];
    truncated: boolean;
    /** What each page shows when it is read. */
    truth: Record<string, Spec[]>;
}

const world: World = { dead: new Set(), extraRead: [], finalOf: {}, listed: [], noInventory: false, requests: [], rulesVersion: 7, source: "sitemap", truncated: false, truth: {} };

/** The address a listed page ends up at. */
const finalOf = (page: string): string => world.finalOf[page] ?? page;
const tokens = new Map<string, string>();

const keyOf = (spec: Spec): string => spec.anchor ?? `${spec.ruleId}|${finalOf(spec.url)}`;

const answer = (tried: string[]) => {
    const read = tried.filter((page) => !world.dead.has(page));
    const specs = read.flatMap((page) => world.truth[page] ?? []);
    const base = report({ findings: specs.map((spec) => ({ observation: `Beobachtung auf \`${finalOf(spec.url)}\``, ruleId: spec.ruleId, severity: spec.severity ?? "medium" })), rulesVersion: world.rulesVersion });
    // `page` is where the page ended up, `listedAs` the address the check asked for it under.
    const withPages = {
        ...base,
        findings: base.findings.map((finding, index) => ({
            ...finding,
            ...(specs[index]?.anchor === undefined ? {} : { anchor: specs[index]?.anchor }),
            ...(specs[index]?.sitewide ? {} : { listedAs: specs[index]?.url, page: finalOf(specs[index]?.url ?? "") }),
            ...(specs[index]?.comparedWith ? { comparedWith: specs[index]?.comparedWith } : {}),
        })),
    };

    return {
        ...(world.noInventory
            ? {}
            : {
                  inventory: {
                      attempted: tried,
                      judged: [...read.map((page) => finalOf(page)), ...world.extraRead],
                      read: [...read, ...world.extraRead],
                      ...(world.ruleJudged === undefined ? {} : { ruleJudged: world.ruleJudged }),
                      source: world.source,
                      truncated: world.truncated,
                      urls: world.listed.map((page) => ({ section: "/", url: page })),
                  },
              }),
        ms: 5,
        report: withPages,
    };
};

const network = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target = new URL(String(input));

    if (target.hostname === "engine.test") {
        const body = JSON.parse(String(init?.body)) as { budget: number; rotation: string[] };

        world.requests.push({ budget: body.budget, rotation: body.rotation });

        const start = url("/");
        // Without a rotation the engine picks from the list itself, in list order.
        const rotated = (body.rotation.length > 0 ? body.rotation : world.listed).filter((page) => world.listed.includes(page) && page !== start).slice(0, world.rotationSlots ?? body.budget - 1);

        return Response.json(answer(world.read ?? [start, ...rotated]));
    }

    if (target.hostname === "cloudflare-dns.com") {
        return Response.json({ Status: 0 });
    }

    const token = tokens.get(target.hostname);

    return target.pathname === "/" && token
        ? new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head></html>`, { headers: { "content-type": "text/html" } })
        : new Response("nope", { status: 404 });
}) as typeof fetch;

const harness = () =>
    lunoraTest(schema, {
        env: { ENGINE_URL: "http://engine.test" },
        fetch: network,
        functions: {
            "alerts:deliverData": alerts.deliverData,
            "inventory:record": inventory.record,
            "runs:eraseSiteRuns": runs.eraseSiteRuns,
            "runs:execute": runs.execute,
            "runs:fail": runs.fail,
            "runs:finish": runs.finish,
            "runs:runTarget": runs.runTarget,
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
    world.dead = new Set();
    world.extraRead = [];
    world.finalOf = {};
    world.noInventory = false;
    world.read = undefined;
    world.ruleJudged = undefined;
    world.rotationSlots = undefined;
    world.rulesVersion = 7;
    world.listed = [url("/")];
    world.requests = [];
    world.source = "sitemap";
    world.truncated = false;
    world.truth = {};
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

/** A verified site whose first check (the baseline) has run. */
const siteOn = async (plan: "free" | "pro", pages: string[], truth: Record<string, Spec[]> = {}, read?: string[]) => {
    const t = (current = harness());

    world.listed = pages;
    world.truth = truth;
    world.read = read;
    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan }));

    const siteId = await t.mutation(sites.create, { address: HOST, cadence: plan === "pro" ? "weekly" : "monthly", language: "de" });

    tokens.set(HOST, (await t.query(sites.get, { siteId })).site.verification.token);
    await t.action(verification.check, { siteId });
    await settle(t);

    return { siteId, t };
};

/** The next check, a week later, with the pages `read` (or the rotation) and what each shows now. */
const nextRun = async (t: Harness, options: { read?: string[]; truth?: Record<string, Spec[]> } = {}): Promise<void> => {
    world.read = options.read;

    if (options.truth) {
        world.truth = options.truth;
    }

    vi.setSystemTime(Date.now() + 8 * 24 * 3_600_000);
    await t.scheduler.advance(8 * 24 * 3_600_000);
    await settle(t);
};

const latest = async (t: Harness, siteId: Awaited<ReturnType<typeof siteOn>>["siteId"]) => (await t.query(runs.list, { siteId }))[0];

const stateOf = async (t: Harness, siteId: Awaited<ReturnType<typeof siteOn>>["siteId"], anchor: string) => (await t.query(findings.list, { siteId })).find((row) => row.anchor === anchor);

const P1 = url("/p1");
const P2 = url("/p2");
const P3 = url("/p3");
const P4 = url("/p4");
const START = url("/");
const F1: Spec = { ruleId: "seo-meta-description-long", url: P1 };
const F2: Spec = { ruleId: "seo-meta-description-long", url: P2 };

describe("the page list and the rotation", () => {
    it("asks the engine for the plan's budget and the pages never read, and stores the list it gets", async () => {
        const pages = [START, ...Array.from({ length: 30 }, (_value, index) => url(`/s/${String(index)}`))];
        const { siteId, t } = await siteOn("free", pages);

        expect(world.requests[0]?.budget).toBe(20);
        // Nothing is known before the first check, so it asks for nothing in particular.
        expect(world.requests[0]?.rotation).toStrictEqual([]);

        const summary = await t.query(inventory.summary, { siteId });

        expect(summary).toMatchObject({ known: 31, source: "sitemap", truncated: false });
        expect(summary.checkedRecently).toBe(20);
        expect(summary.neverChecked).toBe(11);
        expect((await t.query(sites.get, { siteId })).site.pageList).toMatchObject({ known: 31, source: "sitemap" });
    });

    it("sends the budget of each plan: Free 20, Pro 60, Agency 150", async () => {
        const budgets: number[] = [];

        for (const plan of ["free", "pro", "agency"] as const) {
            world.requests = [];
            await siteOn(plan, [START]);
            budgets.push(world.requests[0]?.budget ?? 0);
            current?.close();
            current = undefined;
        }

        expect(budgets).toStrictEqual([20, 60, 150]);
    });

    it("reads every page of a 50-page site in three checks on a 20-page budget", async () => {
        const pages = [START, ...Array.from({ length: 49 }, (_value, index) => url(`/s/${String(index)}`))];
        const { siteId, t } = await siteOn("free", pages);

        for (let round = 0; round < 2; round += 1) {
            await t.mutation(runs.start, { siteId });
            await settle(t);
        }

        const summary = await t.query(inventory.summary, { siteId });

        expect((await t.query(runs.list, { siteId })).filter((run) => run.state === "complete")).toHaveLength(3);
        expect(summary.known).toBe(50);
        expect(summary.neverChecked).toBe(0);
        // The second check was asked for the pages the first had not read, the third for the ones neither had.
        expect(world.requests[1]?.rotation.some((page) => world.requests[0]?.rotation.includes(page))).toBe(false);
    });

    it("sends the pages never tried first, then the ones tried longest ago", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1, P2, P3, P4]);

        await t.run(async (ctx) => {
            const rows = await ctx.db
                .query("site_inventory")
                .withIndex("bySiteUrl", (q) => q.eq("siteId", siteId))
                .collect();
            const by = new Map(rows.map((row) => [row.url, row._id]));

            await ctx.db.patch("site_inventory", by.get(START)!, { lastAttemptedAt: 500 });
            await ctx.db.patch("site_inventory", by.get(P1)!, { lastAttemptedAt: 300 });
            await ctx.db.patch("site_inventory", by.get(P2)!, { lastAttemptedAt: 100 });
            await ctx.db.patch("site_inventory", by.get(P3)!, { lastAttemptedAt: 0 });
            await ctx.db.patch("site_inventory", by.get(P4)!, { lastAttemptedAt: 0 });
        });

        const [run] = await t.query(runs.list, { siteId });
        const target = await t.run((ctx) => ctx.runQuery(runs.runTarget, { organizationId: ORG, runId: run!._id }));

        expect(target?.rotation.slice(0, 2).sort()).toStrictEqual([P3, P4]);
        expect(target?.rotation.slice(2)).toStrictEqual([P2, P1, START]);
    });

    it("never stores an address the engine would refuse as a rotation address", async () => {
        const long = url(`/${"x".repeat(1100)}`);
        const { siteId, t } = await siteOn("pro", [START, long, P1]);

        expect(await t.run((ctx) => ctx.db.query("site_inventory").withIndex("bySiteUrl", (q) => q.eq("siteId", siteId)).collect())).toHaveLength(2);

        const [run] = await t.query(runs.list, { siteId });
        const target = await t.run((ctx) => ctx.runQuery(runs.runTarget, { organizationId: ORG, runId: run!._id }));

        expect(target?.rotation.every((page) => page.length <= 1024)).toBe(true);
        // The page the list could not hold is never closed for being missing from it.
        await t.run(async (ctx) => {
            expect(await isListed(ctx, siteId, long)).toBe(true);
        });
    });
});

describe("the page list's bounds and upkeep", () => {
    it("drops a page that two discoveries in a row did not list, and keeps one that was missed once", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1, P2]);

        await nextRun(t, { read: [START] });
        world.listed = [START, P1];
        await nextRun(t, { read: [START] });

        let urls = (await t.query(inventory.list, { siteId })).rows.map((row) => row.url);

        expect(urls).toContain(P2);

        await nextRun(t, { read: [START] });
        urls = (await t.query(inventory.list, { siteId })).rows.map((row) => row.url);

        expect(urls).toStrictEqual([START, P1]);
    });

    it("drops nothing when the discovery was cut at its cap", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1, P2]);

        world.listed = [START];
        world.truncated = true;
        await nextRun(t, { read: [START] });
        await nextRun(t, { read: [START] });
        await nextRun(t, { read: [START] });

        expect((await t.query(inventory.list, { siteId })).rows.map((row) => row.url)).toStrictEqual([START, P1, P2]);
        expect((await t.query(inventory.summary, { siteId })).truncated).toBe(true);
    });

    it("drops nothing on a discovery that followed links or was a closed site's pages read, however often it repeats", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1, P2], { [P1]: [F1] }, [START, P1, P2]);

        // The engine could not read the sitemap (or robots.txt closed the site): its list is only the pages it read.
        world.source = "links";
        world.listed = [START];

        for (let round = 0; round < 3; round += 1) {
            await nextRun(t, { read: [START] });
        }

        expect((await t.query(inventory.list, { siteId })).rows.map((row) => row.url)).toStrictEqual([START, P1, P2]);
        // And what was found on the pages not read stays: nothing is closed as fixed.
        expect((await latest(t, siteId))?.findings.map((finding) => finding.key)).toStrictEqual([keyOf(F1)]);
        expect((await latest(t, siteId))?.diff?.fixed).toStrictEqual([]);
    });

    it("holds at most MAX_ROWS pages a site", async () => {
        const { siteId, t } = await siteOn("pro", [START]);

        await t.run(async (ctx) => {
            const site = await ctx.db.get("sites", siteId);

            await ctx.db.patch("sites", siteId, { pageList: { ...site!.pageList!, rows: MAX_ROWS - 2 } });
        });

        const result = await t.run((ctx) =>
            ctx.runMutation(inventory.record, {
                discovery: 5,
                entries: [P1, P2, P3, P4].map((page) => {
                    return { section: "/", url: page };
                }),
                organizationId: ORG,
                siteId,
            }),
        );

        expect(result.added).toBe(2);
    });

    it("finds a page again by its address with or without www, a trailing slash, another scheme or another case of the host, in one indexed read", async () => {
        const { siteId, t } = await siteOn("pro", [START, `https://www.${HOST}/p1/`]);

        await t.run(async (ctx) => {
            for (const address of [`https://${HOST}/p1`, `http://${HOST}/p1/`, `https://WWW.${HOST.toUpperCase()}/p1`]) {
                // eslint-disable-next-line no-await-in-loop -- a few addresses, one after the other
                expect(await isListed(ctx, siteId, address)).toBe(true);
            }

            expect(await isListed(ctx, siteId, `https://${HOST}/p9`)).toBe(false);
        });
        expect((await countSql(async () => {
            await t.run((ctx) => isListed(ctx, siteId, `http://${HOST}/p1`));
        })).reads).toBeLessThanOrEqual(3);
    });

    it("lists the pages in address order, from a prefix, a page at a time", async () => {
        const many = Array.from({ length: 60 }, (_value, index) => url(`/b/${String(index).padStart(2, "0")}`));
        const { siteId, t } = await siteOn("pro", [START, url("/a"), ...many]);
        const first = await t.query(inventory.list, { prefix: url("/b/"), siteId });
        const second = await t.query(inventory.list, { after: first.rows.at(-1)?.url, prefix: url("/b/"), siteId });

        expect(first.rows).toHaveLength(50);
        expect(first.more).toBe(true);
        expect(second.rows.map((row) => row.url)).toStrictEqual(many.slice(50));
        expect(second.more).toBe(false);
        expect(first.rows.every((row) => row.url.startsWith(url("/b/")))).toBe(true);
    });

    it("goes with the site and with the organisation", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1, P2]);

        await t.mutation(sites.remove, { siteId });
        await settle(t);

        expect(await t.run((ctx) => ctx.db.query("site_inventory").collect())).toHaveLength(0);

        const second = await siteOn("pro", [START, P1]);

        expect(await second.t.run((ctx) => ctx.db.query("site_inventory").collect())).not.toHaveLength(0);
        await second.t.run((ctx) => ctx.runMutation(privacy.eraseOrganization, { organizationId: ORG }));
        expect(await second.t.run((ctx) => ctx.db.query("site_inventory").collect())).toHaveLength(0);
    });
});

describe("judging per page", () => {
    it("shows no fixed and no new finding when two checks read different pages, and carries the findings of the pages not read", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1, P2, P3, P4], { [P1]: [F1], [P2]: [F2] }, [START, P1, P2]);

        await nextRun(t, { read: [START, P3, P4] });

        const run = await latest(t, siteId);

        expect(run?.diff).toMatchObject({ carried: 2, fixed: [], new: [], unchanged: 2 });
        expect(run?.findings.map((finding) => finding.key).sort()).toStrictEqual([keyOf(F1), keyOf(F2)]);
        expect(run?.findings.every((finding) => finding.lastSeenRunId !== undefined && finding.lastSeenAt !== undefined)).toBe(true);
        expect(run?.counts).toStrictEqual({ high: 0, low: 0, medium: 2 });
        // Their states are untouched: nothing was proven about them.
        await t.mutation(findings.setStatus, { anchor: keyOf(F1), siteId, status: "open" });
        await nextRun(t, { read: [START, P3] });
        expect(await stateOf(t, siteId, keyOf(F1))).toMatchObject({ status: "open" });
        expect((await stateOf(t, siteId, keyOf(F1)))?.verifiedAt ?? undefined).toBeUndefined();
    });

    it("keeps naming the check that last saw a carried finding, not the one before it", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1, P3], { [P1]: [F1] }, [START, P1]);
        const first = await latest(t, siteId);

        await nextRun(t, { read: [START, P3] });
        await nextRun(t, { read: [START] });

        const run = await latest(t, siteId);

        expect(run?.findings[0]).toMatchObject({ key: keyOf(F1), lastSeenRunId: first?._id });
    });

    it("marks a finding fixed when its page is read again without it, and a regression as new", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1], { [P1]: [F1] }, [START, P1]);

        await t.mutation(findings.setStatus, { anchor: keyOf(F1), siteId, status: "open" });
        await nextRun(t, { read: [START, P1], truth: { [P1]: [] } });

        expect((await latest(t, siteId))?.diff).toMatchObject({ fixed: [keyOf(F1)], new: [] });
        expect(await stateOf(t, siteId, keyOf(F1))).toMatchObject({ status: "fixed", verifiedAt: expect.any(Number) });

        await nextRun(t, { read: [START, P1], truth: { [P1]: [F1] } });

        expect((await latest(t, siteId))?.diff).toMatchObject({ fixed: [], new: [keyOf(F1)] });
        expect(await stateOf(t, siteId, keyOf(F1))).toMatchObject({ status: "open" });
    });

    it("does not treat the same finding on a page read again as new", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1, P3], { [P1]: [F1] }, [START, P1]);

        await nextRun(t, { read: [START, P3] });
        await nextRun(t, { read: [START, P1] });

        expect((await latest(t, siteId))?.diff).toMatchObject({ fixed: [], new: [], unchanged: 1 });
    });

    it("does not let another page's finding of the same rule keep a fixed page's state open", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1, P2], { [P1]: [F1] }, [START, P1, P2]);

        await t.mutation(findings.setStatus, { anchor: keyOf(F1), siteId, status: "open" });
        // P1 is fixed in the same check in which P2 gets a finding of the same rule that nobody has looked at.
        await nextRun(t, { read: [START, P1, P2], truth: { [P2]: [F2] } });

        expect(await stateOf(t, siteId, keyOf(F1))).toMatchObject({ status: "fixed", verifiedAt: expect.any(Number) });
    });

    it("cannot settle a duplicate title while the page it shared it with was not read, then does", async () => {
        const title: Spec = { comparedWith: [P2], ruleId: "seo-title-duplicate", url: P1 };
        const { siteId, t } = await siteOn("pro", [START, P1, P2], { [P1]: [title] }, [START, P1, P2]);

        // P1 is read again, P2 is not: the title is unique among the pages read, which proves nothing.
        await nextRun(t, { read: [START, P1], truth: { [P1]: [] } });

        expect((await latest(t, siteId))?.diff).toMatchObject({ carried: 1, fixed: [] });

        await nextRun(t, { read: [START, P1, P2], truth: { [P1]: [] } });

        expect((await latest(t, siteId))?.diff).toMatchObject({ fixed: [keyOf(title)] });
    });

    it("closes the findings of a page that left the page list, and keeps the ones of a page that is still on it", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1, P2], { [P1]: [F1], [P2]: [F2] }, [START, P1, P2]);

        world.listed = [START, P2];
        await nextRun(t, { read: [START] });
        expect((await latest(t, siteId))?.findings.map((finding) => finding.key).sort()).toStrictEqual([keyOf(F1), keyOf(F2)]);

        await nextRun(t, { read: [START] });

        const run = await latest(t, siteId);

        expect(run?.findings.map((finding) => finding.key)).toStrictEqual([keyOf(F2)]);
        expect(run?.diff?.fixed).toStrictEqual([keyOf(F1)]);
    });

    it("never closes anything on a list that was cut", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1], { [P1]: [F1] }, [START, P1]);

        world.listed = [START];
        world.truncated = true;
        await nextRun(t, { read: [START] });
        await nextRun(t, { read: [START] });

        expect((await latest(t, siteId))?.findings.map((finding) => finding.key)).toStrictEqual([keyOf(F1)]);
    });

    it("judges a finding about the site as a whole as before: gone is fixed", async () => {
        const wide: Spec = { ruleId: "technical-security-headers-missing", sitewide: true, url: START };
        const { siteId, t } = await siteOn("pro", [START, P1], { [START]: [wide] }, [START]);

        await nextRun(t, { read: [START, P1], truth: {} });

        expect((await latest(t, siteId))?.diff?.fixed).toStrictEqual([keyOf(wide)]);
    });

    it("shows a rules change as such, and carries the findings of the pages not read over it", async () => {
        world.rulesVersion = 6;

        const { siteId, t } = await siteOn("pro", [START, P1, P3], { [P1]: [F1] }, [START, P1]);

        world.rulesVersion = 7;
        await nextRun(t, { read: [START, P3] });

        const run = await latest(t, siteId);

        expect(run?.diff).toMatchObject({ carried: 1, rulesChanged: true });
        expect(run?.findings).toMatchObject([{ key: keyOf(F1), rulesChanged: true }]);
    });
});

describe("alerts", () => {
    it("name only the findings on pages read in that check, never a carried one", async () => {
        // A medium finding is below the site's default alert level, so these are high.
        const high1: Spec = { ...F1, severity: "high" };
        const high2: Spec = { ...F2, severity: "high" };
        const { siteId, t } = await siteOn("pro", [START, P1, P2, P3], { [P1]: [high1] }, [START, P1]);

        await nextRun(t, { read: [START, P2], truth: { [P1]: [high1], [P2]: [high2] } });

        const run = await latest(t, siteId);
        const data = await t.run((ctx) => ctx.runQuery(alerts.deliverData, { organizationId: ORG, runId: run!._id }));

        expect(run?.findings.map((finding) => finding.key).sort()).toStrictEqual([keyOf(F1), keyOf(F2)]);
        expect(run?.diff?.new).toStrictEqual([keyOf(F2)]);
        expect(data?.findings.map((finding) => finding.key)).toStrictEqual([keyOf(F2)]);
    });

    it("count a page read for the first time on a site that was checked before as news", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1, P3], {}, [START, P1]);

        await nextRun(t, { read: [START, P3], truth: { [P3]: [{ ruleId: "seo-meta-description-long", url: P3 }] } });

        expect((await latest(t, siteId))?.diff?.new).toStrictEqual([`seo-meta-description-long|${P3}`]);
    });
});

describe("a finding with a page, and the engine's answer", () => {
  it("is stored with its page and the pages it was compared with", async () => {
        const title: Spec = { comparedWith: [P2], ruleId: "seo-title-duplicate", url: P1 };
        const { siteId, t } = await siteOn("pro", [START, P1, P2], { [P1]: [title] }, [START, P1, P2]);

        expect((await latest(t, siteId))?.findings[0]).toMatchObject({ comparedWith: [P2], page: P1 });
    });
});

describe("carried findings in what leaves the app", () => {
    const carriedRun = async () => {
        const { siteId, t } = await siteOn("pro", [START, P1, P3], { [P1]: [F1] }, [START, P1]);
        const first = await latest(t, siteId);

        await nextRun(t, { read: [START, P3] });

        return { first, run: await latest(t, siteId), siteId, t };
    };

    it("puts them into the run with their own text, marked with the check and the date that last saw them, only when asked", async () => {
        const { first, run, t } = await carriedRun();
        const plain = await t.query(runs.get, { runId: run!._id });
        const merged = await t.query(runs.get, { runId: run!._id, withCarried: true });
        const findingsOf = (json: string | null) => (JSON.parse(json ?? "{}") as { counts: { total: number }; findings: { anchor: string; carried?: { lastSeenAt: number; lastSeenRunId: string }; observation: string }[] }).findings;

        expect(findingsOf(plain.report)).toStrictEqual([]);

        const [carried] = findingsOf(merged.report);

        expect(carried).toMatchObject({ anchor: keyOf(F1), carried: { lastSeenAt: first?.finishedAt, lastSeenRunId: String(first?._id) } });
        expect(carried?.observation).toContain(P1);
        expect((JSON.parse(merged.report ?? "{}") as { counts: { total: number } }).counts.total).toBe(1);
    });

    it("are in the JSON export", async () => {
        const { run, t } = await carriedRun();
        const exported = await t.query(runs.exportReport, { runId: run!._id });
        const { findings } = JSON.parse(exported.json) as { findings: { anchor: string; carried?: unknown }[] };

        expect(findings.map((finding) => [finding.anchor, finding.carried !== undefined])).toStrictEqual([[keyOf(F1), true]]);
    });

    it("keep what the run knows of them when the check that saw them is no longer kept", async () => {
        const { first, run, t } = await carriedRun();

        await t.run(async (ctx) => {
            const stored = await ctx.db.query("run_reports").withIndex("byRun", (q) => q.eq("runId", first!._id)).first();

            await ctx.db.delete("run_reports", stored!._id);
        });

        const merged = await t.query(runs.get, { runId: run!._id, withCarried: true });
        const [carried] = (JSON.parse(merged.report ?? "{}") as { findings: { anchor: string; carried?: unknown; needsLegalReview: boolean; page: string }[] }).findings;

        expect(carried).toMatchObject({ anchor: keyOf(F1), carried: expect.any(Object), needsLegalReview: true, page: P1 });
    });
});

/** Everything a person or a mail would show of the run: its findings, as `carried` ones are marked. */
const reportFindings = async (t: Harness, runId: Awaited<ReturnType<typeof latest>> extends infer R ? (R extends { _id: infer I } ? I : never) : never) => {
    const merged = await t.query(runs.get, { runId, withCarried: true });

    return (JSON.parse(merged.report ?? "{}") as { findings: { anchor: string; carried?: unknown; id: string }[] }).findings;
};

describe("a page that redirects", () => {
    const P1_NEW = url("/p1-new");

    it("keeps its finding while the page is not read: the finding is about where the page ended up, the list holds where it was listed", async () => {
        world.finalOf = { [P1]: P1_NEW };

        const { siteId, t } = await siteOn("pro", [START, P1, P3], { [P1]: [F1] }, [START, P1]);

        await t.mutation(findings.setStatus, { anchor: keyOf(F1), siteId, status: "open" });
        await nextRun(t, { read: [START] });
        await nextRun(t, { read: [START] });

        const run = await latest(t, siteId);

        expect(keyOf(F1)).toBe(`seo-meta-description-long|${P1_NEW}`);
        expect(run?.findings.map((finding) => finding.key)).toStrictEqual([keyOf(F1)]);
        expect(run?.diff).toMatchObject({ fixed: [], new: [] });
        expect(await stateOf(t, siteId, keyOf(F1))).toMatchObject({ status: "open" });
        expect((await stateOf(t, siteId, keyOf(F1)))?.verifiedAt ?? undefined).toBeUndefined();
    });

    it("keeps its finding when the sitemap lists the page over http and the site redirects to https", async () => {
        const HTTP_P1 = `http://${HOST}/p1`;

        world.finalOf = { [HTTP_P1]: P1 };

        const spec: Spec = { ruleId: "seo-meta-description-long", url: HTTP_P1 };
        const { siteId, t } = await siteOn("pro", [START, HTTP_P1, P3], { [HTTP_P1]: [spec] }, [START, HTTP_P1]);

        await nextRun(t, { read: [START] });
        await nextRun(t, { read: [START] });

        const run = await latest(t, siteId);

        expect(run?.findings.map((finding) => finding.key)).toStrictEqual([keyOf(spec)]);
        expect(run?.diff?.fixed).toStrictEqual([]);
    });

    it("still closes it when the page left the list", async () => {
        world.finalOf = { [P1]: P1_NEW };

        const { siteId, t } = await siteOn("pro", [START, P1, P2], { [P1]: [F1] }, [START, P1]);

        world.listed = [START, P2];
        await nextRun(t, { read: [START] });
        await nextRun(t, { read: [START] });

        expect((await latest(t, siteId))?.diff?.fixed).toStrictEqual([keyOf(F1)]);
    });
});

describe("a change of rules", () => {
    const high: Spec = { ...F1, severity: "high" };

    it("keeps the findings of pages not read, marked, and does not alert them when their page is read again", async () => {
        world.rulesVersion = 6;

        const { siteId, t } = await siteOn("pro", [START, P1, P3], { [P1]: [high] }, [START, P1]);

        await t.mutation(findings.setStatus, { anchor: keyOf(high), siteId, status: "open" });
        world.rulesVersion = 7;
        await nextRun(t, { read: [START, P3] });

        let run = await latest(t, siteId);

        expect(run?.diff).toMatchObject({ rulesChanged: true });
        expect(run?.findings.map((finding) => finding.key)).toStrictEqual([keyOf(high)]);
        expect(run?.findings[0]).toMatchObject({ rulesChanged: true });
        // A page not read proves nothing, rules change or not.
        expect(await stateOf(t, siteId, keyOf(high))).toMatchObject({ status: "open" });

        await nextRun(t, { read: [START, P1] });
        run = await latest(t, siteId);

        const data = await t.run((ctx) => ctx.runQuery(alerts.deliverData, { organizationId: ORG, runId: run!._id }));

        expect(run?.diff).toMatchObject({ fixed: [], new: [] });
        expect(data?.findings).toStrictEqual([]);
        expect(await stateOf(t, siteId, keyOf(high))).toMatchObject({ status: "open" });
        expect((await stateOf(t, siteId, keyOf(high)))?.verifiedAt ?? undefined).toBeUndefined();
    });

    it("never marks a finding fixed or verified on a page that was not read, however often the rules change", async () => {
        world.rulesVersion = 6;

        const { siteId, t } = await siteOn("pro", [START, P1, P3], { [P1]: [F1] }, [START, P1]);

        await t.mutation(findings.setStatus, { anchor: keyOf(F1), siteId, status: "open" });

        for (const version of [7, 8, 8]) {
            world.rulesVersion = version;
            // eslint-disable-next-line no-await-in-loop -- one check after the other
            await nextRun(t, { read: [START, P3] });
        }

        expect((await latest(t, siteId))?.findings.map((finding) => finding.key)).toStrictEqual([keyOf(F1)]);
        expect(await stateOf(t, siteId, keyOf(F1))).toMatchObject({ status: "open" });
        expect((await stateOf(t, siteId, keyOf(F1)))?.verifiedAt ?? undefined).toBeUndefined();
    });
});

describe("an engine answer that cannot be taken whole", () => {
    it("drops one address that is too long, not the whole list: what was not read is not closed", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1, P3], { [P1]: [F1] }, [START, P1]);

        world.extraRead = [url(`/${"x".repeat(3000)}`)];
        await nextRun(t, { read: [START] });

        const run = await latest(t, siteId);

        expect(run?.findings.map((finding) => finding.key)).toStrictEqual([keyOf(F1)]);
        expect(run?.diff).toMatchObject({ carried: 1, fixed: [] });
    });

    it("settles nothing when the engine sent no page list", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1, P3], { [P1]: [F1] }, [START, P1]);

        world.noInventory = true;
        await nextRun(t, { read: [START] });

        const run = await latest(t, siteId);

        expect(run?.findings.map((finding) => finding.key)).toStrictEqual([keyOf(F1)]);
        expect(run?.diff).toMatchObject({ carried: 1, fixed: [] });
    });

    it("keeps a finding about a page whose address is too long to store as one about that page", async () => {
        const LONG = url(`/${"y".repeat(3000)}`);
        const long: Spec = { anchor: "seo-meta-description-long|long", ruleId: "seo-meta-description-long", url: LONG };
        const { siteId, t } = await siteOn("pro", [START, P3], { [LONG]: [long] }, [START, LONG]);

        await nextRun(t, { read: [START] });
        expect((await latest(t, siteId))?.findings.map((finding) => finding.key)).toStrictEqual([keyOf(long)]);
        expect((await latest(t, siteId))?.diff?.fixed).toStrictEqual([]);

        // Read again without the finding: now it is fixed.
        await nextRun(t, { read: [START, LONG], truth: {} });
        expect((await latest(t, siteId))?.diff?.fixed).toStrictEqual([keyOf(long)]);
    });
});

describe("pages that never answer", () => {
    it("do not hold the rotation: the rest of the site is reached", async () => {
        const dead = Array.from({ length: 30 }, (_value, index) => url(`/dead/${String(index)}`));
        const live = Array.from({ length: 90 }, (_value, index) => url(`/live/${String(index)}`));

        world.dead = new Set(dead);
        // The engine reads half of a check from the rotation: with thirty dead pages at its head, nothing else would ever be reached.
        world.rotationSlots = 30;

        const { siteId, t } = await siteOn("pro", [START, ...dead, ...live]);

        for (let round = 0; round < 4; round += 1) {
            // eslint-disable-next-line no-await-in-loop -- one check after the other
            await nextRun(t);
        }

        expect((await t.query(inventory.summary, { siteId })).neverChecked).toBe(dead.length);
    });
});

describe("a page list that does not hold a page any more", () => {
    it.each([
        ["cut", { source: "sitemap" as const, truncated: true }],
        ["made from links", { source: "links" as const, truncated: false }],
    ])("closes nothing when the list is %s, even for a page whose row is gone", async (_name, discovery) => {
        const { siteId, t } = await siteOn("pro", [START, P1, P2], { [P1]: [F1] }, [START, P1, P2]);

        await t.run(async (ctx) => {
            const row = await ctx.db
                .query("site_inventory")
                .withIndex("bySiteUrl", (q) => q.eq("siteId", siteId).eq("url", P1))
                .first();

            await ctx.db.delete("site_inventory", row!._id);
        });
        world.listed = [START, P2];
        world.source = discovery.source;
        world.truncated = discovery.truncated;
        await nextRun(t, { read: [START] });

        const run = await latest(t, siteId);

        expect(run?.findings.map((finding) => finding.key)).toStrictEqual([keyOf(F1)]);
        expect(run?.diff?.fixed).toStrictEqual([]);
    });
});

describe("ids in the report", () => {
    const clash: Spec = { ruleId: "seo-title-duplicate", url: P3 };

    it("stay unique when findings are carried: a carried one is prefixed", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1, P3], { [P1]: [F1] }, [START, P1]);

        await nextRun(t, { read: [START, P3], truth: { [P1]: [F1], [P3]: [clash] } });

        const ids = (await reportFindings(t, (await latest(t, siteId))!._id)).map((finding) => finding.id);

        expect(new Set(ids).size).toBe(ids.length);
        expect(ids.filter((id) => id.startsWith("C-"))).toStrictEqual(["C-F1"]);
    });

    it("are not empty for a carried finding whose check is no longer kept", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1, P3], { [P1]: [F1, { ...F1, url: P2 }] }, [START, P1]);
        const first = await latest(t, siteId);

        await nextRun(t, { read: [START, P3] });
        await t.run(async (ctx) => {
            const stored = await ctx.db.query("run_reports").withIndex("byRun", (q) => q.eq("runId", first!._id)).first();

            await ctx.db.delete("run_reports", stored!._id);
        });

        const ids = (await reportFindings(t, (await latest(t, siteId))!._id)).map((finding) => finding.id);

        expect(ids.length).toBeGreaterThan(0);
        expect(ids.every((id) => id !== "")).toBe(true);
        expect(new Set(ids).size).toBe(ids.length);
    });
});

describe("a page read for the first time", () => {
    it("is told apart from a regression: the run and the alert name the findings that come from a first read", async () => {
        const high1: Spec = { ...F1, severity: "high" };
        const high3: Spec = { ruleId: "seo-meta-description-long", severity: "high", url: P3 };
        const { siteId, t } = await siteOn("pro", [START, P1, P3], { [P1]: [high1] }, [START, P1]);

        await nextRun(t, { read: [START, P1, P3], truth: { [P1]: [high1], [P3]: [high3] } });

        const run = await latest(t, siteId);
        const data = await t.run((ctx) => ctx.runQuery(alerts.deliverData, { organizationId: ORG, runId: run!._id }));

        expect(run?.diff?.new).toStrictEqual([keyOf(high3)]);
        expect(run?.diff?.firstRead).toStrictEqual([keyOf(high3)]);
        expect(data?.firstRead).toStrictEqual([keyOf(high3)]);
    });

    it("is not a first read when the page was read before and the finding is new", async () => {
        const high1: Spec = { ...F1, severity: "high" };
        const { siteId, t } = await siteOn("pro", [START, P1], {}, [START, P1]);

        await nextRun(t, { read: [START, P1], truth: { [P1]: [high1] } });

        const run = await latest(t, siteId);

        expect(run?.diff?.new).toStrictEqual([keyOf(high1)]);
        expect(run?.diff?.firstRead ?? []).toStrictEqual([]);
    });
});

describe("what a check costs on a large site", () => {
    const BIG = [START, ...Array.from({ length: 9899 }, (_value, index) => url(`/s/${String(index)}`))];

    /*
     * Measured on this fixture (about 10,000 pages, a Pro check reading 60), per check, before the page list was written only where it
     * changed: 30,359 read statements and 10,118 write statements. The bounds below are well above what it takes now and far below that.
     */
    it("reads and writes a few hundred rows a check, not the whole page list, and shows its counts from the site", async () => {
        const { siteId, t } = await siteOn("pro", BIG);
        const same = await countSql(async () => {
            await nextRun(t);
        });
        const summary = await countSql(async () => {
            await t.query(inventory.summary, { siteId });
        });

        expect(same.reads).toBeLessThan(400);
        expect(same.writes).toBeLessThan(120);
        expect(summary.reads).toBeLessThanOrEqual(2);
        expect(await t.query(inventory.summary, { siteId })).toMatchObject({ known: 9900, source: "sitemap" });

        // Ten pages came and ten went (a page waits for a second discovery to be dropped): only those are written, besides the reading of the list.
        const changed = await countSql(async () => {
            world.listed = [...BIG.slice(0, 9890), ...Array.from({ length: 10 }, (_value, index) => url(`/new/${String(index)}`))];
            await nextRun(t);
        });

        expect(changed.writes).toBeLessThan(160);
        expect((await t.query(inventory.summary, { siteId })).known).toBe(9910);
    }, 600_000);
});

describe("findings of the browser probes", () => {
    const REFLOW = "a11y-reflow-horizontal-scroll";
    const FOCUS = "a11y-focus-trap";
    const wide: Spec = { ruleId: REFLOW, url: P1 };
    const stuck: Spec = { ruleId: FOCUS, severity: "high", url: P1 };
    /** A legal page from the footer: the sitemap does not list it, the page loader reads it. */
    const FOOTER = url("/impressum");
    const footerWide: Spec = { ruleId: REFLOW, url: FOOTER };

    it("carries a finding while its probe timed out on the page, though the page was read and judged for every other rule", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1], { [P1]: [wide, stuck] }, [START, P1]);

        world.ruleJudged = { [FOCUS]: [P1], [REFLOW]: [] };
        await nextRun(t, { read: [START, P1], truth: { [P1]: [] } });

        const run = await latest(t, siteId);

        // The focus probe judged the page and it is clean now; the reflow probe timed out, so its finding stays.
        expect(run?.diff).toMatchObject({ carried: 1, fixed: [keyOf(stuck)], new: [] });
        expect(run?.findings.map((finding) => finding.key)).toStrictEqual([keyOf(wide)]);
    });

    it("fixes a finding when its probe judged the page and the finding is gone", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1], { [P1]: [wide] }, [START, P1]);

        world.ruleJudged = { [REFLOW]: [P1] };
        await nextRun(t, { read: [START, P1], truth: { [P1]: [] } });

        expect((await latest(t, siteId))?.diff).toMatchObject({ fixed: [keyOf(wide)] });
    });

    it("judges no page for a probe rule when the engine sent no lists, as for a check without a browser", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1], { [P1]: [wide] }, [START, P1]);

        await nextRun(t, { read: [START, P1], truth: { [P1]: [] } });

        const run = await latest(t, siteId);

        expect(run?.diff).toMatchObject({ carried: 1, fixed: [] });
        expect(run?.findings.map((finding) => finding.key)).toStrictEqual([keyOf(wide)]);
    });

    it("never closes the finding of a page the sitemap does not list, however often the probe does not finish", async () => {
        const { siteId, t } = await siteOn("pro", [START, P1], { [FOOTER]: [footerWide] }, [START, FOOTER]);

        world.ruleJudged = { [REFLOW]: [] };
        await nextRun(t, { read: [START, FOOTER], truth: { [FOOTER]: [] } });
        await nextRun(t, { read: [START, FOOTER], truth: { [FOOTER]: [] } });

        const run = await latest(t, siteId);

        expect(run?.diff?.fixed).toStrictEqual([]);
        expect(run?.findings.map((finding) => finding.key)).toStrictEqual([keyOf(footerWide)]);
    });

    it("leaves another rule's finding on the same page settled as before", async () => {
        const seo: Spec = { ruleId: "seo-meta-description-long", url: P1 };
        const { siteId, t } = await siteOn("pro", [START, P1], { [P1]: [wide, seo] }, [START, P1]);

        world.ruleJudged = { [REFLOW]: [] };
        await nextRun(t, { read: [START, P1], truth: { [P1]: [] } });

        expect((await latest(t, siteId))?.diff).toMatchObject({ carried: 1, fixed: [keyOf(seo)] });
    });
});

