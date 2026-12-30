import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import schema from "../../lunora/schema";
import * as runs from "../../lunora/runs";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { countStub, counted } from "../support/internal-shim";
import { report } from "../support/report";

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const member = { ...owner, orgRole: "member", userId: "u2" };
const viewer = { ...owner, orgRole: "viewer", userId: "u3" };

/** A network with one site that proves ownership and one engine that answers with whatever `engine.next` holds. */
const engine = { extra: {} as Record<string, unknown>, next: report() as unknown, status: 200, timeout: false };
const network = (tokens: Map<string, string>): typeof fetch =>
    (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));

        if (url.hostname === "engine.test") {
            if (engine.timeout) {
                throw new DOMException("The operation timed out.", "TimeoutError");
            }

            return engine.status === 200 ? Response.json({ ms: 5, report: engine.next, ...engine.extra }) : new Response("down", { status: engine.status });
        }

        if (url.hostname === "cloudflare-dns.com") {
            return Response.json({ Status: 0 });
        }

        const token = tokens.get(url.hostname);

        void init;

        return url.pathname === "/" && token
            ? new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head></html>`, { headers: { "content-type": "text/html" } })
            : new Response("nope", { status: 404 });
    }) as typeof fetch;

const tokens = new Map<string, string>();

const harness = () =>
    lunoraTest(schema, {
        env: { ENGINE_URL: "http://engine.test" },
        fetch: network(tokens),
        functions: {
            "metrics:increment": countStub,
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
    engine.extra = {};
    engine.next = report();
    engine.status = 200;
    engine.timeout = false;
    tokens.clear();
    counted.length = 0;
});

afterEach(() => {
    current?.close();
    vi.useRealTimers();
});

/** Adds a site on the given plan and proves ownership; the schedule's first run is then pending. */
const verifiedSite = async (t: Harness, plan = "pro", host = "kunde.example.de") => {
    const cadence = plan === "free" ? "monthly" : "weekly";
    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan }));

    const siteId = await t.mutation(sites.create, { address: host, cadence, language: "de" });

    tokens.set(host, (await t.query(sites.get, { siteId })).site.verification.token);
    await t.action(verification.check, { siteId });

    return siteId;
};

/** Runs the scheduler until nothing due is left (a run is created by one job and executed by the next). */
const settle = async (t: Harness): Promise<void> => {
    for (let round = 0; round < 3; round += 1) {
        await t.scheduler.advance(1000);
    }
};

describe("scheduled runs", () => {
    it("a verified site is checked right away, partial because nothing could use a browser, and scheduled again by cadence", async () => {
        engine.next = report({ findings: [{ observation: "Header fehlen auf `https://kunde.example.de/`", ruleId: "technical-security-headers-missing", severity: "medium" }], notTested: 3 });

        const t = (current = harness());
        const siteId = await verifiedSite(t);

        await settle(t);

        const [run] = await t.query(runs.list, { siteId });

        expect(run).toMatchObject({ counts: { high: 0, low: 0, medium: 1 }, notTested: 3, state: "partial", trigger: "schedule" });
        expect(run?.partialReasons).toEqual(["Für diese Prüfung stand kein Browser zur Verfügung."]);
        expect(run?.diff).toMatchObject({ new: ["technical-security-headers-missing|https://kunde.example.de/"], rulesChanged: false });

        const { site } = await t.query(sites.get, { siteId });

        expect(site.lastRun).toMatchObject({ newCount: 1, partial: true, state: "partial" });
        expect(typeof site.scheduledJobId).toBe("string");
        // one pending job: the next run, a week out
        expect(t.scheduler.list().filter((job) => job.functionPath === "runs:scheduled")).toHaveLength(1);
    });

    it("rules that do not apply are no gap: a run with only those is complete", async () => {
        engine.next = report({ notApplicable: 20 });

        const t = (current = harness());
        const siteId = await verifiedSite(t);

        await settle(t);

        expect((await t.query(runs.list, { siteId }))[0]).toMatchObject({ notTested: 0, state: "complete" });
    });

    it("the second run reports new, fixed and unchanged findings and flags a rules-version change", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t);

        engine.next = report({ findings: [{ observation: "A `x`", ruleId: "a" }, { observation: "B `y`", ruleId: "b" }] });
        await settle(t);

        engine.next = report({ findings: [{ observation: "B `y`", ruleId: "b" }, { observation: "C `z`", ruleId: "c" }], rulesVersion: 4 });
        vi.setSystemTime(Date.now() + 8 * 24 * 3_600_000);
        await t.scheduler.advance(8 * 24 * 3_600_000);
        await settle(t);

        const [latest, first] = await t.query(runs.list, { siteId });

        expect(first?.state).toBe("complete");
        expect(latest?.diff).toEqual({ fixed: ["a|x"], new: ["c|z"], rulesChanged: true, unchanged: 1 });
    });

    it("a check whose address led to another website settles nothing: the earlier findings of the site and of a page stay, and a later normal check settles them as before", async () => {
        const PAGE = "https://kunde.example.de/seite";
        const withPage = (findings: { observation: string; ruleId: string }[]) => {
            const built = report({ findings });

            // The second finding is about one page, the first about the site as a whole.
            (built.findings[1] as { page?: string }).page = PAGE;

            return built;
        };
        const answer = { inventory: { attempted: [PAGE], judged: [PAGE], read: [PAGE], ruleJudged: {}, source: "links", truncated: false, urls: [{ section: "seite", url: PAGE }] } };
        const later = async (t: Harness): Promise<void> => {
            vi.setSystemTime(Date.now() + 8 * 24 * 3_600_000);
            await t.scheduler.advance(8 * 24 * 3_600_000);
            await settle(t);
        };
        const t = (current = harness());
        const siteId = await verifiedSite(t);

        engine.extra = answer;
        engine.next = withPage([{ observation: "DMARC fehlt für `kunde.example.de`", ruleId: "technical-dmarc-missing" }, { observation: "Titel fehlt auf `https://kunde.example.de/seite`", ruleId: "seo-title-missing" }]);
        await settle(t);

        const elsewhere = { ...report(), notTested: [{ group: "technical", id: "NT1", reason: "…", reasonCode: "other-site", ruleId: "technical-site-elsewhere", state: "not-tested", title: "…" }] };

        engine.extra = { elsewhere: "signin.other.test", startLoaded: false };
        engine.next = elsewhere;
        await later(t);

        const [stuck, judged] = await t.query(runs.list, { siteId });

        expect(stuck?.notJudged).toBe(true);
        expect(stuck?.state).toBe("partial");
        expect(stuck?.findings.map((finding) => finding.key).sort()).toEqual(judged?.findings.map((finding) => finding.key).sort());
        expect(stuck?.findings).toHaveLength(2);
        expect(stuck?.counts).toEqual(judged?.counts);
        expect(stuck?.diff).toMatchObject({ fixed: [], new: [] });
        expect((await t.query(sites.get, { siteId })).site.lastRun).toMatchObject({ newCount: 0, notJudged: true });

        // A normal check afterwards compares with the last check that judged, and settles both findings as it always did.
        engine.extra = answer;
        engine.next = report();
        await later(t);

        const [settled] = await t.query(runs.list, { siteId });

        expect(settled?.notJudged).toBeUndefined();
        expect([...(settled?.diff.fixed ?? [])].sort()).toEqual(["seo-title-missing|https://kunde.example.de/seite", "technical-dmarc-missing|kunde.example.de"]);
        expect(settled?.findings).toHaveLength(0);
    });

    it("a finding stored under a language variant of a page is settled by a check that names the page without it", async () => {
        const OLD = "https://kunde.example.de/seite?locale=de";
        const NEW = "https://kunde.example.de/seite";
        const inventoryOf = (page: string) => ({ inventory: { attempted: [page], judged: [page], read: [page], ruleJudged: {}, source: "links", truncated: false, urls: [{ section: "seite", url: page }] } });
        const later = async (t: Harness): Promise<void> => {
            vi.setSystemTime(Date.now() + 8 * 24 * 3_600_000);
            await t.scheduler.advance(8 * 24 * 3_600_000);
            await settle(t);
        };
        const t = (current = harness());
        const siteId = await verifiedSite(t);
        const built = report({ findings: [{ observation: "Titel fehlt auf `https://kunde.example.de/seite?locale=de`", ruleId: "seo-title-missing" }] });

        (built.findings[0] as { page?: string }).page = OLD;
        engine.extra = inventoryOf(OLD);
        engine.next = built;
        await settle(t);

        // The rules now count the language variant as the page itself: the check names `/seite` and finds nothing wrong there.
        engine.extra = inventoryOf(NEW);
        engine.next = report();
        await later(t);

        const [settled] = await t.query(runs.list, { siteId });

        expect(settled?.diff.fixed).toEqual(["seo-title-missing|https://kunde.example.de/seite?locale=de"]);
        expect(settled?.diff.unchanged).toBe(0);
        expect(settled?.findings).toHaveLength(0);
    });

    describe("a check from before the engine refused an address that leads elsewhere, which judged another website's pages", () => {
        const FOREIGN = "https://signin.other.example";
        const inventoryOf = (pages: string[]) => ({ inventory: { attempted: pages, judged: pages, read: pages, ruleJudged: {}, source: "links", truncated: false, urls: pages.map((url) => ({ section: "seite", url })) } });
        /** A report whose findings are each about the page given with them. */
        const aboutPages = (entries: { observation: string; page: string; ruleId: string }[]) => {
            const built = report({ findings: entries });

            entries.forEach((entry, index) => {
                (built.findings[index] as { page?: string }).page = entry.page;
            });

            return built;
        };
        const elsewhere = { ...report(), notTested: [{ group: "technical", id: "NT1", reason: "…", reasonCode: "other-site", ruleId: "technical-site-elsewhere", state: "not-tested", title: "…" }] };
        const later = async (t: Harness): Promise<void> => {
            vi.setSystemTime(Date.now() + 8 * 24 * 3_600_000);
            await t.scheduler.advance(8 * 24 * 3_600_000);
            await settle(t);
        };
        const foreignRun = async (t: Harness) => {
            engine.extra = inventoryOf([`${FOREIGN}/login`]);
            engine.next = aboutPages([
                { observation: `Titel fehlt auf \`${FOREIGN}/login\``, page: `${FOREIGN}/login`, ruleId: "seo-title-missing" },
                { observation: `Beschreibung fehlt auf \`${FOREIGN}/login\``, page: `${FOREIGN}/login`, ruleId: "seo-description-missing" },
            ]);
            await settle(t);
        };

        it("is no baseline and is not carried: the check that led elsewhere shows nothing, and the site's own findings are new in the next real check", async () => {
            const OWN = "https://kunde.example.de/seite";
            const t = (current = harness());
            const siteId = await verifiedSite(t);

            await foreignRun(t);

            engine.extra = { elsewhere: "signin.other.example", startLoaded: false };
            engine.next = elsewhere;
            await later(t);

            const [stuck, old] = await t.query(runs.list, { siteId });

            expect(old?.findings).toHaveLength(2);
            expect(stuck).toMatchObject({ counts: { high: 0, low: 0, medium: 0 }, notJudged: true });
            expect(stuck?.findings).toHaveLength(0);
            expect(stuck?.diff).toMatchObject({ fixed: [], new: [] });
            expect((await t.query(sites.get, { siteId })).site.lastRun).toMatchObject({ counts: { high: 0, low: 0, medium: 0 }, newCount: 0, notJudged: true });

            // The real site, read normally: nothing of the other website is settled or carried, and its own finding is new.
            engine.extra = inventoryOf([OWN]);
            engine.next = aboutPages([{ observation: `Titel fehlt auf \`${OWN}\``, page: OWN, ruleId: "seo-title-missing" }]);
            await later(t);

            const [settled] = await t.query(runs.list, { siteId });

            expect(settled?.diff).toMatchObject({ fixed: [], new: [`seo-title-missing|${OWN}`] });
            expect(settled?.diff.carried).toBeUndefined();
            expect(settled?.findings.map((finding) => finding.page)).toEqual([OWN]);
            expect(settled?.counts).toEqual({ high: 0, low: 1, medium: 0 });
        });

        it("is skipped even when the next check judges the real site and no check led elsewhere in between", async () => {
            const OWN = "https://kunde.example.de/seite";
            const t = (current = harness());
            const siteId = await verifiedSite(t);

            await foreignRun(t);

            engine.extra = inventoryOf([OWN]);
            engine.next = report();
            await later(t);

            const [settled] = await t.query(runs.list, { siteId });

            expect(settled?.findings).toHaveLength(0);
            expect(settled?.diff).toMatchObject({ fixed: [], new: [] });
            expect(settled?.diff.carried).toBeUndefined();
        });

        it("does not hide a baseline of the same site: apex, www, a subdomain and http are the same website", async () => {
            const t = (current = harness());
            const siteId = await verifiedSite(t);
            const pages = ["https://kunde.example.de/a", "https://www.kunde.example.de/b", "https://shop.kunde.example.de/c", "http://kunde.example.de/d"];

            engine.extra = inventoryOf(pages);
            engine.next = aboutPages(pages.map((page) => ({ observation: `Titel fehlt auf \`${page}\``, page, ruleId: "seo-title-missing" })));
            await settle(t);

            // A check that led elsewhere carries the four findings of the baseline, so the baseline was used.
            engine.extra = { elsewhere: "signin.other.example", startLoaded: false };
            engine.next = elsewhere;
            await later(t);

            const [stuck] = await t.query(runs.list, { siteId });

            expect(stuck?.findings).toHaveLength(4);
            expect(stuck?.counts).toEqual({ high: 0, low: 4, medium: 0 });
        });

        it("does not hide a baseline that has one finding on another host, such as an imprint that lives elsewhere", async () => {
            const OWN = "https://kunde.example.de/a";
            const IMPRINT = `${FOREIGN}/impressum`;
            const t = (current = harness());
            const siteId = await verifiedSite(t);

            engine.extra = inventoryOf([OWN, IMPRINT]);
            engine.next = aboutPages([
                { observation: `Titel fehlt auf \`${OWN}\``, page: OWN, ruleId: "seo-title-missing" },
                { observation: `Titel fehlt auf \`${IMPRINT}\``, page: IMPRINT, ruleId: "seo-title-missing" },
            ]);
            await settle(t);

            engine.extra = { elsewhere: "signin.other.example", startLoaded: false };
            engine.next = elsewhere;
            await later(t);

            const [stuck] = await t.query(runs.list, { siteId });

            expect(stuck?.findings).toHaveLength(2);
        });
    });

    it("a first check whose address led to another website has no finding, says nothing was judged,", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t);

        engine.extra = { elsewhere: "signin.other.test", startLoaded: false };
        engine.next = { ...report(), notTested: [{ group: "technical", id: "NT1", reason: "…", reasonCode: "other-site", ruleId: "technical-site-elsewhere", state: "not-tested", title: "…" }] };
        await settle(t);

        const [run] = await t.query(runs.list, { siteId });

        expect(run).toMatchObject({ counts: { high: 0, low: 0, medium: 0 }, notJudged: true, state: "partial" });
        expect(run?.diff.new).toEqual([]);
    });

    it("an unreachable engine stores a failed run with a fixed code, not a clean one", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t);

        engine.status = 503;
        await settle(t);

        const [run] = await t.query(runs.list, { siteId });

        expect(run).toMatchObject({ error: "engine_unavailable", state: "failed" });
        expect((await t.query(sites.get, { siteId })).site.lastRun?.state).toBe("failed");

        // The feed carries the failure with its reason, and the plan the site was set up on, both without a person.
        const feed = await t.run(async (ctx) => ctx.db.query("saas_activity").collect());

        expect(feed.find((row) => row.action === "run.failed")).toMatchObject({ actorId: "system", meta: { reason: "engine_unavailable", runId: String(run?._id) }, subjectId: String(siteId) });
        expect(feed.find((row) => row.action === "plan.changed")).toMatchObject({ actorId: "system", meta: { from: "free" }, subjectType: "billing" });
    });

    it("an answer that is not a report is refused, never half-stored", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t);

        engine.next = { findings: "nope" };
        await settle(t);

        expect((await t.query(runs.list, { siteId }))[0]).toMatchObject({ error: "engine_bad_response", state: "failed" });
    });

    it("pausing ends the chain and resuming starts it again", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t);

        await settle(t);
        await t.mutation(sites.setPaused, { paused: true, siteId });

        expect(t.scheduler.list().filter((job) => job.functionPath === "runs:scheduled")).toHaveLength(0);

        await t.mutation(sites.setPaused, { paused: false, siteId });

        const pending = t.scheduler.list().filter((job) => job.functionPath === "runs:scheduled");

        expect(pending).toHaveLength(1);
        // resuming does not hand out a fresh check: the next one is a full cadence after the last
        expect(pending[0]!.scheduledFor).toBeGreaterThan(Date.now() + 6 * 24 * 3_600_000);
    });

    it("pausing and resuming over and over does not multiply runs", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t);

        await settle(t);

        for (let index = 0; index < 5; index += 1) {
            await t.mutation(sites.setPaused, { paused: true, siteId });
            await t.mutation(sites.setPaused, { paused: false, siteId });
            await settle(t);
        }

        expect(await t.query(runs.list, { siteId })).toHaveLength(1);
    });
});

describe("check now", () => {
    it("members may start a check, viewers may not, and only one runs at a time", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t);

        await settle(t);
        await expect(t.withIdentity(viewer).mutation(runs.start, { siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });

        await t.withIdentity(member).mutation(runs.start, { siteId });
        await expect(t.withIdentity(member).mutation(runs.start, { siteId })).rejects.toMatchObject({ code: "CONFLICT" });
    });

    it("an unverified site is refused", async () => {
        const t = (current = harness());

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "pro" }));

        const siteId = await t.mutation(sites.create, { address: "neu.example.de", cadence: "weekly", language: "de" });

        await expect(t.mutation(runs.start, { siteId })).rejects.toMatchObject({ code: "UNPROCESSABLE" });
    });

    it("stops at the plan's monthly allowance", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t, "free");

        await settle(t);

        for (let index = 0; index < 3; index += 1) {
            await t.mutation(runs.start, { siteId });
            await settle(t);
        }

        await expect(t.mutation(runs.start, { siteId })).rejects.toMatchObject({ code: "PLAN_LIMIT" });
        expect(await t.query(runs.budget, {})).toEqual({ limit: 3, used: 3 });
    });

    it("a check that failed on our side does not use up the allowance, so the count stays and the person can try again", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t, "free");

        await settle(t);
        expect(await t.query(runs.budget, {})).toEqual({ limit: 3, used: 0 });

        engine.status = 503;
        await t.mutation(runs.start, { siteId });
        await settle(t);

        expect((await t.query(runs.list, { siteId })).find((run) => run.state === "failed")).toMatchObject({ error: "engine_unavailable", trigger: "manual" });
        expect(await t.query(runs.budget, {})).toEqual({ limit: 3, used: 0 });

        // Three failures in a row (minutes apart, so the burst guard is not what stops them) still leave all three checks.
        for (let minute = 1; minute < 3; minute += 1) {
            vi.setSystemTime(new Date(`2026-11-30T10:0${minute * 2}:00Z`));
            await t.mutation(runs.start, { siteId });
            await settle(t);
        }

        expect(await t.query(runs.budget, {})).toEqual({ limit: 3, used: 0 });

        engine.status = 200;
        await t.mutation(runs.start, { siteId });
        await settle(t);

        expect(await t.query(runs.budget, {})).toEqual({ limit: 3, used: 1 });
    });

    it("a check that failed because the website did not load still uses up the allowance", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t, "free");

        await settle(t);

        engine.extra = { startLoaded: false };
        await t.mutation(runs.start, { siteId });
        await settle(t);

        expect((await t.query(runs.list, { siteId })).find((run) => run.state === "failed")).toMatchObject({ error: "site_unreachable", trigger: "manual" });
        expect(await t.query(runs.budget, {})).toEqual({ limit: 3, used: 1 });
    });

    it("a check that ran out of time still uses up the allowance", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t, "free");

        await settle(t);

        engine.timeout = true;
        await t.mutation(runs.start, { siteId });
        await settle(t);

        expect((await t.query(runs.list, { siteId })).find((run) => run.state === "failed")).toMatchObject({ error: "engine_timeout", trigger: "manual" });
        expect(await t.query(runs.budget, {})).toEqual({ limit: 3, used: 1 });
    });

    it("stops a burst of manual checks at ten a minute per caller, and lets them through again the next minute", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t, "agency");

        await settle(t);

        for (let index = 0; index < 10; index += 1) {
            await t.mutation(runs.start, { siteId });
            await settle(t);
        }

        await expect(t.mutation(runs.start, { siteId })).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });

        vi.setSystemTime(new Date("2026-11-30T10:01:30Z"));

        await expect(t.mutation(runs.start, { siteId })).resolves.toBeDefined();
    });

    it("a run that never finished does not block the site for ever", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t);

        engine.status = 503;
        await t.mutation(runs.start, { siteId });
        // the execute job is lost: nothing advances the scheduler

        vi.setSystemTime(Date.now() + 20 * 60_000);
        engine.status = 200;

        await expect(t.mutation(runs.start, { siteId })).resolves.toBeDefined();
    });
});

/** The daily counters (`lunora/metrics.ts`): `runs.execute` counts a check after the mutation that ended its run says it did, so a repeated delivery of its end counts nothing. */
describe("counting checks", () => {
    const counts = (metric: string) => counted.filter((entry) => entry.metric === metric);

    it("counts a check that finished once, and not again when its report is delivered twice", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t);

        await settle(t);

        const [run] = await t.query(runs.list, { siteId });

        expect(counts("check_finished")).toHaveLength(1);
        expect(counts("check_failed")).toHaveLength(0);

        // The delivery of the same report again finds the run finished and answers false.
        const again = await t.run((ctx) => ctx.runMutation(runs.finish, { organizationId: ORG, report: JSON.stringify(report()), runId: run!._id }));

        await settle(t);

        expect(again).toBe(null);
        expect(counts("check_finished")).toHaveLength(1);
    });

    it("counts a check that failed once, and not again when its failure is reported twice", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t);

        engine.status = 503;
        await settle(t);

        const [run] = await t.query(runs.list, { siteId });

        expect(run?.state).toBe("failed");
        expect(counts("check_failed")).toHaveLength(1);
        expect(counts("check_finished")).toHaveLength(0);

        await t.run((ctx) => ctx.runMutation(runs.fail, { code: "engine_unreachable", organizationId: ORG, runId: run!._id }));
        await settle(t);

        expect(counts("check_failed")).toHaveLength(1);
    });

    it("counts nothing from the mutations that end a run: they schedule no count, and say whether they ended it", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t);

        await settle(t);
        counted.length = 0;
        engine.status = 503;
        await t.mutation(runs.start, { siteId });

        const jobs = () => t.scheduler.list().filter((job) => job.functionPath === "metrics:increment");
        const [running] = (await t.query(runs.list, { siteId })).filter((run) => run.state === "running");

        expect(await t.run((ctx) => ctx.runMutation(runs.fail, { code: "engine_error", organizationId: ORG, runId: running!._id }))).toBe(true);
        expect(await t.run((ctx) => ctx.runMutation(runs.fail, { code: "engine_error", organizationId: ORG, runId: running!._id }))).toBe(false);
        expect(jobs()).toHaveLength(0);

        await t.mutation(runs.start, { siteId });

        const [second] = (await t.query(runs.list, { siteId })).filter((run) => run.state === "running");

        expect(await t.run((ctx) => ctx.runMutation(runs.finish, { organizationId: ORG, report: JSON.stringify(report()), runId: second!._id }))).toBe(true);
        expect(await t.run((ctx) => ctx.runMutation(runs.finish, { organizationId: ORG, report: "{\"not\": \"a report\"}", runId: second!._id }))).toBe(null);
        expect(jobs()).toHaveLength(0);
    });

    it("counts a check whose report was refused as failed, once", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t);

        engine.next = { not: "a report" };
        await settle(t);

        const [run] = await t.query(runs.list, { siteId });

        expect(run).toMatchObject({ error: "engine_bad_response", state: "failed" });
        expect(counts("check_failed")).toHaveLength(1);
        expect(counts("check_finished")).toHaveLength(0);
    });

    it("answers `false` for a refused report, `true` for a stored one and `null` for a run that is not running: old code reads the first and the last as falsy", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t);

        engine.status = 503;
        await t.mutation(runs.start, { siteId });

        const [running] = (await t.query(runs.list, { siteId })).filter((run) => run.state === "running");
        const finish = (body: string) => t.run((ctx) => ctx.runMutation(runs.finish, { organizationId: ORG, report: body, runId: running!._id }));

        expect(await finish("{\"not\": \"a report\"}")).toBe(false);
        expect(await finish(JSON.stringify(report()))).toBe(null);
    });

    it("counts a run that never finished once, when the next check marks it failed", async () => {
        const t = (current = harness());
        const siteId = await verifiedSite(t);

        engine.status = 503;
        await t.mutation(runs.start, { siteId });
        // the execute job is lost: nothing advances the scheduler

        vi.setSystemTime(Date.now() + 20 * 60_000);
        engine.status = 200;
        await t.mutation(runs.start, { siteId });
        await settle(t);

        expect(counts("check_failed")).toHaveLength(1);
    });
});
