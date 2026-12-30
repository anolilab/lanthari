import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it } from "vitest";

import * as contactCaps from "../../lunora/contact-caps";
import * as publicCheckAdmin from "../../lunora/public-check-admin";
import * as referrals from "../../lunora/referrals";
import schema from "../../lunora/schema";
import * as trials from "../../lunora/trials";

/**
 * Every platform-admin procedure of the referral and trial modules, called as an organisation's owner and as nobody. Each row
 * names one procedure and the call that reaches its guard first: removing a guard makes its row, not the module, fail.
 */

const ROOT = "__root__";
const owner = { activeOrganizationId: "org_a", orgRole: "owner", userId: "u1" };

type Root = ReturnType<ReturnType<typeof lunoraTest>["withIdentity"]>;

const month = { month: "2026-12" };
const organization = { organizationId: "org_a" };

const calls: Record<string, { name: string; run: (t: Root) => Promise<unknown> }[]> = {
    referrals: [
        { name: "adminPartners", run: (t) => t.query(referrals.adminPartners, month) },
        { name: "adminNames", run: (t) => t.query(referrals.adminNames, { organizationIds: [] }) },
        { name: "adminMarkPaid", run: (t) => t.mutation(referrals.adminMarkPaid, { amountMinor: 2500, ...organization, paidAt: 1, reference: "ref" }) },
        { name: "adminBlock", run: (t) => t.mutation(referrals.adminBlock, { blocked: true, ...organization }) },
        { name: "adminReview", run: (t) => t.mutation(referrals.adminReview, { decision: "clear", referredId: "org_b" }) },
        { name: "adminScreen", run: (t) => t.action(referrals.adminScreen, { organizationIds: [] }) },
        { name: "adminExport", run: (t) => t.action(referrals.adminExport, month) },
        { name: "adminPayoutDetails", run: (t) => t.action(referrals.adminPayoutDetails, organization) },
    ],
    contactCaps: [
        { name: "adminCaps", run: (t) => t.query(contactCaps.adminCaps, { organizationIds: [] }) },
        { name: "adminSet", run: (t) => t.mutation(contactCaps.adminSet, { ...organization, perClient: 20, perOrganization: null }) },
    ],
    publicCheckAdmin: [
        { name: "adminRemoveHost", run: (t) => t.action(publicCheckAdmin.adminRemoveHost, { host: "beispiel.de" }) },
        { name: "adminBlockHost", run: (t) => t.action(publicCheckAdmin.adminBlockHost, { host: "beispiel.de" }) },
        { name: "adminRecent", run: (t) => t.action(publicCheckAdmin.adminRecent, { cursor: null }) },
        { name: "adminUnblockHost", run: (t) => t.action(publicCheckAdmin.adminUnblockHost, { host: "beispiel.de" }) },
    ],
    trials: [
        { name: "adminTrials", run: (t) => t.query(trials.adminTrials, { organizationIds: [] }) },
        { name: "adminEnd", run: (t) => t.mutation(trials.adminEnd, organization) },
        { name: "adminExtend", run: (t) => t.mutation(trials.adminExtend, { days: 1, ...organization }) },
    ],
};

const modules = { contactCaps, publicCheckAdmin, referrals, trials } as const;

let opened: { close: () => void }[] = [];

const root = () => {
    const t = lunoraTest(schema, { env: { DATA_ENCRYPTION_KEY: "k".repeat(40) }, shardKey: ROOT });

    opened.push(t);

    return t;
};

afterEach(() => {
    for (const t of opened) {
        t.close();
    }

    opened = [];
});

describe("the platform-admin procedures", () => {
    it("are all in the table: a new admin procedure without a row fails here", () => {
        for (const [module, exported] of Object.entries(modules)) {
            const admin = Object.keys(exported).filter((name) => /^admin[A-Z]/.test(name));

            expect(calls[module]?.map((entry) => entry.name).toSorted(), module).toEqual(admin.toSorted());
        }
    });

    const rows = Object.entries(calls).flatMap(([module, entries]) => entries.map((entry) => [`${module}.${entry.name}`, entry.run] as const));

    it.each(rows)("%s refuses an organisation's owner", async (_name, run) => {
        await expect(run(root().withIdentity(owner))).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it.each(rows)("%s refuses a caller who is not signed in", async (_name, run) => {
        await expect(run(root() as unknown as Root)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    });
});
