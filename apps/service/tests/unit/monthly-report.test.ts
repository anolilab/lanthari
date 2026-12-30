import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as activity from "../../lunora/activity";
import * as branding from "../../lunora/branding";
import * as clientRecords from "../../lunora/client-records";
import * as clients from "../../lunora/clients";
import * as monthly from "../../lunora/monthly-report";
import * as privacy from "../../lunora/privacy";
import { clientReportMail } from "../../lunora/lib/client-report-mail";
import { monthWindow, nextReportAt } from "../../lunora/lib/report-schedule";
import { readToken } from "../../lunora/lib/share-token";
import { sign } from "../../lunora/lib/signing";
import { handleUnsubscribe, PURPOSE, REPORT_PURPOSE } from "../../lunora/lib/unsubscribe";
import * as runsModule from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import { callMonthlyDeliver, internal as internalRefs, mailControl, sentMail } from "../support/internal-shim";

/** The monthly client report: the scheduler, the claim, the content, the plan gates and the unsubscribe. */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const member = { ...owner, orgRole: "member", userId: "u2" };
const SECRET = "test-secret";
const NOV = "2026-11";
const DEC_FIRST = Date.UTC(2026, 11, 1, 6);

/** Better-auth's member roles (`organization:user`) and addresses (user to address), behind a stand-in for its adapter: the real one needs the Worker and its database. */
const auth = vi.hoisted(() => ({ emails: new Map<string, string>(), roles: new Map<string, string>() }));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("../../lunora/auth/index", () => {
    const tables = (): Record<string, Record<string, string>[]> => ({
        member: [...auth.roles].map(([key, role]) => ({ organizationId: key.split(":")[0]!, role, userId: key.split(":")[1]! })),
        user: [...auth.emails].map(([id, email]) => ({ email, id })),
    });
    const findMany = async ({ model, where }: { model: string; where: { field: string; operator?: string; value: string | string[] }[] }) =>
        tables()[model]!.filter((row) => where.every((clause) => (clause.operator === "in" ? clause.value.includes(row[clause.field]!) : row[clause.field] === clause.value)));
    const adapter = { findMany, findOne: async (query: Parameters<typeof findMany>[0]) => (await findMany(query))[0] ?? null };

    return { getAuth: () => ({ $context: Promise.resolve({ adapter }) }) };
});

const PATHS = [
    "activity:recordSystem",
    "mail:sendEmail",
    "monthly_report:claim",
    "monthly_report:deliver",
    "monthly_report:fire",
    "monthly_report:markSent",
    "monthly_report:release",
    "monthly_report:reportData",
    "monthly_report:resolveUnsubscribe",
    "monthly_report:unsubscribe",
    "runs:shareAllowed",
];

const harness = () =>
    lunoraTest(schema, {
        env: { APP_BASE_URL: "https://app.example", BETTER_AUTH_SECRET: SECRET },
        functions: Object.fromEntries(
            PATHS.map((path) => {
                const [namespace, name] = path.split(":") as [string, string];

                return [path, (internalRefs as unknown as Record<string, Record<string, unknown>>)[namespace]![name]];
            }),
        ) as never,
        shardKey: ORG,
    }).withIdentity(owner);

type Harness = ReturnType<typeof harness>;
let current: Harness | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T10:00:00Z"));
    sentMail.length = 0;
    mailControl.failNext = 0;
    auth.emails.clear();
    auth.roles.clear();
});

afterEach(() => {
    current?.close();
    current = undefined;
    vi.useRealTimers();
});

const finding = (key: string, severity: "high" | "low" | "medium", title: string) => ({ group: "technical", key, ruleId: key.split("|")[0]!, severity, title });
const FINDINGS = [
    finding("a|1", "high", "Header fehlen"),
    finding("b|1", "medium", "Kein Titel"),
    finding("c|1", "low", "Bild ohne Text"),
    finding("d|1", "low", "Zweite Kleinigkeit"),
    finding("e|1", "medium", "Kein Impressum"),
    finding("f|1", "high", "Cookie ohne Einwilligung"),
    finding("g|1", "low", "Dritte Kleinigkeit"),
];

/** An organisation on `plan` with a site that has the report on for `recipients`, and a finished check on `day` of `month`. */
const siteWith = async (options: { day?: number; month?: string; plan?: string; recipients?: string[]; runs?: { diff?: { fixed: string[]; new: string[]; noLongerApplies?: string[]; rulesChanged: boolean; unchanged: number }; findings?: typeof FINDINGS; rulesVersion?: number; startedAt: number }[] } = {}) => {
    const t = (current ??= harness());
    const plan = options.plan ?? "agency";

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan }));

    const host = `kunde${String(Math.random()).slice(2, 8)}.example.de`;
    const siteId = await t.mutation(sites.create, { address: host, cadence: plan === "free" ? "monthly" : "weekly", language: "de", name: "Kunde" });
    const startedAt = Date.UTC(2026, 10, options.day ?? 20, 9);

    await t.run(async (ctx) => {
        for (const run of options.runs ?? [{ findings: FINDINGS, startedAt }]) {
            const findings = run.findings ?? FINDINGS;
            const count = (severity: string) => findings.filter((entry) => entry.severity === severity).length;

            await ctx.db.insert("runs", {
                counts: { high: count("high"), low: count("low"), medium: count("medium") },
                ...(run.diff === undefined ? {} : { diff: run.diff }),
                findings,
                finishedAt: run.startedAt + 1000,
                organizationId: ORG,
                rulesVersion: run.rulesVersion ?? 3,
                siteId,
                siteVerified: true,
                startedAt: run.startedAt,
                state: "complete",
                trigger: "schedule",
            });
        }
    });

    if (options.recipients !== undefined) {
        await t.mutation(sites.update, { clientReport: { enabled: options.recipients.length > 0, recipients: options.recipients }, siteId });
    }

    return { siteId, t };
};

const siteDoc = async (t: Harness, siteId: Awaited<ReturnType<typeof siteWith>>["siteId"]) => (await t.query(sites.get, { siteId })).site;

describe("the scheduler", () => {
    it("starts a job for the next 1st at 07:00 Berlin when the report goes on, and cancels it when it goes off", async () => {
        const { siteId, t } = await siteWith({ recipients: ["kunde@example.de"] });
        const on = await siteDoc(t, siteId);

        expect(on.reportNextAt).toBe(DEC_FIRST);
        expect(typeof on.reportJobId).toBe("string");

        await t.mutation(sites.update, { clientReport: { enabled: false, recipients: ["kunde@example.de"] }, siteId });
        expect(await siteDoc(t, siteId)).toMatchObject({ reportJobId: null, reportNextAt: null });
    });

    it("sends on the 1st for the month before, for each site that is due, and schedules the month after", async () => {
        const due = await siteWith({ recipients: ["a@example.de"] });
        await siteWith({ recipients: ["b@example.de"] });
        const off = await siteWith({});

        vi.setSystemTime(DEC_FIRST + 60_000);
        await due.t.scheduler.advance(DEC_FIRST + 60_000 - Date.UTC(2026, 10, 30, 10));
        await due.t.scheduler.advance(1000);

        expect(sentMail.map((mail) => mail.to).sort()).toEqual(["a@example.de", "b@example.de"]);
        expect(sentMail.every((mail) => mail.subject === "Kunde: Monatsbericht November 2026")).toBe(true);
        expect((await siteDoc(due.t, due.siteId)).reportNextAt).toBe(nextReportAt(DEC_FIRST));
        expect((await siteDoc(due.t, off.siteId)).reportNextAt ?? null).toBeNull();
    });
});

describe("the claim", () => {
    it("a second delivery for the same site and month sends nothing", async () => {
        const { siteId, t } = await siteWith({ recipients: ["a@example.de", "b@example.de"] });
        const args = { month: NOV, organizationId: ORG, siteId };

        await expect(t.action(callMonthlyDeliver, args)).resolves.toEqual({ sent: 2 });
        await expect(t.action(callMonthlyDeliver, args)).resolves.toEqual({ sent: 0 });
        expect(sentMail).toHaveLength(2);

        const claimed = await t.run(async (ctx) => ctx.db.query("client_reports").collect());

        expect(claimed).toHaveLength(1);
        expect(claimed[0]).toMatchObject({ month: NOV, recipients: 2 });
        expect(typeof claimed[0]?.sentAt).toBe("number");
    });

    it("gives the claim back when the first mail fails, so the retry can send", async () => {
        const { siteId, t } = await siteWith({ recipients: ["a@example.de"] });
        const args = { month: NOV, organizationId: ORG, siteId };

        mailControl.failNext = 1;
        await expect(t.action(callMonthlyDeliver, args)).rejects.toThrow("the mail service is down");
        expect(sentMail).toHaveLength(0);
        expect(await t.run(async (ctx) => ctx.db.query("client_reports").collect())).toHaveLength(0);

        await expect(t.action(callMonthlyDeliver, args)).resolves.toEqual({ sent: 1 });
        expect(sentMail).toHaveLength(1);
    });

    it("sends nothing when the site had no finished check in the month, and says nothing about the month before", async () => {
        const { siteId, t } = await siteWith({ day: 20, recipients: ["a@example.de"], runs: [{ startedAt: Date.UTC(2026, 9, 31, 22) }, { startedAt: Date.UTC(2026, 11, 1, 0, 30) }] });

        await expect(t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId })).resolves.toEqual({ sent: 0 });
        expect(sentMail).toHaveLength(0);
        expect(await t.run(async (ctx) => ctx.db.query("client_reports").collect())).toHaveLength(0);
        expect(monthWindow(NOV).start).toBe(Date.UTC(2026, 9, 31, 23));
    });
});

describe("the content", () => {
    it("has the counts of the month's latest check and the five most serious open observations", async () => {
        const { siteId, t } = await siteWith({ recipients: ["a@example.de"] });

        await t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId });

        const text = sentMail[0]?.text ?? "";

        expect(text).toContain("Der Monatsbericht für Kunde, November 2026.");
        expect(text).toContain("2 Beobachtungen mit hohem, 2 mit mittlerem und 3 mit niedrigem Schweregrad");
        // Five of seven, most serious first: both high, both medium, then the first low in alphabetical order.
        const lines = text.split("\n").filter((line) => line.startsWith("- "));

        expect(lines).toEqual(["- Cookie ohne Einwilligung (hoch)", "- Header fehlen (hoch)", "- Kein Impressum (mittel)", "- Kein Titel (mittel)", "- Bild ohne Text (niedrig)"]);
        expect(text).not.toContain("Dritte Kleinigkeit");
    });

    it("leaves out what a person closed, and takes the latest check of the month", async () => {
        const first = Date.UTC(2026, 10, 3, 9);
        const last = Date.UTC(2026, 10, 25, 9);
        const { siteId, t } = await siteWith({ runs: [{ findings: FINDINGS, startedAt: first }, { findings: FINDINGS.slice(0, 2), startedAt: last }], recipients: ["a@example.de"] });

        await t.run(async (ctx) => {
            await ctx.db.insert("finding_states", { actorId: "u1", anchor: "a|1", createdAt: 1, organizationId: ORG, ruleId: "a", siteId, status: "ignored", updatedAt: 1 });
        });
        await t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId });

        const text = sentMail[0]?.text ?? "";

        expect(text).toContain("1 mit mittlerem");
        expect(text.split("\n").filter((line) => line.startsWith("- "))).toEqual(["- Kein Titel (mittel)"]);
    });

    it("says how many were fixed and how many are new since the previous report, and only when the rules did not change", async () => {
        const october = Date.UTC(2026, 9, 20, 9);
        const { siteId, t } = await siteWith({ runs: [{ findings: FINDINGS.slice(0, 3), startedAt: october }, { findings: [...FINDINGS.slice(1, 4), FINDINGS[5]!], startedAt: Date.UTC(2026, 10, 20, 9) }], recipients: ["a@example.de"] });

        // The previous report went out for October, made from the October run.
        await t.run(async (ctx) => {
            const run = await ctx.db.query("runs").withIndex("bySite", (q) => q.eq("siteId", siteId)).first();

            await ctx.db.insert("client_reports", { claimedAt: 1, month: "2026-10", organizationId: ORG, recipients: 1, runId: run!._id, sentAt: 2, siteId });
        });
        await t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId });
        expect(sentMail[0]?.text).toContain("Seit dem letzten Bericht: 1 Beobachtung ist nicht mehr zu sehen, 2 sind neu.");
    });

    it("does not count as fixed a finding that a check in between closed because its rule no longer applies", async () => {
        const closed = { fixed: [], new: [], noLongerApplies: ["a|1"], rulesChanged: false, unchanged: 2 };
        const { siteId, t } = await siteWith({
            recipients: ["a@example.de"],
            runs: [
                { findings: FINDINGS.slice(0, 3), startedAt: Date.UTC(2026, 9, 20, 9) },
                { diff: closed, findings: FINDINGS.slice(1, 3), startedAt: Date.UTC(2026, 10, 10, 9) },
                { findings: [...FINDINGS.slice(2, 3), FINDINGS[5]!], startedAt: Date.UTC(2026, 10, 20, 9) },
            ],
        });

        await t.run(async (ctx) => {
            const run = await ctx.db.query("runs").withIndex("bySite", (q) => q.eq("siteId", siteId)).first();

            await ctx.db.insert("client_reports", { claimedAt: 1, month: "2026-10", organizationId: ORG, recipients: 1, runId: run!._id, sentAt: 2, siteId });
        });
        await t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId });
        // Of a, b and c the last check shows only c: b is fixed, a was closed in between and is not; f is new.
        expect(sentMail[0]?.text).toContain("Seit dem letzten Bericht: 1 Beobachtung ist nicht mehr zu sehen, 1 ist neu.");
    });

    it("says the rules changed instead of giving numbers, and leaves the comparison out when there is no previous report", async () => {
        const changed = await siteWith({ runs: [{ findings: FINDINGS.slice(0, 3), rulesVersion: 2, startedAt: Date.UTC(2026, 9, 20, 9) }, { findings: FINDINGS, rulesVersion: 3, startedAt: Date.UTC(2026, 10, 20, 9) }], recipients: ["a@example.de"] });

        await changed.t.run(async (ctx) => {
            const run = await ctx.db.query("runs").withIndex("bySite", (q) => q.eq("siteId", changed.siteId)).first();

            await ctx.db.insert("client_reports", { claimedAt: 1, month: "2026-10", organizationId: ORG, recipients: 1, runId: run!._id, sentAt: 2, siteId: changed.siteId });
        });
        await changed.t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId: changed.siteId });
        expect(sentMail[0]?.text).toContain("Das Regelwerk hat sich seit dem letzten Bericht geändert");
        expect(sentMail[0]?.text).not.toContain("Seit dem letzten Bericht");
        changed.t.close();
        current = undefined;
        sentMail.length = 0;

        const first = await siteWith({ recipients: ["a@example.de"] });

        await first.t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId: first.siteId });
        expect(sentMail[0]?.text).not.toContain("letzten Bericht");
    });

    it("an Agency mail names the agency and carries a share link for 30 days; a Pro mail carries no link at all", async () => {
        const agency = await siteWith({ recipients: ["a@example.de"] });

        await agency.t.mutation(branding.set, { reportName: "Studio Nord" });
        await agency.t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId: agency.siteId });

        const text = sentMail[0]?.text ?? "";
        const link = /https:\/\/app\.example\/shared\/(\S+)/.exec(text);

        expect(text).toContain("Dieser Bericht kommt von Studio Nord.");
        expect(link).not.toBeNull();

        const claims = await readToken(SECRET, link![1]!, Date.now());

        expect(claims?.organizationId).toBe(ORG);
        expect(await readToken(SECRET, link![1]!, Date.now() + 31 * 24 * 3_600_000)).toBeUndefined();
        agency.t.close();
        current = undefined;
        sentMail.length = 0;

        const pro = await siteWith({ plan: "pro", recipients: ["a@example.de"] });

        await pro.t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId: pro.siteId });
        expect(sentMail).toHaveLength(1);
        expect(sentMail[0]?.text).not.toContain("/shared/");
        expect(sentMail[0]?.text).not.toContain("Dieser Bericht kommt von");
    });

    it("is written in the site's language, in both", () => {
        const input = { agencyName: null, change: undefined, counts: { high: 1, low: 0, medium: 0 }, locale: "en", month: NOV, open: [], reportUrl: undefined, siteName: "Shop", unsubscribeUrl: "https://app.example/u" } as const;

        expect(clientReportMail(input).subject).toBe("Shop: monthly report November 2026");
        expect(clientReportMail({ ...input, locale: "de" }).subject).toBe("Shop: Monatsbericht November 2026");
        expect(clientReportMail(input).text).toContain("No open observations are left.");
        expect(clientReportMail(input).text).toContain("Unsubscribe from this monthly report: https://app.example/u");
    });

    it("each recipient gets a link of their own, and the activity feed records how many were mailed", async () => {
        const { siteId, t } = await siteWith({ recipients: ["a@example.de", "b@example.de"] });

        await t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId });

        const links = sentMail.map((mail) => new URL(/https:\/\/app\.example\/unsubscribe\/report\?\S+/.exec(mail.text ?? "")![0]));

        expect(links.map((url) => url.searchParams.get("e")).sort()).toEqual(["a@example.de", "b@example.de"]);
        expect(new Set(links.map((url) => url.searchParams.get("sig"))).size).toBe(2);
        expect(sentMail[0]?.headers?.["List-Unsubscribe"]).toContain("/unsubscribe/report");

        const entries = (await t.query(activity.forOrganization, {})).entries.filter((entry) => entry.action === "report.mailed");

        expect(entries).toHaveLength(1);
        expect(entries[0]?.meta).toEqual({ month: NOV, recipients: 2 });
    });
});

/** A client with the given contacts (member roles and addresses as better-auth would hold them) and a site under it with the report on and no list of its own. */
const clientSite = async (contacts: { email: string; role?: string; userId: string }[], options: { recipients?: string[] } = {}) => {
    const { siteId, t } = await siteWith({});
    const clientId = await t.mutation(clientRecords.create, { name: "Kunde A" });

    await t.run(async (ctx) => {
        for (const { userId } of contacts) {
            await ctx.db.insert("client_contacts", { clientId, createdAt: 1, organizationId: ORG, userId });
        }
    });

    for (const { email, role, userId } of contacts) {
        auth.emails.set(userId, email);
        auth.roles.set(`${ORG}:${userId}`, role ?? "client");
    }

    await t.mutation(sites.update, { clientId, clientReport: { enabled: true, recipients: options.recipients ?? [] }, siteId });

    return { clientId, siteId, t };
};

const optOuts = async (t: Harness) => t.run(async (ctx) => ctx.db.query("report_opt_outs").collect());

/** The mail's own link, followed to the end: the route hands the address to the scheduler, which resolves the person and records it. */
const unsubscribeFromLink = async (t: Harness, siteId: Awaited<ReturnType<typeof siteWith>>["siteId"], email: string) => {
    await t.run((ctx) => ctx.runMutation(monthly.requestUnsubscribe, { email, organizationId: ORG, siteId: String(siteId) }));
    await t.scheduler.advance(1000);
};

describe("a client's contacts", () => {
    const TWO = [
        { email: "c1@example.de", userId: "c1" },
        { email: "c2@example.de", userId: "c2" },
    ];

    it("get the report when the website lists no addresses of its own, each with a link of their own", async () => {
        const { siteId, t } = await clientSite(TWO);

        await expect(t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId })).resolves.toEqual({ sent: 2 });
        expect(sentMail.map((mail) => mail.to).sort()).toEqual(["c1@example.de", "c2@example.de"]);

        const links = sentMail.map((mail) => new URL(/https:\/\/app\.example\/unsubscribe\/report\?\S+/.exec(mail.text ?? "")![0]).searchParams.get("e"));

        expect(links.sort()).toEqual(["c1@example.de", "c2@example.de"]);
        expect(JSON.stringify(await t.run(async (ctx) => ctx.db.query("client_reports").collect()))).not.toContain("example.de");
    });

    it("do not get it when the website lists addresses of its own: that list wins", async () => {
        const { siteId, t } = await clientSite(TWO, { recipients: ["own@example.de"] });

        await expect(t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId })).resolves.toEqual({ sent: 1 });
        expect(sentMail.map((mail) => mail.to)).toEqual(["own@example.de"]);
    });

    it("are skipped once they unsubscribed, the next month as well", async () => {
        const { siteId, t } = await clientSite(TWO);

        await expect(t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId })).resolves.toEqual({ sent: 2 });
        sentMail.length = 0;

        await unsubscribeFromLink(t, siteId, "c1@example.de");
        expect(await optOuts(t)).toMatchObject([{ siteId, userId: "c1" }]);

        await t.run(async (ctx) => {
            await ctx.db.insert("runs", {
                counts: { high: 0, low: 0, medium: 1 },
                findings: [FINDINGS[1]!],
                finishedAt: 1,
                organizationId: ORG,
                rulesVersion: 3,
                siteId,
                siteVerified: true,
                startedAt: Date.UTC(2026, 11, 10, 9),
                state: "complete",
                trigger: "schedule",
            });
        });
        await expect(t.action(callMonthlyDeliver, { month: "2026-12", organizationId: ORG, siteId })).resolves.toEqual({ sent: 1 });
        expect(sentMail.map((mail) => mail.to)).toEqual(["c2@example.de"]);
        expect(((await t.query(activity.forOrganization, {})).entries).filter((entry) => entry.action === "report.unsubscribed")).toHaveLength(1);

        // Unsubscribing twice changes nothing.
        await unsubscribeFromLink(t, siteId, "c1@example.de");
        expect(await optOuts(t)).toHaveLength(1);
    });

    it("all get it when a raised cap lets a client have more than 10, and opted-out ones do not use up slots", async () => {
        const many = Array.from({ length: 15 }, (_, index) => ({ email: `c${String(index).padStart(2, "0")}@example.de`, userId: `c${String(index).padStart(2, "0")}` }));
        const { siteId, t } = await clientSite(many);

        await t.run(async (ctx) => {
            // The first rows in index order are the ones that opted out, so a read that stops at 10 finds nobody left among them.
            for (const { userId } of many.slice(0, 5)) {
                await ctx.db.insert("report_opt_outs", { createdAt: 1, organizationId: ORG, siteId, userId });
            }
        });

        await expect(t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId })).resolves.toEqual({ sent: 10 });
        expect(sentMail.map((mail) => mail.to).sort()).toEqual(many.slice(5).map(({ email }) => email));

        // A retry of the same month sends nothing more.
        sentMail.length = 0;
        await expect(t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId })).resolves.toEqual({ sent: 0 });
    });

    it("all get it when a raised cap lets a client have 15 and none opted out", async () => {
        const many = Array.from({ length: 15 }, (_, index) => ({ email: `c${String(index).padStart(2, "0")}@example.de`, userId: `c${String(index).padStart(2, "0")}` }));
        const { siteId, t } = await clientSite(many);

        await expect(t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId })).resolves.toEqual({ sent: 15 });
        expect(sentMail.map((mail) => mail.to).sort()).toEqual(many.map(({ email }) => email));
    });

    it("are not mailed when the last own address unsubscribes: the report goes off, the agency chose those addresses", async () => {
        const { siteId, t } = await clientSite(TWO, { recipients: ["c1@example.de"] });

        await unsubscribeFromLink(t, siteId, "c1@example.de");
        expect(await siteDoc(t, siteId)).toMatchObject({ clientReport: { enabled: false, recipients: [] }, reportJobId: null, reportNextAt: null });
        await expect(t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId })).resolves.toEqual({ sent: 0 });
        expect(sentMail).toHaveLength(0);
        expect(((await t.query(activity.forOrganization, {})).entries).filter((entry) => entry.action === "report.unsubscribed")).toHaveLength(1);
    });

    it("keep the report on while an own address is left, and send it there", async () => {
        const { siteId, t } = await clientSite(TWO, { recipients: ["alias@example.de", "other@example.de"] });

        await unsubscribeFromLink(t, siteId, "alias@example.de");
        expect(await siteDoc(t, siteId)).toMatchObject({ clientReport: { enabled: true, recipients: ["other@example.de"] } });
        expect(typeof (await siteDoc(t, siteId)).reportJobId).toBe("string");
        await expect(t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId })).resolves.toEqual({ sent: 1 });
        expect(sentMail.map((mail) => mail.to)).toEqual(["other@example.de"]);
    });

    it("who hold another role than the client role are skipped", async () => {
        const { siteId, t } = await clientSite([
            { email: "c1@example.de", userId: "c1" },
            { email: "staff@example.de", role: "admin", userId: "c2" },
            { email: "both@example.de", role: "client,admin", userId: "c3" },
        ]);

        await expect(t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId })).resolves.toEqual({ sent: 1 });
        expect(sentMail.map((mail) => mail.to)).toEqual(["c1@example.de"]);
    });

    it("who left the organisation, or none at all, claim nothing: no mail and no report row", async () => {
        const left = await clientSite(TWO);

        auth.roles.clear();
        await expect(left.t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId: left.siteId })).resolves.toEqual({ sent: 0 });
        expect(await left.t.run(async (ctx) => ctx.db.query("client_reports").collect())).toHaveLength(0);
        left.t.close();
        current = undefined;

        const none = await clientSite([]);

        await expect(none.t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId: none.siteId })).resolves.toEqual({ sent: 0 });
        expect(await none.t.run(async (ctx) => ctx.db.query("client_reports").collect())).toHaveLength(0);
        expect(sentMail).toHaveLength(0);
    });

    it("are not a list for a website without a client: its own addresses only, and the report goes off once they are gone", async () => {
        const { siteId, t } = await siteWith({ recipients: ["a@example.de"] });

        await expect(t.mutation(sites.update, { clientReport: { enabled: true, recipients: [] }, siteId })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        await unsubscribeFromLink(t, siteId, "a@example.de");
        expect((await siteDoc(t, siteId)).clientReport).toEqual({ enabled: false, recipients: [] });
        await expect(t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId })).resolves.toEqual({ sent: 0 });
        expect(sentMail).toHaveLength(0);
        expect(await optOuts(t)).toHaveLength(0);
    });

    it("make the report possible without a list: a website under a client accepts it on and empty, one taken out of its client does not", async () => {
        const { siteId, t } = await clientSite(TWO);

        await t.mutation(sites.update, { clientReport: { enabled: true, recipients: [] }, siteId });
        await expect(t.mutation(sites.update, { clientId: null, clientReport: { enabled: true, recipients: [] }, siteId })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        // Only the client is sent: the stored report, on and empty, is what is checked.
        await expect(t.mutation(sites.update, { clientId: null, siteId })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        expect((await siteDoc(t, siteId)).clientId).not.toBeNull();
    });

    it("are for the Agency plan: on Pro the report is not saved on and empty, and nothing goes to them", async () => {
        const { siteId, t } = await clientSite(TWO);

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 2, organizationId: ORG, plan: "pro" }));
        await expect(t.mutation(sites.update, { clientReport: { enabled: true, recipients: [] }, siteId })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        await expect(t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId })).resolves.toEqual({ sent: 0 });
        expect(sentMail).toHaveLength(0);
        expect(await t.run(async (ctx) => ctx.db.query("client_reports").collect())).toHaveLength(0);
    });

    it("switch a website's report off when its client is deleted and the report had no list of its own", async () => {
        const { clientId, siteId, t } = await clientSite(TWO);
        const own = await t.mutation(sites.create, { address: "eigene.example.de", cadence: "weekly", language: "de", name: "Eigene" });

        await t.mutation(sites.update, { clientId, clientReport: { enabled: true, recipients: ["own@example.de"] }, siteId: own });
        expect(typeof (await siteDoc(t, siteId)).reportJobId).toBe("string");
        await t.mutation(clientRecords.remove, { clientId });
        expect(await siteDoc(t, siteId)).toMatchObject({ clientReport: { enabled: false, recipients: [] }, reportJobId: null, reportNextAt: null });
        expect(await siteDoc(t, own)).toMatchObject({ clientReport: { enabled: true, recipients: ["own@example.de"] } });
        expect(typeof (await siteDoc(t, own)).reportJobId).toBe("string");
    });

    describe("lose their opt-out", () => {
        it("with the person", async () => {
            const { siteId, t } = await clientSite(TWO);

            await unsubscribeFromLink(t, siteId, "c1@example.de");
            await unsubscribeFromLink(t, siteId, "c2@example.de");
            expect(await optOuts(t)).toHaveLength(2);
            await t.run((ctx) => ctx.runMutation(clients.clear, { organizationId: ORG, removed: false, userId: "c1" }));
            expect(await optOuts(t)).toMatchObject([{ userId: "c2" }]);
        });

        it("with the website", async () => {
            const { siteId, t } = await clientSite(TWO);

            await unsubscribeFromLink(t, siteId, "c1@example.de");
            expect(await optOuts(t)).toHaveLength(1);
            await t.run((ctx) => ctx.runMutation(runsModule.eraseSiteRuns, { organizationId: ORG, siteId }));
            expect(await optOuts(t)).toHaveLength(0);
        });

        it("with the organisation", async () => {
            const { siteId, t } = await clientSite(TWO);

            await unsubscribeFromLink(t, siteId, "c1@example.de");
            expect(await optOuts(t)).toHaveLength(1);
            await t.run((ctx) => ctx.runMutation(privacy.eraseOrganization, { organizationId: ORG }));
            expect(await optOuts(t)).toHaveLength(0);
        });
    });
});

describe("the setting", () => {
    it("can be saved off and empty on the Free plan, and nothing else can; at most 10 plain addresses", async () => {
        const free = await siteWith({ plan: "free" });

        await free.t.mutation(sites.update, { clientReport: { enabled: false, recipients: [] }, siteId: free.siteId });
        await expect(free.t.mutation(sites.update, { clientReport: { enabled: true, recipients: ["a@example.de"] }, siteId: free.siteId })).rejects.toMatchObject({ code: "PLAN_LIMIT" });
        await expect(free.t.mutation(sites.update, { clientReport: { enabled: false, recipients: ["a@example.de"] }, siteId: free.siteId })).rejects.toMatchObject({ code: "PLAN_LIMIT" });
        free.t.close();
        current = undefined;

        const pro = await siteWith({ plan: "pro" });
        const many = Array.from({ length: 11 }, (_, index) => `p${index}@example.de`);

        await expect(pro.t.mutation(sites.update, { clientReport: { enabled: true, recipients: many }, siteId: pro.siteId })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        await expect(pro.t.mutation(sites.update, { clientReport: { enabled: true, recipients: ["kein-mail"] }, siteId: pro.siteId })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        await expect(pro.t.mutation(sites.update, { clientReport: { enabled: true, recipients: [] }, siteId: pro.siteId })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        await pro.t.mutation(sites.update, { clientReport: { enabled: true, recipients: many.slice(0, 10) }, siteId: pro.siteId });
        expect((await siteDoc(pro.t, pro.siteId)).clientReport?.recipients).toHaveLength(10);
    });

    it("is for owners and admins", async () => {
        const { siteId, t } = await siteWith({ plan: "pro" });

        await expect(t.withIdentity(member).mutation(sites.update, { clientReport: { enabled: true, recipients: ["a@example.de"] }, siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("a downgrade stops the mail without touching the list, and an upgrade brings it back", async () => {
        const { siteId, t } = await siteWith({ recipients: ["a@example.de"] });

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 2, organizationId: ORG, plan: "free" }));
        await expect(t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId })).resolves.toEqual({ sent: 0 });
        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 3, organizationId: ORG, plan: "pro" }));
        await expect(t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId })).resolves.toEqual({ sent: 1 });
    });

    it("removing the site cancels its job and its claims go with it", async () => {
        const { siteId, t } = await siteWith({ recipients: ["a@example.de"] });

        await t.action(callMonthlyDeliver, { month: NOV, organizationId: ORG, siteId });
        await t.mutation(sites.remove, { siteId });
        await t.run((ctx) => ctx.runMutation(runsModule.eraseSiteRuns, { organizationId: ORG, siteId }));
        expect(await t.run(async (ctx) => ctx.db.query("client_reports").collect())).toHaveLength(0);
    });
});

describe("unsubscribing", () => {
    const link = async (purpose: string, email = "a@example.de"): Promise<string> => {
        const sig = await sign(SECRET, purpose, ORG, "site1", email);

        return `https://app.example/unsubscribe/report?${new URLSearchParams({ e: email, l: "de", o: ORG, s: "site1", sig })}`;
    };

    it("a link signed for the report removes the address from that list; a link signed for alerts does not, and the reverse", async () => {
        const remove = vi.fn(async () => true);
        const post = async (url: string, purpose?: string) =>
            handleUnsubscribe(new Request(url, { body: new URL(url).searchParams.toString(), headers: { "content-type": "application/x-www-form-urlencoded" }, method: "POST" }), { ...(purpose === undefined ? {} : { purpose }), remove, secret: SECRET });

        expect((await post(await link(REPORT_PURPOSE), REPORT_PURPOSE)).status).toBe(200);
        expect(remove).toHaveBeenCalledWith(ORG, "site1", "a@example.de");
        remove.mockClear();
        expect((await post(await link(PURPOSE), REPORT_PURPOSE)).status).toBe(400);
        expect((await post(await link(REPORT_PURPOSE))).status).toBe(400);
        expect(remove).not.toHaveBeenCalled();
    });

    it("removes only that address from the site's report list, and keeps the alert recipients", async () => {
        const { siteId, t } = await siteWith({ recipients: ["a@example.de", "b@example.de"] });

        await t.mutation(sites.update, { recipients: ["alert@example.de"], siteId });
        await t.run((ctx) => ctx.runMutation(monthly.unsubscribe, { email: "a@example.de", organizationId: ORG, siteId }));
        expect((await siteDoc(t, siteId)).clientReport).toEqual({ enabled: true, recipients: ["b@example.de"] });
        expect((await siteDoc(t, siteId)).recipients).toEqual(["alert@example.de"]);
    });
});
