import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as privacy from "../../lunora/privacy";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { report } from "../support/report";

/*
 * A site switched from Germany to Austria: its open findings of Germany-only rules (reported as not applicable with the reason `law-elsewhere`)
 * close as "no longer applies", not as fixed. A rule that is not applicable for any other reason (a shop rule on a site that is no shop) keeps
 * closing its findings as fixed.
 */
const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const RULE = "legal-imprint-missing";

const engine = { next: report() as unknown };
const tokens = new Map<string, string>();
const network = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));

    if (url.hostname === "engine.test") {
        return Response.json({ ms: 5, report: engine.next });
    }

    if (url.hostname === "cloudflare-dns.com") {
        return Response.json({ Status: 0 });
    }

    const token = tokens.get(url.hostname);

    return url.pathname === "/" && token ? new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head></html>`, { headers: { "content-type": "text/html" } }) : new Response("nope", { status: 404 });
}) as typeof fetch;

const harness = () =>
    lunoraTest(schema, {
        env: { APP_BASE_URL: "https://app.example", ENGINE_URL: "http://engine.test", LEGAL_AREA_ENABLED: "1" },
        fetch: network,
        functions: {
            "privacy:eraseOrganization": privacy.eraseOrganization,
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
    vi.setSystemTime(new Date("2026-11-30T10:00:00Z"));
    tokens.clear();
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
const check = async (t: Harness, siteId: never) => {
    vi.setSystemTime(Date.now() + 60_000);
    await t.mutation(runs.start, { siteId });
    await settle(t);
};

const notApplicable = (reasonCode: string) => {
    const base = report() as unknown as { notTested: unknown[] };

    base.notTested = [{ group: "legal-pages", id: "NA1", reason: "Diese Regel gilt hier nicht.", reasonCode, ruleId: RULE, state: "not-applicable", title: "Impressum" }];

    return base;
};

/** A verified site with one open finding of `RULE` in its first check, and a triage row for it. */
const setup = async (t: Harness) => {
    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

    const host = "kunde.example.de";
    const siteId = await t.mutation(sites.create, { address: host, cadence: "weekly", language: "de", minAlertSeverity: "high", recipients: ["a@example.de"] });

    tokens.set(host, (await t.query(sites.get, { siteId })).site.verification.token);
    await t.action(verification.check, { siteId });
    await settle(t);

    engine.next = report({ findings: [{ observation: "Kein Impressum", ruleId: RULE, severity: "high" }] });
    await check(t, siteId as never);

    const first = (await t.query(runs.list, { siteId }))[0]!;

    await t.run((ctx) => ctx.db.insert("finding_states", { actorId: "u1", anchor: RULE, createdAt: ctx.now, organizationId: ORG, ruleId: RULE, siteId, status: "open", updatedAt: ctx.now }));

    return { first, siteId };
};

const stateOf = (t: Harness, siteId: unknown) => t.run((ctx) => ctx.db.query("finding_states").withIndex("bySiteAnchor", (q) => q.eq("siteId", siteId as never)).first());

describe("switching a site from Germany to Austria", () => {
    it("closes the open finding of a Germany-only rule as no longer applying, not as fixed, with no alert and no verified fix", async () => {
        const t = (current = harness());
        const { first, siteId } = await setup(t);

        expect(first.findings.map((finding: { ruleId: string }) => finding.ruleId)).toContain(RULE);

        const sentBefore = t.queues.sent("alertQueue").length;

        await t.mutation(sites.update, { legalArea: "at", siteId });
        engine.next = notApplicable("law-elsewhere");
        await check(t, siteId as never);

        const second = (await t.query(runs.list, { siteId }))[0]!;

        expect(second.findings).toStrictEqual([]);
        expect(second.diff?.fixed).toStrictEqual([]);
        expect(second.diff?.noLongerApplies).toStrictEqual([RULE]);
        expect(second.diff?.carried).toBeUndefined();
        expect(t.queues.sent("alertQueue")).toHaveLength(sentBefore);
        // The triage row is not marked fixed or verified: the finding did not go away, its rule stopped applying.
        expect(await stateOf(t, siteId)).toMatchObject({ status: "open" });
        expect((await stateOf(t, siteId))?.verifiedAt ?? undefined).toBeUndefined();
    });

    it("shows the finding as new when the site is switched back to Germany", async () => {
        const t = (current = harness());
        const { siteId } = await setup(t);

        await t.mutation(sites.update, { legalArea: "at", siteId });
        engine.next = notApplicable("law-elsewhere");
        await check(t, siteId as never);

        await t.mutation(sites.update, { legalArea: "de", siteId });
        engine.next = report({ findings: [{ observation: "Kein Impressum", ruleId: RULE, severity: "high" }] });
        await check(t, siteId as never);

        const third = (await t.query(runs.list, { siteId }))[0]!;

        expect(third.findings.map((finding: { ruleId: string }) => finding.ruleId)).toStrictEqual([RULE]);
        expect(third.diff?.new).toStrictEqual([RULE]);
        expect(third.diff?.noLongerApplies).toBeUndefined();
    });

    it("keeps closing the finding of a rule that is not applicable for another reason (a shop rule on a site that is no shop) as fixed", async () => {
        const t = (current = harness());
        const { siteId } = await setup(t);

        engine.next = notApplicable("no-shop");
        await check(t, siteId as never);

        const second = (await t.query(runs.list, { siteId }))[0]!;

        expect(second.findings).toStrictEqual([]);
        expect(second.diff?.fixed).toStrictEqual([RULE]);
        expect(second.diff?.noLongerApplies).toBeUndefined();
        expect(await stateOf(t, siteId)).toMatchObject({ status: "fixed" });
    });
});

/*
 * A country's flag switched off or on: the engine skips the rules of that country without a trace (no "not applicable" row), so the report's
 * `areaRules` is the only sign. What those rules found before closes as "no longer applies", and what they find when the flag is on again is new.
 */
const AT_RULE = "legal-imprint-address-missing-at";

/** An Austrian site's report: the stamp says whether the Austrian rules ran (`areaRules: ["at"]`) and the finding is one of them. */
const austrian = (options: { finding: boolean; rulesOn: boolean }) => {
    const base = report({ findings: options.finding ? [{ observation: "Keine Anschrift", ruleId: AT_RULE, severity: "high" }] : [] }) as unknown as Record<string, unknown>;

    return { ...base, legalArea: "at", ...(options.rulesOn ? { areaRules: ["at"] } : {}) };
};

const austrianSite = async (t: Harness) => {
    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

    const host = "kunde.example.at";
    const siteId = await t.mutation(sites.create, { address: host, cadence: "weekly", language: "de", minAlertSeverity: "high", recipients: ["a@example.at"] });

    tokens.set(host, (await t.query(sites.get, { siteId })).site.verification.token);
    await t.action(verification.check, { siteId });
    await settle(t);
    await t.mutation(sites.update, { legalArea: "at", siteId });

    engine.next = austrian({ finding: true, rulesOn: true });
    await check(t, siteId as never);

    return siteId;
};

describe("switching the Austrian rules off and on", () => {
    it("closes the findings of an Austrian rule as no longer applying when the flag is off in the next check, with no alert and not as fixed", async () => {
        const t = (current = harness());
        const siteId = await austrianSite(t);

        expect((await t.query(runs.list, { siteId }))[0]!.findings.map((finding: { ruleId: string }) => finding.ruleId)).toStrictEqual([AT_RULE]);

        const sentBefore = t.queues.sent("alertQueue").length;

        engine.next = austrian({ finding: false, rulesOn: false });
        await check(t, siteId as never);

        const second = (await t.query(runs.list, { siteId }))[0]!;

        expect(second.findings).toStrictEqual([]);
        expect(second.diff?.fixed).toStrictEqual([]);
        expect(second.diff?.noLongerApplies).toStrictEqual([AT_RULE]);
        expect(t.queues.sent("alertQueue")).toHaveLength(sentBefore);
    });

    it("shows the finding as new when the flag is switched on again", async () => {
        const t = (current = harness());
        const siteId = await austrianSite(t);

        engine.next = austrian({ finding: false, rulesOn: false });
        await check(t, siteId as never);
        engine.next = austrian({ finding: true, rulesOn: true });
        await check(t, siteId as never);

        const third = (await t.query(runs.list, { siteId }))[0]!;

        expect(third.findings.map((finding: { ruleId: string }) => finding.ruleId)).toStrictEqual([AT_RULE]);
        expect(third.diff?.new).toStrictEqual([AT_RULE]);
        expect(third.diff?.noLongerApplies).toBeUndefined();
    });

    it("calls the finding fixed, as before, when the flag stays on and the finding is gone", async () => {
        const t = (current = harness());
        const siteId = await austrianSite(t);

        engine.next = austrian({ finding: false, rulesOn: true });
        await check(t, siteId as never);

        const second = (await t.query(runs.list, { siteId }))[0]!;

        expect(second.diff?.fixed).toStrictEqual([AT_RULE]);
        expect(second.diff?.noLongerApplies).toBeUndefined();
    });

    it("closes the finding as no longer applying when the site is switched from Austria to Germany, whose report has no stamp", async () => {
        const t = (current = harness());
        const siteId = await austrianSite(t);

        await t.mutation(sites.update, { legalArea: "de", siteId });
        engine.next = report();
        await check(t, siteId as never);

        const second = (await t.query(runs.list, { siteId }))[0]!;

        expect(second.diff?.fixed).toStrictEqual([]);
        expect(second.diff?.noLongerApplies).toStrictEqual([AT_RULE]);
    });
});

/*
 * The same for Switzerland, and for the owner's statement about the EU (`euTarget`): while it is on, the GDPR rules of the privacy notice run for
 * a Swiss site and their findings are open. When it is turned off, the engine reports those rules as not applicable for the law of another area, and
 * the findings close as "no longer applies", not as fixed.
 */
const CH_RULE = "legal-privacy-controller-missing-ch";
const GDPR_RULE = "legal-privacy-controller-missing";

const swiss = (options: { finding: string | undefined; notApplicable?: string; rulesOn: boolean }) => {
    const base = report({ findings: options.finding === undefined ? [] : [{ observation: "Kein Verantwortlicher", ruleId: options.finding, severity: "high" }] }) as unknown as Record<string, unknown>;
    const notTested = options.notApplicable === undefined ? [] : [{ group: "legal-pages", id: "NA1", reason: "Diese Regel gilt hier nicht.", reasonCode: "law-elsewhere", ruleId: options.notApplicable, state: "not-applicable", title: "Datenschutzerklärung" }];

    return { ...base, legalArea: "ch", notTested, ...(options.rulesOn ? { areaRules: ["ch"] } : {}) };
};

const swissSite = async (t: Harness, first: Parameters<typeof swiss>[0]) => {
    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

    const host = "kunde.example.ch";
    const siteId = await t.mutation(sites.create, { address: host, cadence: "weekly", language: "de", minAlertSeverity: "high", recipients: ["a@example.ch"] });

    tokens.set(host, (await t.query(sites.get, { siteId })).site.verification.token);
    await t.action(verification.check, { siteId });
    await settle(t);
    await t.mutation(sites.update, { legalArea: "ch", siteId });
    await t.mutation(sites.update, { euTarget: true, siteId });

    engine.next = swiss(first);
    await check(t, siteId as never);

    return siteId;
};

describe("switching the Swiss rules off and on", () => {
    it("closes the findings of a Swiss rule as no longer applying when the flag is off in the next check, and brings them back as new when it is on again", async () => {
        const t = (current = harness());
        const siteId = await swissSite(t, { finding: CH_RULE, rulesOn: true });

        expect((await t.query(runs.list, { siteId }))[0]!.findings.map((finding: { ruleId: string }) => finding.ruleId)).toStrictEqual([CH_RULE]);

        engine.next = swiss({ finding: undefined, rulesOn: false });
        await check(t, siteId as never);

        const second = (await t.query(runs.list, { siteId }))[0]!;

        expect(second.diff?.fixed).toStrictEqual([]);
        expect(second.diff?.noLongerApplies).toStrictEqual([CH_RULE]);

        engine.next = swiss({ finding: CH_RULE, rulesOn: true });
        await check(t, siteId as never);

        const third = (await t.query(runs.list, { siteId }))[0]!;

        expect(third.diff?.new).toStrictEqual([CH_RULE]);
        expect(third.diff?.noLongerApplies).toBeUndefined();
    });

    it("does not close the findings of a Swiss rule when only the Austrian rules are off", async () => {
        const t = (current = harness());
        const siteId = await swissSite(t, { finding: CH_RULE, rulesOn: true });

        engine.next = swiss({ finding: undefined, rulesOn: true });
        await check(t, siteId as never);

        const second = (await t.query(runs.list, { siteId }))[0]!;

        expect(second.diff?.fixed).toStrictEqual([CH_RULE]);
        expect(second.diff?.noLongerApplies).toBeUndefined();
    });
});

describe("turning the statement about the EU off and on", () => {
    it("closes the findings of the GDPR rules as no longer applying when the statement is taken back, with no alert and not as fixed", async () => {
        const t = (current = harness());
        const siteId = await swissSite(t, { finding: GDPR_RULE, rulesOn: true });

        expect((await t.query(runs.list, { siteId }))[0]!.findings.map((finding: { ruleId: string }) => finding.ruleId)).toStrictEqual([GDPR_RULE]);

        const sentBefore = t.queues.sent("alertQueue").length;

        await t.mutation(sites.update, { euTarget: false, siteId });
        engine.next = swiss({ finding: undefined, notApplicable: GDPR_RULE, rulesOn: true });
        await check(t, siteId as never);

        const second = (await t.query(runs.list, { siteId }))[0]!;

        expect(second.findings).toStrictEqual([]);
        expect(second.diff?.fixed).toStrictEqual([]);
        expect(second.diff?.noLongerApplies).toStrictEqual([GDPR_RULE]);
        expect(t.queues.sent("alertQueue")).toHaveLength(sentBefore);
    });

    it("shows the finding as new when the statement is made again", async () => {
        const t = (current = harness());
        const siteId = await swissSite(t, { finding: GDPR_RULE, rulesOn: true });

        await t.mutation(sites.update, { euTarget: false, siteId });
        engine.next = swiss({ finding: undefined, notApplicable: GDPR_RULE, rulesOn: true });
        await check(t, siteId as never);
        await t.mutation(sites.update, { euTarget: true, siteId });
        engine.next = swiss({ finding: GDPR_RULE, rulesOn: true });
        await check(t, siteId as never);

        const third = (await t.query(runs.list, { siteId }))[0]!;

        expect(third.diff?.new).toStrictEqual([GDPR_RULE]);
        expect(third.diff?.noLongerApplies).toBeUndefined();
    });
});
