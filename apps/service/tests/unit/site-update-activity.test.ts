import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";

/*
 * What one save of a site's settings records: each setting that has an activity of its own (the BFSG answer, the legal area, the
 * statement about the EU) records that one, and only when it changed; `site.updated` lists the other fields that changed, in the order
 * the form sends them, and is also written by a save that changed nothing. (Rows of one save share a time, so their order is not asserted.)
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };

const harness = (flag?: "1") => lunoraTest(schema, { env: { ...(flag === undefined ? {} : { LEGAL_AREA_ENABLED: flag }) }, shardKey: ORG }).withIdentity(owner);

type Harness = ReturnType<typeof harness>;
let current: Harness | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T10:00:00Z"));
});

afterEach(() => {
    current?.close();
    current = undefined;
    vi.useRealTimers();
});

const siteOn = async (t: Harness) => {
    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

    return t.mutation(sites.create, { address: "kunde.example.de", cadence: "weekly", language: "de" });
};

/** The site activities after its creation, by action, as `action` and the entry's own detail. */
const recorded = async (t: Harness) => {
    const rows = await t.run((ctx) => ctx.db.query("saas_activity").collect());

    return rows
        .filter((row) => row.action.startsWith("site.") && row.action !== "site.created")
        .map((row) => [row.action, row.meta] as const)
        .toSorted((a, b) => a[0].localeCompare(b[0]));
};

describe("a save of a site's settings", () => {
    it("records the BFSG answer, the area and the EU statement each once, and the other fields once", async () => {
        const t = (current = harness("1"));
        const siteId = await siteOn(t);

        await t.mutation(sites.update, {
            bfsgScope: "applies",
            cadence: "daily",
            euTarget: true,
            legalArea: "ch",
            minAlertSeverity: "low",
            name: "Kunde",
            siteId,
        });

        expect(await recorded(t)).toStrictEqual([
            ["site.bfsg_scope_changed", { from: "unknown", to: "applies" }],
            ["site.eu_target_changed", { from: "false", to: "true" }],
            ["site.legal_area_changed", { from: "de", to: "ch" }],
            ["site.updated", { fields: ["cadence", "name", "minAlertSeverity"] }],
        ]);
    });

    it("records no site.updated for a save that changed only fields with an activity of their own", async () => {
        const t = (current = harness("1"));
        const siteId = await siteOn(t);

        await t.mutation(sites.update, { legalArea: "at", siteId });

        expect((await recorded(t)).map(([action]) => action)).toStrictEqual(["site.legal_area_changed"]);
    });

    it("records site.updated with no field for a save that changed nothing, with each own-activity setting unchanged", async () => {
        const t = (current = harness("1"));
        const siteId = await siteOn(t);

        await t.mutation(sites.update, { bfsgScope: "unknown", euTarget: false, legalArea: "de", siteId });

        expect(await recorded(t)).toStrictEqual([["site.updated", { fields: [] }]]);
    });

    it("refuses the area while the switch is off before it looks at the EU statement, and the statement for any area but Switzerland", async () => {
        const off = (current = harness());
        const offSite = await siteOn(off);

        await expect(off.mutation(sites.update, { euTarget: true, legalArea: "ch", siteId: offSite })).rejects.toMatchObject({
            message: "the legal area cannot be set yet",
        });
        off.close();

        const t = (current = harness("1"));
        const siteId = await siteOn(t);

        await expect(t.mutation(sites.update, { euTarget: true, siteId })).rejects.toMatchObject({ message: "the statement about the EU cannot be set yet" });
        await expect(t.mutation(sites.update, { euTarget: true, legalArea: "at", siteId })).rejects.toMatchObject({
            message: "the statement about the EU cannot be set yet",
        });
        // Said in the same save as the area, it is judged by the area the save sets.
        await t.mutation(sites.update, { euTarget: true, legalArea: "ch", siteId });
        // A site that already is Swiss takes it on its own; a statement that does not change is no entry.
        await t.mutation(sites.update, { euTarget: true, siteId });

        expect((await recorded(t)).map(([action]) => action)).toStrictEqual(["site.eu_target_changed", "site.legal_area_changed", "site.updated"]);
    });

    it("stores legal page addresses as same-site paths and refuses another host", async () => {
        const t = (current = harness());
        const siteId = await siteOn(t);

        await t.mutation(sites.update, {
            legalPageUrls: { imprint: "https://www.kunde.example.de/impressum?stand=1", privacy: "/datenschutz" },
            siteId,
        });

        expect((await t.run((ctx) => ctx.db.get("sites", siteId)))?.legalPageUrls).toStrictEqual({
            imprint: "/impressum?stand=1",
            privacy: "/datenschutz",
        });

        await expect(t.mutation(sites.update, { legalPageUrls: { privacy: "https://other.test/datenschutz" }, siteId })).rejects.toMatchObject({
            message: "legalPageUrls.privacy: the page must be an address on this site",
        });
        await expect(t.mutation(sites.update, { legalPageUrls: { imprint: "https://www.kunde.example.de//impressum" }, siteId })).rejects.toMatchObject({
            message: "legalPageUrls.imprint: the page must be an address on this site",
        });
        // An empty string clears one key and keeps the other.
        await t.mutation(sites.update, { legalPageUrls: { imprint: "" }, siteId });

        expect((await t.run((ctx) => ctx.db.get("sites", siteId)))?.legalPageUrls).toStrictEqual({ privacy: "/datenschutz" });
    });
});
