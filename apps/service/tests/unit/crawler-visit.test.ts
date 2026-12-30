import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VISITED_CRAWLERS } from "../../../../src/lib/site-check/data/ai-crawlers";
import * as activity from "../../lunora/activity";
import * as alerts from "../../lunora/alerts";
import * as checkHeader from "../../lunora/check-header";
import * as inventory from "../../lunora/inventory";
import { isVisitDue, outcomesOf, VISIT_INTERVAL_MS, VISIT_TERMS_VERSION, VISITED_TOKENS } from "../../lunora/lib/crawler-visit";
import { TERMS_CHANGES } from "../../src/lib/terms-changes";
import { callHttpEngine } from "../../lunora/lib/engine";
import type { Fetch } from "../../lunora/lib/engine";
import { aiRulesNotRun } from "../../lunora/lib/rule-families";
import * as privacy from "../../lunora/privacy";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { report } from "../support/report";

/**
 * Where the visit under AI crawlers' names is decided and remembered (`lib/crawler-visit.ts`), through the real run of a site's check with a fake engine: a verified site's check asks for it when the site's
 * last visit is missing or 30 days old, a check in between hands the engine the stored result, a run that fails or runs beside another never causes a second visit, and an engine from before the field,
 * or a new engine with an old service, both work. Nothing here sends a request to a site: the engine is a fake.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const HOST = "kunde.example.de";
const START = `https://${HOST}/`;
const DAY = 24 * 3_600_000;
const T0 = new Date("2026-12-21T10:00:00Z").getTime();

interface Sent {
    body: Record<string, unknown>;
    path: string;
}

const sent: Sent[] = [];
const engine: { crawlerVisit?: unknown; status: number } = { status: 200 };
let sentUnreachable = false;
const tokens = new Map<string, string>();

const network = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));

    if (url.hostname === "engine.test") {
        const body = typeof init?.body === "string" ? init.body : "";

        sent.push({ body: JSON.parse(body === "" ? "{}" : body) as Record<string, unknown>, path: url.pathname });

        if (engine.status !== 200) {
            return new Response("down", { status: engine.status });
        }

        if (sentUnreachable) {
            return Response.json({ ms: 1, report: report({ findings: [] }), startLoaded: false });
        }

        return Response.json({
            ...(engine.crawlerVisit === undefined ? {} : { crawlerVisit: engine.crawlerVisit }),
            inventory: { attempted: [START], judged: [START], read: [START], ruleJudged: {}, source: "sitemap", truncated: false, urls: [{ section: "/", url: START }] },
            ms: 5,
            report: report({ findings: [] }),
        });
    }

    if (url.hostname === "cloudflare-dns.com") {
        return Response.json({ Status: 0 });
    }

    const token = tokens.get(url.hostname);

    return url.pathname === "/" && token ? new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head></html>`, { headers: { "content-type": "text/html" } }) : new Response("nope", { status: 404 });
}) as typeof fetch;

const harness = () =>
    lunoraTest(schema, {
        env: { APP_BASE_URL: "https://app.example", DATA_ENCRYPTION_KEY: "d".repeat(40), ENGINE_SECRET: "e".repeat(40), ENGINE_URL: "https://engine.test" },
        fetch: network,
        functions: {
            "activity:recordSystem": activity.recordSystem,
            "alerts:deliverData": alerts.deliverData,
            "check_header:current": checkHeader.current,
            "check_header:ensure": checkHeader.ensure,
            "inventory:record": inventory.record,
            "privacy:eraseOrganization": privacy.eraseOrganization,
            "runs:claimCrawlerVisit": runs.claimCrawlerVisit,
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
        } as never,
        queues: ["alertQueue"],
        shardKey: ORG,
    }).withIdentity(owner);

type Harness = ReturnType<typeof harness>;
let current: Harness | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(T0));
    sent.length = 0;
    tokens.clear();
    engine.crawlerVisit = undefined;
    engine.status = 200;

    for (const method of ["debug", "error", "info", "log", "warn"] as const) {
        vi.spyOn(console, method).mockImplementation(() => undefined);
    }
});

afterEach(() => {
    current?.close();
    current = undefined;
    vi.restoreAllMocks();
    vi.useRealTimers();
});

const settle = async (t: Harness): Promise<void> => {
    for (let round = 0; round < 4; round += 1) {
        await t.scheduler.advance(1000);
    }
};

const withSite = async ({ terms = VISIT_TERMS_VERSION, verify = true }: { terms?: string | null; verify?: boolean } = {}) => {
    const t = (current = harness());

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

    if (terms !== null) {
        await t.run((ctx) => ctx.db.insert("terms_acceptances", { acceptedAt: T0, companyName: "Kunde GmbH", organizationId: ORG, termsVersion: terms, userId: owner.userId }));
    }

    const siteId = await t.mutation(sites.create, { address: HOST, cadence: "weekly", language: "de" });

    if (verify) {
        tokens.set(HOST, (await t.query(sites.get, { siteId })).site.verification.token);
        await t.action(verification.check, { siteId });
    }

    await settle(t);
    sent.length = 0;

    return { siteId, t };
};

const OUTCOMES = [{ crawler: "OAI-SearchBot", outcome: "turned-away" }, { crawler: "PerplexityBot", outcome: "let-in" }];

const check = async (t: Harness, siteId: never): Promise<void> => {
    await t.mutation(runs.start, { siteId });
    await settle(t);
};

const stored = async (t: Harness, siteId: never) => t.run(async (ctx) => (await ctx.db.get("sites", siteId))?.crawlerVisit);
const lastBody = (): Record<string, unknown> | undefined => sent.filter((entry) => entry.path === "/check").at(-1)?.body;
const crawlerFieldOf = (body: Record<string, unknown> | undefined): { due?: { at: number }; last?: { at: number } } | undefined => body?.["crawlerVisit"] as never;

describe("the 30 days", () => {
    it("are over at 30 days exactly and not a millisecond before; a site never asked for is due", () => {
        expect(isVisitDue(undefined, T0)).toBe(true);
        expect(isVisitDue({ claimedAt: T0 }, T0 + VISIT_INTERVAL_MS - 1)).toBe(false);
        expect(isVisitDue({ claimedAt: T0 }, T0 + VISIT_INTERVAL_MS)).toBe(true);
        expect(isVisitDue({ claimedAt: T0 }, T0 + VISIT_INTERVAL_MS + 1)).toBe(true);
        expect(isVisitDue({ claimedAt: 0 }, T0)).toBe(true);
        // A clock set back: a claim in the future counts as recent.
        expect(isVisitDue({ claimedAt: T0 + DAY }, T0)).toBe(false);
    });

    it("know the same crawlers as the engine", () => {
        expect([...VISITED_TOKENS].sort()).toEqual(VISITED_CRAWLERS.map((crawler) => crawler.token).sort());
    });
});

describe("the agreement to the terms that describe the visit", () => {
    it.each([["2026-12-22"], [null]])("is needed: with %s no visit is asked for and no claim is written", async (terms) => {
        const { siteId, t } = await withSite({ terms });

        await check(t, siteId as never);

        expect(lastBody()).toBeDefined();
        expect(crawlerFieldOf(lastBody())).toBeUndefined();
        expect(await stored(t, siteId as never)).toBeUndefined();
    });

    it("counts from the check after the owner agreed", async () => {
        const { siteId, t } = await withSite({ terms: "2026-12-22" });

        await t.run((ctx) => ctx.db.insert("terms_answers", { answer: "accepted", answeredAt: T0, organizationId: ORG, termsVersion: VISIT_TERMS_VERSION, userId: owner.userId }));
        await check(t, siteId as never);

        expect(crawlerFieldOf(lastBody())?.due?.at).toBeGreaterThanOrEqual(T0);
    });

    it("is to a version the customer is told about", () => {
        expect(TERMS_CHANGES.map((change) => change.version)).toContain(VISIT_TERMS_VERSION);
    });
});

describe("the outcomes the engine sends", () => {
    it("are read defensively: only the known crawlers and the four outcomes, each once, and a missing or wrong field means nothing", () => {
        expect(outcomesOf(OUTCOMES)).toEqual(OUTCOMES);
        expect(outcomesOf([{ crawler: "OAI-SearchBot", outcome: "let-in" }, { crawler: "OAI-SearchBot", outcome: "turned-away" }])).toEqual([{ crawler: "OAI-SearchBot", outcome: "turned-away" }]);
        expect(outcomesOf([{ crawler: "GPTBot", outcome: "let-in" }, { crawler: "PerplexityBot", outcome: "blocked" }, null, "x", 3])).toBeUndefined();
        expect(outcomesOf([])).toBeUndefined();
        expect(outcomesOf(undefined)).toBeUndefined();
        expect(outcomesOf("let-in")).toBeUndefined();
        expect(outcomesOf({ crawler: "OAI-SearchBot", outcome: "let-in" })).toBeUndefined();
        expect(outcomesOf(Array.from({ length: 50 }, () => ({ crawler: "OAI-SearchBot", outcome: "let-in" })))).toBeUndefined();
    });
});

describe("the request to the engine", () => {
    const input = { budget: 5, locale: "de" as const, origin: "https://kunde.example.de", pinned: [], rotation: [] };
    const recorder = (answer: unknown = { refused: "checkUrl" }): { bodies: Record<string, unknown>[]; fetch: Fetch } => {
        const bodies: Record<string, unknown>[] = [];

        return {
            bodies,
            fetch: async (_url, init) => {
                bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);

                return Response.json(answer);
            },
        };
    };
    const visit = { due: { at: T0 }, last: { at: T0 - 40 * DAY, outcomes: OUTCOMES as never } };

    it("carries the visit for a check that has one and nothing otherwise, so an old engine takes the request it always took", async () => {
        const check = recorder();

        await callHttpEngine(check.fetch, "https://engine.test", { ...input, crawlerVisit: visit }).catch(() => undefined);
        await callHttpEngine(check.fetch, "https://engine.test", { ...input, crawlerVisit: { last: visit.last } }).catch(() => undefined);
        await callHttpEngine(check.fetch, "https://engine.test", { ...input, crawlerVisit: {} }).catch(() => undefined);
        await callHttpEngine(check.fetch, "https://engine.test", input).catch(() => undefined);

        expect(check.bodies[0]?.["crawlerVisit"]).toEqual({ due: { at: T0 }, last: visit.last });
        expect(check.bodies[1]?.["crawlerVisit"]).toEqual({ last: visit.last });
        expect(check.bodies[2]).not.toHaveProperty("crawlerVisit");
        expect(check.bodies[3]).not.toHaveProperty("crawlerVisit");
    });

    it("never carries it for a check that follows robots.txt", async () => {
        const check = recorder();

        await callHttpEngine(check.fetch, "https://engine.test", { ...input, crawlerVisit: visit, respectRobots: true }).catch(() => undefined);

        expect(check.bodies[0]).not.toHaveProperty("crawlerVisit");
    });

    it("returns the outcomes of the answer, read defensively, and nothing for an engine that does not know the field or sends rubbish", async () => {
        const answer = (crawlerVisit?: unknown) => ({ ...(crawlerVisit === undefined ? {} : { crawlerVisit }), ms: 1, report: report({ findings: [] }), startLoaded: true });

        expect((await callHttpEngine(recorder(answer({ at: 1, outcomes: OUTCOMES })).fetch, "https://engine.test", input)).crawlerVisit).toEqual(OUTCOMES);
        expect((await callHttpEngine(recorder(answer()).fetch, "https://engine.test", input)).crawlerVisit).toBeUndefined();

        for (const rubbish of ["let-in", 5, { outcomes: "x" }, { outcomes: [{ crawler: "Other", outcome: "let-in" }] }, { outcomes: [{ crawler: "OAI-SearchBot", outcome: "<script>" }] }]) {
            expect((await callHttpEngine(recorder(answer(rubbish)).fetch, "https://engine.test", input)).crawlerVisit, JSON.stringify(rubbish)).toBeUndefined();
        }
    });
});

/** Moves the site's claim back by some days: the database's clock is its scheduler's and does not follow the fake `Date`, so the age of a visit is set on the row. */
const age = async (t: Harness, siteId: never, days: number): Promise<void> => {
    await t.run(async (ctx) => {
        const kept = (await ctx.db.get("sites", siteId))?.crawlerVisit;

        if (kept !== undefined) {
            await ctx.db.patch("sites", siteId, { crawlerVisit: { ...kept, claimedAt: kept.claimedAt - days * DAY } });
        }
    });
};

/** The time the first check of a test claimed: the test database's clock follows the fake one, a few seconds on from it for the settling. */
const claimOf = (): number => crawlerFieldOf(lastBody())?.due?.at ?? Number.NaN;

describe("the checks of a site", () => {
    it("never ask for the visit for a site that is not verified", async () => {
        const { siteId, t } = await withSite({ verify: false });

        await t.mutation(runs.start, { siteId }).catch(() => undefined);
        await settle(t);

        expect(sent).toHaveLength(0);
        expect(await stored(t, siteId as never)).toBeUndefined();
        expect(await t.run((ctx) => ctx.runMutation(runs.claimCrawlerVisit, { organizationId: ORG, siteId } as never))).toEqual({});
        expect(await stored(t, siteId as never)).toBeUndefined();
    });

    it("ask for the visit at the first check of a verified site, store the outcomes with the service's time and not the engine's, and show the result at the next check without asking again", async () => {
        const { siteId, t } = await withSite();

        engine.crawlerVisit = { at: 1, outcomes: OUTCOMES };
        await check(t, siteId as never);

        const claim = claimOf();

        expect(claim).toBeGreaterThanOrEqual(T0);
        expect(crawlerFieldOf(lastBody())).not.toHaveProperty("last");
        expect(await stored(t, siteId as never)).toEqual({ claimedAt: claim, last: { at: claim, outcomes: OUTCOMES } });

        await age(t, siteId as never, 7);
        engine.crawlerVisit = undefined;
        await check(t, siteId as never);

        const second = crawlerFieldOf(lastBody());

        expect(second).not.toHaveProperty("due");
        expect(second?.last).toEqual({ at: claim, outcomes: OUTCOMES });
        // Nothing was written by the check in between: the claim is the one aged by the test, the result is untouched.
        expect(await stored(t, siteId as never)).toEqual({ claimedAt: claim - 7 * DAY, last: { at: claim, outcomes: OUTCOMES } });
    });

    it("ask again after 30 days and not before", async () => {
        const { siteId, t } = await withSite();

        engine.crawlerVisit = { outcomes: OUTCOMES };
        await check(t, siteId as never);

        const claim = claimOf();

        await age(t, siteId as never, 29);
        await check(t, siteId as never);
        expect(crawlerFieldOf(lastBody())).not.toHaveProperty("due");

        await age(t, siteId as never, 2);
        engine.crawlerVisit = { outcomes: [{ crawler: "OAI-SearchBot", outcome: "let-in" }, { crawler: "PerplexityBot", outcome: "let-in" }] };
        await check(t, siteId as never);

        const again = claimOf();

        expect(again).toBeGreaterThan(claim);
        expect(await stored(t, siteId as never)).toEqual({ claimedAt: again, last: { at: again, outcomes: [{ crawler: "OAI-SearchBot", outcome: "let-in" }, { crawler: "PerplexityBot", outcome: "let-in" }] } });
    });

    it("give the claim back when the engine says nothing of a visit (an engine from before it, no time, an unreadable robots.txt), so the next check asks again, and keep the result of the visit before", async () => {
        const { siteId, t } = await withSite();

        // Never visited: an old engine answers without the field.
        await check(t, siteId as never);
        expect(claimOf()).toBeGreaterThanOrEqual(T0);
        expect(await stored(t, siteId as never)).toEqual({ claimedAt: 0 });

        engine.crawlerVisit = { outcomes: OUTCOMES };
        await check(t, siteId as never);

        const claim = claimOf();

        expect(await stored(t, siteId as never)).toEqual({ claimedAt: claim, last: { at: claim, outcomes: OUTCOMES } });

        // Visited before, due again, engine says nothing: the old result stays, and so does its time as the claim.
        await age(t, siteId as never, 31);
        engine.crawlerVisit = undefined;
        await check(t, siteId as never);
        expect(crawlerFieldOf(lastBody())?.due?.at).toBeGreaterThan(claim);
        expect(crawlerFieldOf(lastBody())?.last).toEqual({ at: claim, outcomes: OUTCOMES });
        expect(await stored(t, siteId as never)).toEqual({ claimedAt: claim, last: { at: claim, outcomes: OUTCOMES } });

        // Given back, so the very next check is due again.
        await age(t, siteId as never, 31);
        await check(t, siteId as never);
        expect(crawlerFieldOf(lastBody())?.due?.at).toBeGreaterThan(claim);
    });

    it("keep the claim when the check fails, so a run that fails after the visit does not cause another one the next hour, and the old result stays", async () => {
        const { siteId, t } = await withSite();

        engine.status = 500;
        await check(t, siteId as never);

        const claim = claimOf();

        expect(claim).toBeGreaterThanOrEqual(T0);
        expect(await stored(t, siteId as never)).toEqual({ claimedAt: claim });

        engine.status = 200;
        engine.crawlerVisit = { outcomes: OUTCOMES };
        await check(t, siteId as never);
        expect(crawlerFieldOf(lastBody())).toBeUndefined();
        expect(await stored(t, siteId as never)).toEqual({ claimedAt: claim });
    });

    it("give the claim back when the check fails with a code that proves no visit was made, and keep it for the others", async () => {
        const { siteId, t } = await withSite();

        // The engine answers that the site did not load: no visit can have happened.
        engine.status = 200;
        engine.crawlerVisit = undefined;
        sentUnreachable = true;
        await check(t, siteId as never);
        sentUnreachable = false;
        expect(await stored(t, siteId as never)).toEqual({ claimedAt: 0 });
    });

    it("let only one of two checks that start together ask for the visit", async () => {
        const { siteId, t } = await withSite();
        const [first, second] = await Promise.all([1, 2].map(async () => t.run((ctx) => ctx.runMutation(runs.claimCrawlerVisit, { organizationId: ORG, siteId } as never))));
        const claims = [first, second].map((answer) => (answer as { claim?: number }).claim);

        expect(claims.filter((claim) => claim !== undefined)).toHaveLength(1);
    });
});

describe("a report with no row of the group", () => {
    it("still holds every rule of the group, the visit's among them, as not judged", () => {
        const none = aiRulesNotRun({ findings: [], notTested: [] });

        expect(none.has("ai-crawler-visit")).toBe(true);
    });
});
