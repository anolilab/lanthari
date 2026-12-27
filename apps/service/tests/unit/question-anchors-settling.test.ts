import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it } from "vitest";

import { html, shop } from "../../../../src/lib/site-check/rules/shop/fixtures";
import productSafetyQuestion from "../../../../src/lib/site-check/rules/shop/product-safety-question";
import weeeNumberMissing from "../../../../src/lib/site-check/rules/shop/weee-number-missing";
import { pageAt } from "../../../../src/lib/site-check/rules/seo/fixtures";
import { runRules } from "../../../../src/lib/site-check/rules/run-rules";
import { toJsonReport } from "../../../../src/lib/site-check/report/json";
import { buildReport } from "../../../../src/lib/site-check/report/model";
import type { ShopScan } from "../../../../src/lib/site-check/shop/types";
import type { RuleDefinition } from "../../../../src/lib/site-check/types";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";

/**
 * What a check makes of an owner's triage of the product safety question and of the WEEE finding, through `runs.finish` and the real settling, with the
 * engine's own report. Both are about the shop, not about one page: their anchor does not carry an address, so a product page that is listed first in a later
 * check does not turn them into another finding, and they are closed only by a check that read the page they named. The product safety question is asked
 * whenever a product page was read, so no check closes it by finding words; the WEEE finding closes when the registration number appears.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
/** The engine's fixtures are on `example.test`, which the service does not take as an address: the reports are moved to this host. */
const HOST = "kunde.example.de";
const PAGE_A = `https://${HOST}/produkt/a`;
const PAGE_0 = `https://${HOST}/produkt/0`;
const START = `https://${HOST}/`;

let current: ReturnType<typeof harness> | undefined;

const harness = () => lunoraTest(schema, { functions: { "runs:finish": runs.finish } as never, shardKey: ORG }).withIdentity(owner);

afterEach(() => current?.close());

const productAt = (path: string, title: string) =>
    pageAt(path, html(title, `<main><h1>${title}</h1><p>199,00 €</p><button type="submit">In den Warenkorb</button></main>`), { role: "sample" });

const reportOf = (rule: RuleDefinition<ShopScan>, scan: ShopScan): string => {
    const model = buildReport(runRules([rule], scan), { locale: "de", pagesChecked: 3, rules: [rule], scannedOn: "2026-12-21", site: "example.test" });

    return JSON.stringify({ ...toJsonReport(model), rulesVersion: 52 }).replaceAll("example.test", HOST);
};

/** `source` is `links` for a check whose page list came from the links it followed: a page that is not on such a list is not gone, only not read. */
const finishRun = async (t: NonNullable<typeof current>, siteId: never, body: string, judged: string[], source: "links" | "sitemap" = "sitemap") => {
    const pages = { attempted: judged, judged, known: judged.length, read: judged, source, truncated: false };
    const runId = await t.run((ctx) => ctx.db.insert("runs", { findings: [], organizationId: ORG, siteId, siteVerified: true, startedAt: ctx.now, state: "running", trigger: "manual" }));

    await t.run((ctx) => ctx.runMutation(runs.finish, { organizationId: ORG, pages, report: body, runId }));

    return t.run((ctx) => ctx.db.get("runs", runId));
};

const stateOf = (t: NonNullable<typeof current>, siteId: never, ruleId: string) =>
    t.run((ctx) =>
        ctx.db
            .query("finding_states")
            .withIndex("bySiteAnchor", (q) => q.eq("siteId", siteId))
            .collect()
            .then((rows) => rows.find((row) => row.ruleId === ruleId)),
    );

const setup = async () => {
    const t = (current = harness());

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

    const siteId = (await t.mutation(sites.create, { address: HOST, cadence: "weekly", language: "de" })) as never;

    return { siteId, t };
};

const triage = (t: NonNullable<typeof current>, siteId: never, ruleId: string) =>
    t.run((ctx) => ctx.db.insert("finding_states", { actorId: "u1", anchor: ruleId, createdAt: ctx.now, organizationId: ORG, ruleId, siteId, status: "open", updatedAt: ctx.now }));

describe.each([
    ["shop-product-safety-question", productSafetyQuestion, "Kaffee A", "Kaffee Null"],
    ["shop-weee-number-missing", weeeNumberMissing, "Smartphone A", "Smartphone Null"],
] as const)("the triage of %s over two checks", (ruleId, rule, titleA, titleZero) => {
    const scanOf = (...pages: ReturnType<typeof productAt>[]): ShopScan => shop({ product: false, extraPages: pages });
    const a = () => productAt("/produkt/a", titleA);
    const zero = () => productAt("/produkt/0", titleZero);

    it("keeps the owner's state and does not make a second finding when a product page that sorts first is read in the later check", async () => {
        const { siteId, t } = await setup();
        const first = await finishRun(t, siteId, reportOf(rule, scanOf(a())), [START, PAGE_A]);

        expect(first?.findings).toMatchObject([{ key: ruleId, page: PAGE_A, ruleId }]);

        await triage(t, siteId, ruleId);

        const next = await finishRun(t, siteId, reportOf(rule, scanOf(zero(), a())), [START, PAGE_0, PAGE_A]);

        expect(next?.findings.map((finding) => finding.ruleId)).toEqual([ruleId]);
        expect(next?.findings[0]?.key).toBe(ruleId);
        expect(next?.diff?.fixed ?? []).toEqual([]);
        expect(await stateOf(t, siteId, ruleId)).toMatchObject({ anchor: ruleId, status: "open" });
        expect((await stateOf(t, siteId, ruleId))?.verifiedAt ?? undefined).toBeUndefined();
    });

    it("is not verified as fixed by a check that did not read the page it named", async () => {
        const { siteId, t } = await setup();
        await finishRun(t, siteId, reportOf(rule, scanOf(a())), [START, PAGE_A]);
        await triage(t, siteId, ruleId);

        // The check read no product page at all: the page the finding names was not read, so nothing is proven.
        const unread = await finishRun(t, siteId, reportOf(rule, scanOf()), [START], "links");

        expect(unread?.diff?.fixed ?? []).toEqual([]);
        expect(await stateOf(t, siteId, ruleId)).toMatchObject({ status: "open" });
        expect((await stateOf(t, siteId, ruleId))?.verifiedAt ?? undefined).toBeUndefined();
    });
});

describe("the triage of the WEEE finding over a check that read the page and found the number", () => {
    it("is verified as fixed when the page it named was read again and the registration number is now stated", async () => {
        const { siteId, t } = await setup();
        const device = () => productAt("/produkt/a", "Smartphone A");

        await finishRun(t, siteId, reportOf(weeeNumberMissing, shop({ extraPages: [device()], product: false })), [START, PAGE_A]);
        await triage(t, siteId, "shop-weee-number-missing");

        const read = await finishRun(t, siteId, reportOf(weeeNumberMissing, shop({ extraPages: [device()], imprintExtra: "WEEE-Reg.-Nr. DE 12345678", product: false })), [START, PAGE_A]);

        expect(read?.findings).toEqual([]);
        expect(read?.diff?.fixed).toHaveLength(1);
        expect(await stateOf(t, siteId, "shop-weee-number-missing")).toMatchObject({ status: "fixed", verifiedAt: expect.any(Number) });
    });
});
