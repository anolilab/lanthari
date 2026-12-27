import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it } from "vitest";

import aiRules from "../../../../src/lib/site-check/rules/ai/registry";
import { isProbeRule } from "../../lunora/lib/findings";
import { AI_RULES, unjudgedSiblings } from "../../lunora/lib/rule-families";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import { report } from "../support/report";

/**
 * What a check makes of an earlier finding of the group `ai`, through `runs.finish` and the real settling: a rule the check judged and found nothing for closes its finding, and a rule it
 * did not judge (the probe did not run, a request could not be judged, no browser result for the start page) keeps it, as the exposed files do.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const HOST = "kunde.example.de";
const START = `https://${HOST}/`;
const LLMS = "ai-llms-txt";
const MARKDOWN = "ai-markdown-answer";
const SCRIPT = "ai-text-needs-script";
const QUOTABLE = "ai-page-not-quotable";
const CONTRADICTION = "ai-rights-contradiction";

let current: ReturnType<typeof harness> | undefined;

const harness = () => lunoraTest(schema, { functions: { "runs:finish": runs.finish } as never, shardKey: ORG }).withIdentity(owner);

afterEach(() => current?.close());

interface Found {
    observation: string;
    page?: string;
    ruleId: string;
}

interface Row {
    addresses?: string[];
    reasonCode: string;
    ruleId: string;
    state?: string;
}

/** A row of the group the check judged and found fine, as a judged run always has one. */
const FINE = { group: "ai", id: "AI9", ruleId: "ai-rights-signals", severity: "ok", state: "ok" };

const reportOf = (findings: Found[], rows: Row[] = [], fine: object[] = [FINE]): string =>
    JSON.stringify({
        ...report({ findings: findings.map(({ observation, ruleId }) => ({ observation, ruleId })) }),
        findings: findings.map(({ observation, page, ruleId }, index) => ({
            basis: [],
            group: "ai",
            id: `AI${index + 1}`,
            kind: "measured",
            needsLegalReview: false,
            observation,
            ...(page === undefined ? {} : { page }),
            recommendation: "…",
            ruleId,
            severity: "low",
            state: "found",
            stepKey: "ai-readable",
            title: ruleId,
        })),
        fine,
        notTested: rows.map((row, index) => ({ group: "ai", id: `NT${index + 1}`, reason: "…", state: "not-tested", title: "…", ...row })),
        rulesVersion: 55,
    });

const pages = { attempted: [START], judged: [START], known: 1, read: [START], source: "sitemap" as const, truncated: false };

const finishRun = async (t: NonNullable<typeof current>, siteId: never, body: string) => {
    const runId = await t.run((ctx) => ctx.db.insert("runs", { findings: [], organizationId: ORG, siteId, siteVerified: true, startedAt: ctx.now, state: "running", trigger: "manual" }));

    await t.run((ctx) => ctx.runMutation(runs.finish, { organizationId: ORG, pages, report: body, runId }));

    return t.run((ctx) => ctx.db.get("runs", runId));
};

const setup = async () => {
    const t = (current = harness());

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

    const siteId = (await t.mutation(sites.create, { address: HOST, cadence: "weekly", language: "de" })) as never;

    return { siteId, t };
};

const before: Found[] = [
    { observation: `Unter \`${START}llms.txt\` liegt eine Datei.`, ruleId: LLMS },
    { observation: `Die Startseite \`${START}\` wurde mit einem Fehlerstatus beantwortet.`, ruleId: MARKDOWN },
    { observation: `Die Startseite \`${START}\` zeigt Text.`, page: START, ruleId: SCRIPT },
    { observation: `Die Seite \`${START}\` trägt \`noindex\`.`, page: START, ruleId: QUOTABLE },
    { observation: "Zwei Angaben: `a` und `b`.", ruleId: CONTRADICTION },
];

describe("the rules of the group ai in the settling of findings", () => {
    it("keeps the ids of the engine's rules in the probe family, and the family's rules are all rules of the group", () => {
        const ids = aiRules.map((rule) => rule.id);

        for (const id of [LLMS, MARKDOWN, CONTRADICTION, "ai-rights-signals"]) {
            expect(ids).toContain(id);
        }

        expect(isProbeRule(LLMS)).toBe(false);
        expect([...AI_RULES].sort()).toEqual(ids.toSorted());
    });

    it("closes nothing, and verifies no state, when the report has no row of the group at all (an engine from before the group, a rolled-back image)", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf(before));

        const next = await finishRun(t, siteId as never, reportOf([], [], []));

        expect(next?.findings.map((finding) => finding.ruleId).sort()).toEqual([LLMS, MARKDOWN, QUOTABLE, CONTRADICTION, SCRIPT]);
        expect(next?.diff?.fixed).toEqual([]);
    });

    it("closes every finding a check judged and no longer finds", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf(before));

        const next = await finishRun(t, siteId as never, reportOf([]));

        expect(next?.findings).toEqual([]);
        expect(next?.diff?.fixed).toHaveLength(5);
    });

    it("keeps the findings of the whole probe family when the probe did not run: one row on ai-llms-txt", async () => {
        const { siteId, t } = await setup();

        for (const reasonCode of ["deadline", "other-host", "start-page"]) {
            await finishRun(t, siteId as never, reportOf(before));

            const next = await finishRun(t, siteId as never, reportOf([], [{ reasonCode, ruleId: LLMS }]));

            expect(next?.findings.map((finding) => finding.ruleId).sort(), reasonCode).toEqual([LLMS, MARKDOWN, CONTRADICTION]);
            expect(next?.diff?.fixed, reasonCode).toHaveLength(2);
        }
    });

    it("keeps the finding of a rule whose own row says not tested, and closes the others", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf(before));

        const next = await finishRun(t, siteId as never, reportOf([], [{ reasonCode: "browser-unavailable", ruleId: SCRIPT }]));

        expect(next?.findings.map((finding) => finding.ruleId)).toEqual([SCRIPT]);
        expect(next?.diff?.fixed).toHaveLength(4);
    });

    it("closes the finding of a rule that judged the page and found it fine, with the others' rows beside it", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf([before[3] as Found]));

        const next = await finishRun(t, siteId as never, reportOf([], [{ reasonCode: "deadline", ruleId: LLMS }]));

        expect(next?.findings).toEqual([]);
        expect(next?.diff?.fixed).toHaveLength(1);
    });
});

describe("the family of the probe", () => {
    it("holds every rule of it open when one has a gap, and no other rule", () => {
        expect([...unjudgedSiblings([LLMS], [])].sort()).toEqual([SECRET, LLMS, MARKDOWN, CONTRADICTION, "ai-rights-signals"].sort());
        expect([...unjudgedSiblings([SCRIPT], [])]).toEqual([]);
    });
});

const INVALID = "ai-agent-file-invalid";
const SECRET = "ai-agent-file-secret";
const DISAGREE = "ai-agent-files-disagree";
const DIGEST = "ai-skill-digest-mismatch";
const INTERFACES = "ai-agent-interfaces";

/** The row of a probe that ran and judged the rules about the files for agents: the one information row of `ai-agent-interfaces`. */
const JUDGED = [FINE, { group: "ai", id: "AI8", ruleId: INTERFACES, severity: "ok", state: "ok" }];

const agentBefore: Found[] = [
    { observation: `Die Datei \`https://${HOST}/.well-known/agent-card.json\` ist nicht gültig.`, ruleId: INVALID },
    { observation: `In der Datei \`https://${HOST}/.well-known/ucp\` steht etwas, das wie ein Schlüssel aussieht.`, ruleId: SECRET },
    { observation: `In der Datei \`https://${HOST}/.well-known/oauth-authorization-server\` passt das Feld issuer nicht.`, ruleId: DISAGREE },
    { observation: `Die Datei \`https://${HOST}/.well-known/agent-skills/a/SKILL.md\` hat nicht den Fingerabdruck.`, ruleId: DIGEST },
    { observation: `Die Datei \`https://${HOST}/.well-known/acp.json\` ist nicht gültig.`, ruleId: INVALID },
];

describe("the rules about the files for agents in the settling of findings", () => {
    it("closes the finding of a file that is gone, or fixed, when the probe judged the rules and found nothing", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf(agentBefore, [], JUDGED));

        // The shop files were asked for in this check (no "no-shop" row), so the findings about them close too.
        const next = await finishRun(t, siteId as never, reportOf([], [], JUDGED));

        expect(next?.findings).toEqual([]);
        expect(next?.diff?.fixed).toHaveLength(5);
    });

    it("keeps every one of them when the probe did not run: the row of ai-llms-txt that names no address", async () => {
        const { siteId, t } = await setup();

        for (const reasonCode of ["deadline", "other-host", "start-page"]) {
            await finishRun(t, siteId as never, reportOf(agentBefore, [], JUDGED));

            const next = await finishRun(t, siteId as never, reportOf([], [{ reasonCode, ruleId: LLMS }], [FINE]));

            expect(next?.findings.map((finding) => finding.ruleId).sort(), reasonCode).toEqual([INVALID, INVALID, SECRET, DISAGREE, DIGEST]);
        }
    });

    it("keeps every one of them when the row of ai-agent-interfaces says a request could not be judged, whichever one it was", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf(agentBefore, [], JUDGED));

        const next = await finishRun(t, siteId as never, reportOf([], [{ addresses: [`https://${HOST}/.well-known/api-catalog`], reasonCode: "rate-limited", ruleId: INTERFACES }], [FINE]));

        expect(next?.findings).toHaveLength(5);
        expect(next?.diff?.fixed).toEqual([]);
    });

    it("keeps every one of them for a report with no row of ai-agent-interfaces at all (an engine of the version before)", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf(agentBefore, [], JUDGED));

        const next = await finishRun(t, siteId as never, reportOf([], [], [FINE]));

        expect(next?.findings).toHaveLength(5);
        expect(next?.diff?.fixed).toEqual([]);
    });

    it("is held open by the gap of the llms.txt alone only for a key, which the check also looks for in that file", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf(agentBefore, [], JUDGED));

        const next = await finishRun(t, siteId as never, reportOf([], [{ addresses: [`https://${HOST}/llms.txt`], reasonCode: "rate-limited", ruleId: LLMS }], JUDGED));

        expect(next?.findings.map((finding) => finding.ruleId)).toEqual([SECRET]);
        expect(next?.diff?.fixed).toHaveLength(4);
    });

    it("keeps a finding about the UCP or ACP file when the check did not recognise a shop and so did not ask for them, and closes the others", async () => {
        const { siteId, t } = await setup();
        const noShop = { addresses: [], reasonCode: "shop-files-not-asked", ruleId: INTERFACES, state: "not-applicable" };

        await finishRun(t, siteId as never, reportOf(agentBefore, [], JUDGED));

        const next = await finishRun(t, siteId as never, reportOf([], [noShop], JUDGED));

        expect(next?.findings.map((finding) => `${finding.ruleId} ${finding.key.slice(finding.key.indexOf("|") + 1)}`).sort()).toEqual([
            `${INVALID} https://${HOST}/.well-known/acp.json`,
            `${SECRET} https://${HOST}/.well-known/ucp`,
        ]);
        expect(next?.diff?.fixed).toHaveLength(3);
    });

    it("does not confirm as fixed what a person marked fixed on a shop file the check did not ask for, and does once it asked", async () => {
        const { siteId, t } = await setup();
        const noShop = { addresses: [], reasonCode: "shop-files-not-asked", ruleId: INTERFACES, state: "not-applicable" };
        const first = await finishRun(t, siteId as never, reportOf(agentBefore.slice(1, 2), [], JUDGED));
        const anchor = first?.findings[0]?.key ?? "";
        const state = async () => t.run((ctx) => ctx.db.query("finding_states").withIndex("bySiteAnchor", (q) => q.eq("siteId", siteId).eq("anchor", anchor)).first());

        await t.run((ctx) => ctx.db.insert("finding_states", { actorId: owner.userId, anchor, createdAt: ctx.now, organizationId: ORG, ruleId: SECRET, siteId, status: "fixed", updatedAt: ctx.now }));
        await finishRun(t, siteId as never, reportOf([], [noShop], JUDGED));

        expect((await state())?.verifiedAt ?? undefined).toBeUndefined();

        await finishRun(t, siteId as never, reportOf([], [], JUDGED));

        expect((await state())?.verifiedAt).toBeTypeOf("number");
    });

    it("closes that finding again once a check recognised the shop, asked for the file and found it fine", async () => {
        const { siteId, t } = await setup();

        await finishRun(t, siteId as never, reportOf(agentBefore.slice(1, 2), [{ addresses: [], reasonCode: "shop-files-not-asked", ruleId: INTERFACES, state: "not-applicable" }], JUDGED));

        const next = await finishRun(t, siteId as never, reportOf([], [], JUDGED));

        expect(next?.findings).toEqual([]);
    });

    it("keeps a key found in the llms.txt or the reservation file open when the request for that file could not be judged, and closes it when it was judged", async () => {
        const { siteId, t } = await setup();
        const secret = [{ observation: `In der Datei \`https://${HOST}/llms.txt\` steht etwas, das wie ein Schlüssel aussieht.`, ruleId: SECRET }];

        for (const [rule, kept] of [[LLMS, true], ["ai-rights-signals", true], [MARKDOWN, false]] as const) {
            await finishRun(t, siteId as never, reportOf(secret, [], JUDGED));

            const next = await finishRun(t, siteId as never, reportOf([], [{ addresses: [`https://${HOST}/x`], reasonCode: "rate-limited", ruleId: rule }], JUDGED));

            expect(next?.findings.length, rule).toBe(kept ? 1 : 0);
        }
    });

    it("holds the rules together in the settling: a gap on one holds the findings of all, and the other rules of the group stay apart", () => {
        const agents = [INVALID, SECRET, DISAGREE, INTERFACES, DIGEST];

        expect([...unjudgedSiblings([INTERFACES], [])].sort()).toEqual([...agents].sort());
        expect([...unjudgedSiblings([LLMS], [])]).not.toContain(INVALID);
        expect(agents.every((id) => AI_RULES.has(id))).toBe(true);
    });
});
