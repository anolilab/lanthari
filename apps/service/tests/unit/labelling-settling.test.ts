import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it } from "vitest";

import { html, shop } from "../../../../src/lib/site-check/rules/shop/fixtures";
import energyLabelQuestion from "../../../../src/lib/site-check/rules/shop/energy-label-question";
import { pageAt } from "../../../../src/lib/site-check/rules/seo/fixtures";
import { runRules } from "../../../../src/lib/site-check/rules/run-rules";
import { toJsonReport } from "../../../../src/lib/site-check/report/json";
import { buildReport } from "../../../../src/lib/site-check/report/model";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";

/**
 * What a check makes of an owner's triage of the energy label question, through `runs.finish` and the real settling, with the engine's own report. The question
 * is about the site, not about one page: its anchor does not carry an address, so a product page that is listed first in a later check does not turn it into
 * another finding, and the question is closed only by a check that read the page it named and no longer found a product of a group with an energy label there.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
/** The engine's fixtures are on `example.test`, which the service does not take as an address: the reports are moved to this host. */
const HOST = "kunde.example.de";
const RULE = "shop-energy-label-question";
const TV_A = `https://${HOST}/produkt/tv-a`;
const TV_0 = `https://${HOST}/produkt/tv-0`;
const START = `https://${HOST}/`;

let current: ReturnType<typeof harness> | undefined;

const harness = () => lunoraTest(schema, { functions: { "runs:finish": runs.finish } as never, shardKey: ORG }).withIdentity(owner);

afterEach(() => current?.close());

const product = (path: string, title: string) =>
    pageAt(path, html(title, `<main><h1>${title}</h1><p>399,00 €</p><button type="submit">In den Warenkorb</button></main>`), { role: "sample" });

/** The engine's report of the question for a shop whose product pages are these, as the service receives it. */
const reportOf = (...pages: ReturnType<typeof product>[]): string => {
    const results = runRules([energyLabelQuestion], shop({ product: false, extraPages: pages }));
    const model = buildReport(results, { locale: "de", pagesChecked: pages.length + 1, rules: [energyLabelQuestion], scannedOn: "2026-12-21", site: "example.test" });

    return JSON.stringify({ ...toJsonReport(model), rulesVersion: 50 }).replaceAll("example.test", HOST);
};

/** `source` is `links` for a check whose page list came from the links it followed: a page that is not on such a list is not gone, only not read. */
const finishRun = async (t: NonNullable<typeof current>, siteId: never, body: string, judged: string[], source: "links" | "sitemap" = "sitemap") => {
    const pages = { attempted: judged, judged, known: judged.length, read: judged, source, truncated: false };
    const runId = await t.run((ctx) => ctx.db.insert("runs", { findings: [], organizationId: ORG, siteId, siteVerified: true, startedAt: ctx.now, state: "running", trigger: "manual" }));

    await t.run((ctx) => ctx.runMutation(runs.finish, { organizationId: ORG, pages, report: body, runId }));

    return t.run((ctx) => ctx.db.get("runs", runId));
};

const stateOf = (t: NonNullable<typeof current>, siteId: never) =>
    t.run((ctx) =>
        ctx.db
            .query("finding_states")
            .withIndex("bySiteAnchor", (q) => q.eq("siteId", siteId))
            .collect()
            .then((rows) => rows.find((row) => row.ruleId === RULE)),
    );

const setup = async () => {
    const t = (current = harness());

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

    const siteId = (await t.mutation(sites.create, { address: HOST, cadence: "weekly", language: "de" })) as never;

    return { siteId, t };
};

describe("the triage of the energy label question over two checks", () => {
    it("keeps the owner's state and does not make a second finding when a product page that sorts first is read in the later check", async () => {
        const { siteId, t } = await setup();
        const first = await finishRun(t, siteId, reportOf(product("/produkt/tv-a", "Fernseher A")), [START, TV_A]);

        expect(first?.findings).toMatchObject([{ key: RULE, page: TV_A, ruleId: RULE }]);

        const anchor = RULE;

        await t.run((ctx) => ctx.db.insert("finding_states", { actorId: "u1", anchor, createdAt: ctx.now, organizationId: ORG, ruleId: RULE, siteId, status: "open", updatedAt: ctx.now }));

        const next = await finishRun(t, siteId, reportOf(product("/produkt/tv-0", "Fernseher Null"), product("/produkt/tv-a", "Fernseher A")), [START, TV_0, TV_A]);

        expect(next?.findings.map((finding) => finding.ruleId)).toEqual([RULE]);
        expect(next?.diff?.fixed ?? []).toEqual([]);
        expect(await stateOf(t, siteId)).toMatchObject({ anchor, status: "open" });
        expect((await stateOf(t, siteId))?.verifiedAt ?? undefined).toBeUndefined();
    });

    it("is not verified as fixed by a check that did not read the page it named, and is verified by one that read it and found no product of the group", async () => {
        const { siteId, t } = await setup();
        await finishRun(t, siteId, reportOf(product("/produkt/tv-a", "Fernseher A")), [START, TV_A]);
        const anchor = RULE;

        await t.run((ctx) => ctx.db.insert("finding_states", { actorId: "u1", anchor, createdAt: ctx.now, organizationId: ORG, ruleId: RULE, siteId, status: "open", updatedAt: ctx.now }));

        // The check read no product page at all: the page the question names was not read, so nothing is proven.
        const unread = await finishRun(t, siteId, reportOf(), [START], "links");

        expect(unread?.diff?.fixed ?? []).toEqual([]);
        expect(await stateOf(t, siteId)).toMatchObject({ status: "open" });
        expect((await stateOf(t, siteId))?.verifiedAt ?? undefined).toBeUndefined();

        // The check read the page, and it no longer names a product of a group with an energy label.
        const read = await finishRun(t, siteId, reportOf(product("/produkt/tv-a", "Kaffee 500 g")), [START, TV_A]);

        expect(read?.diff?.fixed).toHaveLength(1);
        expect(await stateOf(t, siteId)).toMatchObject({ status: "fixed", verifiedAt: expect.any(Number) });
    });
});
