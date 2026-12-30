import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DOWNGRADE_HISTORY_GRACE_DAYS } from "../../lunora/lib/billing";
import { downgradeKey, downgradeMail, isDowngrade, notifyDowngrade } from "../../lunora/lib/downgrade-notice";
import type { Mail } from "../../lunora/lib/send-once";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";

/** The one mail at the moment an organisation falls to a smaller plan: what it says is what `enforceEffective` did, and it is sent once. */

const ORG = "org_1";
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 1, 10);
const URL = "https://app.example/settings/data";

describe("which change is a downgrade", () => {
    it("is a change to a plan that costs less, and nothing else", () => {
        expect(isDowngrade("agency", "free")).toBe(true);
        expect(isDowngrade("agency", "pro")).toBe(true);
        expect(isDowngrade("pro", "free")).toBe(true);
        expect(isDowngrade("free", "pro")).toBe(false);
        expect(isDowngrade("pro", "pro")).toBe(false);
    });
});

describe("the mail", () => {
    const facts = { changedAt: T0, exportUrl: URL, from: "agency", loginsErased: 0, organizationName: "Muster GmbH", paused: 0, to: "free" };

    it("names the organisation, the old and the new plan, the paused sites and where to export", () => {
        const mail = downgradeMail(facts);

        expect(mail.subject).toBe("Muster GmbH: Plan auf Free gewechselt");
        expect(mail.text).toContain("Der Plan der Organisation Muster GmbH hat sich am 1. Dezember 2026 von Agency auf Free geändert.");
        expect(mail.text).toContain("Websites über dem Limit von Free (1) werden pausiert, nicht gelöscht.");
        expect(mail.text).toContain(`Einstellungen im Bereich „Daten“ exportieren:\n${URL}`);
    });

    it("gives the date the reports are deleted from: the change plus the grace days, only when the history gets shorter", () => {
        const text = downgradeMail(facts).text;

        expect(DOWNGRADE_HISTORY_GRACE_DAYS).toBe(30);
        expect(text).toContain("Berichte, die älter sind als 30 Tage, löschen wir ab dem 31. Dezember 2026");
        // Agency keeps 730 days, Pro 365: Agency to Pro shortens the history to the Pro plan's days.
        expect(downgradeMail({ ...facts, to: "pro" }).text).toContain("älter sind als 365 Tage");
        // Both plans keep the same history: nothing to say about reports.
        expect(downgradeMail({ ...facts, from: "free", to: "free" }).text).not.toContain("Berichte, die älter");
    });

    it("says the logins were erased only when some were, and counts the paused sites only when there were some", () => {
        expect(downgradeMail(facts).text).not.toContain("Login");
        expect(downgradeMail({ ...facts, loginsErased: 2, paused: 3 }).text).toContain("wurden beim Wechsel gelöscht, weil der Plan Free keine Logins enthält");
        expect(downgradeMail({ ...facts, paused: 3 }).text).toContain("dieses Mal betroffen: 3");
        expect(downgradeMail(facts).text).not.toContain("betroffen");
    });

    it("carries nothing of the customer's content beyond the organisation's name", () => {
        const { subject, text } = downgradeMail({ ...facts, loginsErased: 1, paused: 1 });

        expect(`${subject}\n${text}`).not.toMatch(/https?:\/\/(?!app\.example)/);
    });
});

describe("sending it", () => {
    const deps = (claimed: Set<string>, sent: Mail[]) => ({
        appUrl: "https://app.example",
        claim: async (key: string) => (claimed.has(key) ? false : Boolean(claimed.add(key))),
        recipients: async () => ({ emails: ["a@example.de", "b@example.de"], name: "Muster GmbH" }),
        release: async (key: string) => {
            claimed.delete(key);
        },
        send: async (mail: Mail & { to: string }) => {
            sent.push(mail);
        },
    });
    const facts = { changedAt: T0, from: "pro", loginsErased: 0, paused: 0, to: "free" };

    it("mails every owner and admin once, and the same change never twice", async () => {
        const claimed = new Set<string>();
        const sent: Mail[] = [];

        await expect(notifyDowngrade(deps(claimed, sent), ORG, facts)).resolves.toEqual({ sent: 2 });
        await expect(notifyDowngrade(deps(claimed, sent), ORG, facts)).resolves.toEqual({ sent: 0 });
        expect(sent).toHaveLength(2);
        expect(claimed).toEqual(new Set([downgradeKey(ORG, facts)]));
    });

    it("mails a later change of the same organisation again", async () => {
        const claimed = new Set<string>();
        const sent: Mail[] = [];

        await notifyDowngrade(deps(claimed, sent), ORG, facts);
        await notifyDowngrade(deps(claimed, sent), ORG, { ...facts, changedAt: T0 + 40 * DAY });

        expect(sent).toHaveLength(4);
    });

    it("mails nothing for a change that is no downgrade", async () => {
        const sent: Mail[] = [];

        await expect(notifyDowngrade(deps(new Set(), sent), ORG, { ...facts, from: "free", to: "pro" })).resolves.toEqual({ sent: 0 });
        expect(sent).toHaveLength(0);
    });

    it("gives the claim back when nothing went out, so the retry sends it", async () => {
        const claimed = new Set<string>();
        const failing = { ...deps(claimed, []), send: async () => Promise.reject(new Error("mail down")) };

        await expect(notifyDowngrade(failing, ORG, facts)).rejects.toThrow("mail down");
        expect(claimed.size).toBe(0);
    });
});

describe("the change that schedules it", () => {
    let current: ReturnType<typeof harness> | undefined;
    const harness = () => lunoraTest(schema, { shardKey: ORG }).withIdentity({ activeOrganizationId: ORG, orgRole: "owner", userId: "u1" });

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date(T0));
    });

    afterEach(() => {
        current?.close();
        current = undefined;
        vi.useRealTimers();
    });

    const jobs = (t: NonNullable<typeof current>) => t.scheduler.list().filter((job) => job.functionPath === "downgrade_notice:notify");
    const plan = async (t: NonNullable<typeof current>, id: string, asOf: number) => t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf, organizationId: ORG, plan: id }));

    it("schedules one notice with the facts of the change when the plan falls, and none when it rises or stays", async () => {
        const t = (current = harness());

        await plan(t, "agency", 1);
        await t.mutation(sites.create, { address: "eins.example.de", cadence: "weekly", language: "de" });
        await t.mutation(sites.create, { address: "zwei.example.de", cadence: "weekly", language: "de" });
        // A stored login on the first site: a plan without logins erases it at the change. A new site waits for its proof, paused: both run, as verified ones do.
        await t.run(async (ctx) => {
            const [first, second] = await ctx.db.query("sites").collect();

            await ctx.db.patch("sites", first!._id, { createdAt: 1, paused: false });
            await ctx.db.patch("sites", second!._id, { createdAt: 2, paused: false });

            await ctx.db.insert("site_logins", { createdBy: "u1", loginUrl: "https://eins.example.de/login", maskedUsername: "a***", organizationId: ORG, paths: [], sealed: "sealed", siteId: first!._id, successCheck: { kind: "selector", value: "#x" }, updatedAt: 1 });
        });

        expect(jobs(t)).toHaveLength(0);

        await plan(t, "free", 2);

        expect(jobs(t)).toHaveLength(1);
        expect(jobs(t)[0]?.args).toEqual({ changedAt: T0, from: "agency", loginsErased: 1, organizationId: ORG, paused: 1, to: "free" });

        // The same plan pushed again, and a later push of the same one, are no new change.
        await plan(t, "free", 3);
        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 4, organizationId: ORG, plan: "free" }));

        expect(jobs(t)).toHaveLength(1);

        await plan(t, "pro", 5);

        expect(jobs(t)).toHaveLength(1);
    });
});
