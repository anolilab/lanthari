import { afterEach, describe, expect, it, vi } from "vitest";

import * as activity from "../../lunora/activity";
import * as alertChannels from "../../lunora/alert-channels";
import * as apiAccess from "../../lunora/api-access";
import * as branding from "../../lunora/branding";
import * as changes from "../../lunora/changes";
import * as clientRecords from "../../lunora/client-records";
import * as clients from "../../lunora/clients";
import * as dev from "../../lunora/dev";
import * as findings from "../../lunora/findings";
import * as inventory from "../../lunora/inventory";
import { MANUAL_IDS } from "../../lunora/lib/manual-criteria";
import * as manualChecks from "../../lunora/manual-checks";
import * as referralLink from "../../lunora/referralLink";
import * as runs from "../../lunora/runs";
import * as saas from "../../lunora/saas/index";
import * as siteLogins from "../../lunora/site-logins";
import * as sites from "../../lunora/sites";
import * as statement from "../../lunora/statement";
import * as team from "../../lunora/team";
import { report } from "../support/report";
import { closeWorlds, HOST_A, HOST_B, identityOf, KEY_A, KEY_B, ORG, SHOT_ID, world } from "../support/rls-organization-world";
import type { Who, World } from "../support/rls-organization-world";

/**
 * What each public function of the per-organisation tables returns to the NARROWEST identity its guard lets in (stage 2 of the row-level
 * security rollout). A policy that is too tight does not fail: it returns an empty list, or a plan that falls back to Free. So every case seeds
 * a row in each table the function reads and asserts the CONTENT it gets back, as the narrowest role that may call it (a viewer for what a
 * viewer reads, a member for what a member operates, an admin for what an admin manages, a client, a share link, a token), and that a role
 * the guard refuses is still refused with the same error. The cases do not know which builder a function is on: they pass before the
 * functions move to the policy builders and must pass after, unchanged.
 */

// The paid plans are on sale: `referralLink.request` refuses before that.
vi.mock("cloudflare:workers", () => ({ env: { PAID_PLANS_ENABLED: "1", REFERRALS_ENABLED: "1" } }));

afterEach(closeWorlds);

const s = (value: string) => value as never;
const MANUAL_ID = [...MANUAL_IDS][0]!;

interface Case {
    /** The call, as the identity: the result is checked by `check`. */
    call: (as: World["t"], w: World) => Promise<unknown>;
    check: (result: any, w: World) => void | Promise<void>;
    /** Identities that are refused with `FORBIDDEN` (or `UNAUTHORIZED`), as before. */
    denied?: Who[];
    name: string;
    /** The narrowest identities the guard lets through. */
    as: Who | Who[];
    /** Verified afterwards, with the trusted reader. */
    after?: (w: World) => Promise<void>;
    plan?: string;
}


const CASES: Case[] = [
    // --- sites
    { as: "viewer", call: (t) => t.query(sites.list, {}), check: (r) => {
            expect(r.sites.map((row: { site: { name: string } }) => row.site.name).sort()).toEqual([HOST_A, HOST_B]);
            // The plan is read from the organisation's settings: a policy that hid them would show Free.
            expect(r.plan).toBe("agency");
            expect(r.sites.find((row: { site: { name: string } }) => row.site.name === HOST_A).pages).toBe(1);
            expect(r.sites.find((row: { site: { name: string } }) => row.site.name === HOST_A).site.clientName).toBe("Kunde A");
        }, denied: ["client"], name: "sites.list" },
    { as: ["viewer", "mcpRead", "apiRead"], call: (t, w) => t.query(sites.get, { siteId: s(w.siteA) }), check: (r, w) => {
            // It reads six tables: the site, its client's name, its pinned pages, the plan, the pages scanned for accessibility and the inventory.
            expect(String(r.site._id)).toBe(w.siteA);
            expect(r.site.clientName).toBe("Kunde A");
            expect(r.pages.map((page: { path: string }) => page.path)).toEqual(["/kontakt"]);
            expect(r.planLimits.sites).toBe(25);
            expect(r.a11yCoverage).toMatchObject({ scanned: 1 });
        }, denied: ["client"], name: "sites.get" },
    { as: "viewer", call: (t) => t.query(sites.checkAddress, { address: HOST_A }), check: (r) => expect(r).toMatchObject({ host: HOST_A, taken: true }), denied: ["client"], name: "sites.checkAddress" },
    {
        after: async (w) => expect((await w.t.run((ctx) => ctx.db.query("sites").collect())).map((row) => row.host)).toContain("neu.example.de"),
        as: "admin",
        call: (t) => t.mutation(sites.create, { address: "neu.example.de", cadence: "weekly", language: "de" }),
        check: (r) => expect(r).toBeDefined(),
        denied: ["member", "viewer", "client"],
        name: "sites.create",
    },
    {
        after: async (w) => expect((await w.t.run((ctx) => ctx.db.get("sites", s(w.siteA)))) ?? undefined).toMatchObject({ name: "Neuer Name" }),
        as: "admin",
        call: (t, w) => t.mutation(sites.update, { name: "Neuer Name", siteId: s(w.siteA) }),
        check: () => {},
        denied: ["member", "viewer", "client"],
        name: "sites.update",
    },
    {
        after: async (w) => expect((await w.t.run((ctx) => ctx.db.get("sites", s(w.siteA))))?.paused).toBe(true),
        as: "admin",
        call: (t, w) => t.mutation(sites.setPaused, { paused: true, siteId: s(w.siteA) }),
        check: () => {},
        denied: ["member", "viewer", "client"],
        name: "sites.setPaused",
    },
    {
        after: async (w) => {
            expect(await w.t.run((ctx) => ctx.db.get("sites", s(w.siteA)))).toBeNull();
            expect(await w.t.run((ctx) => ctx.db.query("alert_channels").collect())).toHaveLength(0);
            expect(await w.t.run((ctx) => ctx.db.query("site_logins").collect())).toHaveLength(0);
            expect(await w.t.run((ctx) => ctx.db.query("site_pages").collect())).toHaveLength(0);
        },
        as: "admin",
        call: (t, w) => t.mutation(sites.remove, { siteId: s(w.siteA) }),
        check: () => {},
        denied: ["member", "viewer", "client"],
        name: "sites.remove",
    },
    {
        after: async (w) => expect((await w.t.run((ctx) => ctx.db.query("site_pages").collect())).map((row) => row.path).sort()).toEqual(["/kontakt", "/preise"]),
        as: "admin",
        call: (t, w) => t.mutation(sites.addPage, { path: "/preise", siteId: s(w.siteA) }),
        check: () => {},
        denied: ["member", "viewer", "client"],
        name: "sites.addPage",
    },
    {
        after: async (w) => expect(await w.t.run((ctx) => ctx.db.query("site_pages").collect())).toHaveLength(0),
        as: "admin",
        call: (t, w) => t.mutation(sites.removePage, { pageId: s(w.page) }),
        check: () => {},
        denied: ["member", "viewer", "client"],
        name: "sites.removePage",
    },

    // --- runs
    { as: ["viewer", "mcpRead", "apiRead"], call: (t, w) => t.query(runs.list, { siteId: s(w.siteA) }), check: (r, w) => expect(r.map((row: { _id: string }) => String(row._id))).toEqual([w.runA]), denied: ["client"], name: "runs.list" },
    {
        as: ["viewer", "mcpRead", "apiRead"],
        call: (t, w) => t.query(runs.get, { runId: s(w.runA) }),
        check: (r) => expect(JSON.parse(r.report).findings).toHaveLength(1),
        denied: ["client"],
        name: "runs.get",
    },
    { as: ["member", "apiRead"], call: (t, w) => t.query(runs.exportReport, { runId: s(w.runA) }), check: (r) => expect(JSON.parse(r.json).findings).toHaveLength(1), denied: ["viewer", "mcpRead", "client"], name: "runs.exportReport" },
    { as: ["member", "apiRead"], call: (t, w) => t.query(runs.exportCsv, { runId: s(w.runA) }), check: (r) => expect(r.csv).toMatch(/a\.example\.de;Kunde A;;technical-security-headers-missing;technical;hoch;ignoriert;/), denied: ["viewer", "mcpRead", "client"], name: "runs.exportCsv" },
    { as: "viewer", call: (t, w) => t.query(runs.shotAccess, { id: SHOT_ID, runId: s(w.runA) }), check: (r) => expect(r).toContain(SHOT_ID), denied: ["mcpRead", "apiRead", "client"], name: "runs.shotAccess" },
    { as: "viewer", call: (t) => t.query(runs.budget, {}), check: (r) => expect(r).toMatchObject({ limit: 300, used: 3 }), denied: ["client"], name: "runs.budget" },
    {
        after: async (w) => expect(await w.t.run((ctx) => ctx.db.query("runs").collect())).toHaveLength(3),
        as: ["member", "mcpWrite", "apiRun"],
        call: (t, w) => t.mutation(runs.start, { siteId: s(w.siteA) }),
        check: (r) => expect(r).toBeDefined(),
        denied: ["viewer", "mcpRead", "apiRead", "client"],
        name: "runs.start",
    },
    {
        as: "share",
        call: (t) => t.query(runs.sharedReport, {}),
        check: (r) => {
            expect(r.siteName).toBe(HOST_A);
            expect(JSON.parse(r.report).findings).toHaveLength(1);
            expect(r.branding).toBeNull();
        },
        denied: ["owner", "client"],
        name: "runs.sharedReport",
    },
    { as: "share", call: (t) => t.query(runs.sharedShotAccess, { id: SHOT_ID }), check: (r) => expect(r).toContain(SHOT_ID), denied: ["owner", "client"], name: "runs.sharedShotAccess" },

    // --- findings
    { as: ["viewer", "mcpRead", "apiRead"], call: (t, w) => t.query(findings.list, { siteId: s(w.siteA) }), check: (r) => expect(r).toMatchObject([{ anchor: KEY_A, status: "ignored" }]), denied: ["client"], name: "findings.list" },
    {
        after: async (w) => expect((await w.t.run((ctx) => ctx.db.query("finding_states").collect())).map((row) => row.status).sort()).toEqual(["fixed", "ignored"]),
        as: ["member", "mcpWrite"],
        call: (t, w) => t.mutation(findings.setStatus, { anchor: KEY_B, siteId: s(w.siteB), status: "fixed" }),
        check: () => {},
        denied: ["viewer", "mcpRead", "apiRead", "client"],
        name: "findings.setStatus",
    },
    {
        after: async (w) => expect((await w.t.run((ctx) => ctx.db.query("finding_states").collect())).map((row) => row.status)).toEqual(["fixed"]),
        as: ["member", "mcpWrite"],
        call: (t, w) => t.mutation(findings.setStatusMany, { items: [{ anchor: KEY_A, siteId: s(w.siteA) }], status: "fixed" }),
        check: (r) => expect(r).toStrictEqual({ changed: 1 }),
        denied: ["viewer", "mcpRead", "client"],
        name: "findings.setStatusMany",
    },
    { as: ["viewer", "mcpRead", "apiRead"], call: (t) => t.query(findings.across, {}), check: (r) => expect(r.map((row: { anchor: string; clientName: string; status: string }) => [row.anchor, row.clientName, row.status])).toEqual([[KEY_A, "Kunde A", "ignored"], [KEY_B, "Kunde B", "open"]]), denied: ["client"], name: "findings.across" },
    { as: ["member", "apiRead"], call: (t) => t.query(findings.exportAcross, { locale: "de" }), check: (r) => expect(r.csv).toMatch(/b\.example\.de;Kunde B;;seo-title;technical;hoch;offen;/), denied: ["viewer", "mcpRead", "client"], name: "findings.exportAcross" },

    // --- activity, team
    { as: "viewer", call: (t) => t.query(activity.forOrganization, {}), check: (r) => expect(r.entries.map((entry: { action: string }) => entry.action)).toEqual(expect.arrayContaining(["site.created", "run.finished"])), denied: ["client", "apiRead"], name: "activity.forOrganization" },
    { as: "viewer", call: (t, w) => t.query(activity.forSite, { siteId: s(w.siteA) }), check: (r) => expect(r.map((entry: { action: string }) => entry.action)).toEqual(["run.finished", "site.created"]), denied: ["client"], name: "activity.forSite" },
    { as: "viewer", call: (t, w) => t.query(activity.forRun, { runId: s(w.runA) }), check: (r) => expect(r.summary).toMatchObject({ state: "complete" }), denied: ["client"], name: "activity.forRun" },
    { as: "admin", call: (t) => t.query(team.activity, {}), check: (r) => expect(r).toMatchObject([{ action: "support.impersonation_started", actorId: "u_support" }]), denied: ["member", "viewer", "client"], name: "team.activity" },

    // --- branding, plan-dependent reads
    { as: "viewer", call: (t) => t.query(branding.get, {}), check: (r) => expect(r).toMatchObject({ allowed: true }), denied: ["client"], name: "branding.get (the Agency plan is read from the organisation's settings)" },
    { as: "viewer", call: (t) => t.query(apiAccess.access, {}), check: (r) => expect(r).toStrictEqual({ allowed: true }), denied: ["client"], name: "api-access.access (the plan is read from the organisation's settings)" },
    {
        after: async (w) => expect((await w.t.run((ctx) => ctx.db.query("org_settings").first()))?.reportName).toBe("Studio Nord"),
        as: "admin",
        call: (t) => t.mutation(branding.set, { reportName: "Studio Nord" }),
        check: () => {},
        denied: ["member", "viewer", "client"],
        name: "branding.set",
    },

    // --- change watch
    { as: "viewer", call: (t, w) => t.query(changes.list, { siteId: s(w.siteA) }), check: (r) => expect(r).toMatchObject({ allowed: true, changes: [{ kind: "privacy" }], watched: { pages: 1, texts: 1 } }), denied: ["client"], name: "changes.list" },
    { as: "viewer", call: (t, w) => t.query(changes.settings, { siteId: s(w.siteA) }), check: (r) => expect(r).toMatchObject({ allowed: true }), denied: ["client"], name: "changes.settings" },
    { as: "viewer", call: (t, w) => t.query(changes.textDiff, { changeId: s(w.change) }), check: (r) => expect(r.parts.length).toBeGreaterThan(0), denied: ["client"], name: "changes.textDiff" },
    {
        after: async (w) => expect((await w.t.run((ctx) => ctx.db.get("sites", s(w.siteA))))?.changeWatch?.title).toBe(false),
        as: "admin",
        call: (t, w) => t.mutation(changes.setSettings, { canonical: true, ignore: [], imprint: "any", noindex: true, privacy: "any", siteId: s(w.siteA), status: true, title: false, tracking: true } as never),
        check: () => {},
        denied: ["member", "viewer", "client"],
        name: "changes.setSettings",
    },

    // --- inventory, manual checks, statement
    { as: "viewer", call: (t, w) => t.query(inventory.summary, { siteId: s(w.siteA) }), check: (r) => expect(r).toMatchObject({ known: 0, sections: [], truncated: false }), denied: ["client"], name: "inventory.summary" },
    { as: "viewer", call: (t, w) => t.query(inventory.list, { siteId: s(w.siteA) }), check: (r) => expect(r.rows.map((row: { url: string }) => row.url)).toEqual([`https://${HOST_A}/`]), denied: ["client"], name: "inventory.list" },
    { as: ["viewer", "mcpRead", "apiRead"], call: (t, w) => t.query(manualChecks.list, { siteId: s(w.siteA) }), check: (r) => expect(r.entries).toHaveLength(1), denied: ["client"], name: "manual-checks.list" },
    {
        after: async (w) => expect(await w.t.run((ctx) => ctx.db.query("manual_checks").collect())).toHaveLength(2),
        as: ["member"],
        call: (t, w) => t.mutation(manualChecks.record, { criterion: MANUAL_ID, result: "fail", siteId: s(w.siteA) }),
        check: (r) => expect(r).toStrictEqual({ result: "fail" }),
        denied: ["viewer", "mcpRead", "client"],
        name: "manual-checks.record",
    },
    { as: "member", call: (t, w) => t.query(statement.get, { siteId: s(w.siteA) }), check: (r) => expect(r.answers).toMatchObject({ contact: "a@example.de", serviceName: "Dienst" }), denied: ["viewer", "mcpRead", "apiRead", "client"], name: "statement.get" },
    {
        after: async (w) => expect((await w.t.run((ctx) => ctx.db.query("statement_answers").collect()))[0]).toMatchObject({ serviceName: "Neu" }),
        as: "member",
        call: (t, w) => t.mutation(statement.draft, { contact: "x@example.de", date: "2026-12-01", description: "d", serviceName: "Neu", siteId: s(w.siteA) }),
        check: () => {},
        denied: ["viewer", "mcpRead", "client"],
        name: "statement.draft",
    },

    // --- logins, alert channels
    { as: "admin", call: (t, w) => t.query(siteLogins.get, { siteId: s(w.siteA) }), check: (r) => expect(r.login).toMatchObject({ maskedUsername: "t***" }), denied: ["member", "viewer", "client"], name: "site-logins.get" },
    {
        after: async (w) => expect(await w.t.run((ctx) => ctx.db.query("site_logins").collect())).toHaveLength(0),
        as: "admin",
        call: (t, w) => t.mutation(siteLogins.remove, { siteId: s(w.siteA) }),
        check: () => {},
        denied: ["member", "viewer", "client"],
        name: "site-logins.remove",
    },
    { as: "admin", call: (t) => t.query(alertChannels.list, {}), check: (r) => expect(r).toMatchObject({ allowed: true, channels: [{ kind: "slack" }] }), denied: ["member", "viewer", "client"], name: "alert-channels.list" },
    {
        after: async (w) => expect((await w.t.run((ctx) => ctx.db.query("alert_channels").first()))?.disabledAt).toEqual(expect.any(Number)),
        as: "admin",
        call: (t, w) => t.mutation(alertChannels.setEnabled, { channelId: s(w.channel), enabled: false }),
        check: () => {},
        denied: ["member", "viewer", "client"],
        name: "alert-channels.setEnabled",
    },
    {
        after: async (w) => expect(await w.t.run((ctx) => ctx.db.query("alert_channels").collect())).toHaveLength(0),
        as: "admin",
        call: (t, w) => t.mutation(alertChannels.remove, { channelId: s(w.channel) }),
        check: () => {},
        denied: ["member", "viewer", "client"],
        name: "alert-channels.remove",
    },

    // --- clients (the agency's customers)
    { as: "admin", call: (t) => t.query(clientRecords.list, {}), check: (r) => expect(r.clients.map((row: { name: string }) => row.name).sort()).toEqual(["Kunde A", "Kunde B"]), denied: ["member", "viewer", "client"], name: "client-records.list" },
    { as: "admin", call: (t, w) => t.query(clientRecords.get, { clientId: s(w.clientA) }), check: (r) => expect(r).toMatchObject({ client: { name: "Kunde A" }, sites: [{ }] }), denied: ["member", "viewer", "client"], name: "client-records.get" },
    {
        after: async (w) => expect((await w.t.run((ctx) => ctx.db.query("clients").collect())).map((row) => row.name)).toContain("Kunde C"),
        as: "admin",
        call: (t) => t.mutation(clientRecords.create, { name: "Kunde C" }),
        check: (r) => expect(r).toBeDefined(),
        denied: ["member", "viewer", "client"],
        name: "client-records.create",
    },
    {
        after: async (w) => expect((await w.t.run((ctx) => ctx.db.get("clients", s(w.clientA))))?.name).toBe("Neu"),
        as: "admin",
        call: (t, w) => t.mutation(clientRecords.rename, { clientId: s(w.clientA), name: "Neu" }),
        check: () => {},
        denied: ["member", "viewer", "client"],
        name: "client-records.rename",
    },
    {
        after: async (w) => {
            expect(await w.t.run((ctx) => ctx.db.get("clients", s(w.clientA)))).toBeNull();
            expect((await w.t.run((ctx) => ctx.db.query("client_contacts").collect())).map((row) => row.userId)).toEqual(["c2"]);
        },
        as: "admin",
        call: (t, w) => t.mutation(clientRecords.remove, { clientId: s(w.clientA) }),
        check: () => {},
        denied: ["member", "viewer", "client"],
        name: "client-records.remove",
    },
    { as: "admin", call: (t) => t.query(clients.overview, {}), check: (r) => expect(r).toMatchObject({ allowed: true, contacts: [{ userId: "c1" }, { userId: "c2" }], invites: [{ email: "invitee@example.de" }] }), denied: ["member", "viewer", "client"], name: "clients.overview" },
    { as: "admin", call: (t, w) => t.query(clients.history, { clientId: s(w.clientA) }), check: (r) => expect(r).toMatchObject([{ action: "client.invited", actorId: "u_owner" }]), denied: ["member", "viewer", "client"], name: "clients.history" },
    {
        after: async (w) => expect((await w.t.run((ctx) => ctx.db.query("client_invites").collect())).map((row) => row.email).sort()).toEqual(["invitee@example.de", "neu@example.de"]),
        as: "admin",
        call: (t, w) => t.mutation(clients.invite, { clientId: s(w.clientB), email: "neu@example.de" }),
        check: () => {},
        denied: ["member", "viewer", "client"],
        name: "clients.invite",
    },
    {
        after: async (w) => expect(await w.t.run((ctx) => ctx.db.query("client_invites").collect())).toHaveLength(0),
        as: "admin",
        call: (t) => t.mutation(clients.cancelInvite, { email: "invitee@example.de" }),
        check: () => {},
        denied: ["member", "viewer", "client"],
        name: "clients.cancelInvite",
    },
    {
        after: async (w) => expect((await w.t.run((ctx) => ctx.db.query("client_contacts").collect())).map((row) => row.userId)).toEqual(["c2"]),
        as: "admin",
        call: (t, w) => t.mutation(clients.removeContact, { clientId: s(w.clientA), userId: "c1" }),
        check: (r) => expect(r).toEqual({ remaining: 0 }),
        denied: ["member", "viewer", "client"],
        name: "clients.removeContact",
    },

    // --- the client's own view
    { as: "client", call: (t) => t.query(clients.sites, {}), check: (r) => expect(r.sites.map((row: { name: string }) => row.name)).toEqual([HOST_A]), denied: ["owner", "share"], name: "clients.sites (own contacts, own sites, no other client's)" },
    { as: "client", call: (t, w) => t.query(clients.site, { siteId: s(w.siteA) }), check: (r) => expect(r.runs).toHaveLength(1), denied: ["owner"], name: "clients.site" },
    { as: "client", call: (t, w) => t.query(clients.run, { runId: s(w.runA) }), check: (r) => expect(r.report).toContain("technical-security-headers-missing"), denied: ["owner"], name: "clients.run" },
    { as: "client", call: (t, w) => t.query(clients.findings, { siteId: s(w.siteA) }), check: (r) => expect(r).toEqual([{ anchor: KEY_A, status: "ignored", verifiedAt: null }]), denied: ["owner"], name: "clients.findings" },
    { as: "client", call: (t, w) => t.query(clients.exportCsv, { runId: s(w.runA) }), check: (r) => expect(r.csv).toMatch(/a\.example\.de;;;technical-security-headers-missing;technical;hoch;ignoriert;/), denied: ["owner"], name: "clients.exportCsv" },

    // --- the kit's own pages
    { as: "viewer", call: (t) => t.query(saas.overview, {}), check: (r) => expect(r.projects.map((row: { name: string }) => row.name)).toEqual(["Projekt"]), denied: ["client"], name: "saas.overview" },
    {
        after: async (w) => expect((await w.t.run((ctx) => ctx.db.query("saas_projects").collect())).map((row) => row.slug).sort()).toEqual(["neu", "projekt"]),
        as: "admin",
        call: (t) => t.mutation(saas.createProject, { name: "Neu" }),
        check: (r) => expect(r).toBeDefined(),
        denied: ["member", "viewer", "client"],
        name: "saas.createProject",
    },
    {
        after: async (w) => expect((await w.t.run((ctx) => ctx.db.query("saas_projects").first()))?.archivedAt).toEqual(expect.any(Number)),
        as: "admin",
        call: (t, w) => t.mutation(saas.archiveProject, { projectId: s(w.project) }),
        check: () => {},
        denied: ["member", "viewer", "client"],
        name: "saas.archiveProject",
    },
    {
        after: async (w) => expect(await w.t.run((ctx) => ctx.db.query("saas_activity").collect())).not.toHaveLength(0),
        as: "admin",
        call: (t) => t.mutation(referralLink.request, {}),
        check: (r) => expect(r).toStrictEqual({ requested: true }),
        denied: ["member", "viewer", "client"],
        name: "referralLink.request (reads the sites to find the verified hosts)",
    },

    // --- development helpers (an owner, in development)
    {
        after: async (w) => expect(await w.t.run((ctx) => ctx.db.query("sites").collect())).toHaveLength(3),
        as: "admin",
        call: (t) => t.mutation(dev.seedDemo, { sites: [{ address: "https://demo.example.de", name: "Demo", reports: [], verified: true }] }),
        check: (r) => expect(r).toMatchObject({ created: 1 }),
        denied: ["member", "viewer", "client"],
        name: "dev.seedDemo",
    },
    {
        after: async (w) => expect((await w.t.run((ctx) => ctx.db.get("runs", s(w.runA))))?.finishedAt).toBeLessThan(Date.UTC(2026, 10, 30)),
        as: "admin",
        call: (t, w) => t.mutation(dev.ageRuns, { days: 40, siteId: s(w.siteA) }),
        check: () => {},
        denied: ["member", "viewer", "client"],
        name: "dev.ageRuns",
    },
    {
        after: async (w) => expect(await w.t.run((ctx) => ctx.db.get("sites", s(w.siteA)))).toMatchObject({ nextRunAt: expect.any(Number), scheduledJobId: expect.any(String) }),
        as: "admin",
        call: (t, w) => t.mutation(dev.runScheduledNow, { siteId: s(w.siteA) }),
        check: (r) => expect(r).toStrictEqual({ scheduled: true }),
        denied: ["member", "viewer", "client"],
        name: "dev.runScheduledNow",
    },
    {
        after: async (w) => expect((await w.t.run((ctx) => ctx.db.get("sites", s(w.siteA))))?.verification.state).toBe("verified"),
        as: "admin",
        // The seeded site is verified already: put it back to pending, so the call has something to do.
        call: async (t, w) => {
            await w.t.run((ctx) => ctx.db.patch("sites", s(w.siteA), { verification: { state: "pending", token: "t" } }));

            return t.mutation(dev.skipVerification, { siteId: s(w.siteA) });
        },
        check: (r) => expect(r).toStrictEqual({ state: "verified" }),
        denied: ["member", "viewer", "client"],
        name: "dev.skipVerification",
    },
    { as: "admin", call: (t, w) => t.mutation(dev.sendClientReportNow, { month: "2026-11", siteId: s(w.siteA) }), check: (r) => expect(r).toStrictEqual({ month: "2026-11" }), denied: ["member", "viewer", "client"], name: "dev.sendClientReportNow" },
];

const codeOf = async (call: () => Promise<unknown>): Promise<string | undefined> => {
    try {
        await call();

        return undefined;
    } catch (error) {
        return (error as { code?: string }).code ?? `other: ${String(error)}`;
    }
};

describe("a share link and the findings a report carries over from an earlier check", () => {
    it("shows a finding carried from an earlier run, read from that run's report", async () => {
        const w = await world();
        const later = await w.t.run(async (ctx) => {
            const at = Date.UTC(2026, 11, 7);
            const runId = await ctx.db.insert("runs", {
                counts: { high: 1, low: 0, medium: 0 },
                finishedAt: at + 1000,
                // The finding was seen by the earlier run (`w.runA`); this run did not read its page again and carries it.
                findings: [{ group: "technical", key: KEY_A, lastSeenAt: Date.UTC(2026, 10, 30), lastSeenRunId: w.runA as never, ruleId: "technical-security-headers-missing", severity: "high", title: "x" }],
                organizationId: ORG,
                pagesChecked: 3,
                siteId: s(w.siteA),
                siteVerified: true,
                startedAt: at,
                state: "complete",
                trigger: "schedule",
            });

            await ctx.db.insert("run_reports", { createdAt: 1, json: JSON.stringify(report({ findings: [] })), organizationId: ORG, runId, siteId: s(w.siteA) });

            return String(runId);
        });
        const shared = (await w.t.withIdentity({ activeOrganizationId: ORG, orgRole: "share", userId: `share:${later}` }).query(runs.sharedReport, {})) as { report: string };
        const carried = (JSON.parse(shared.report) as { findings: { carried?: unknown; observation: string }[] }).findings.filter((finding) => finding.carried !== undefined);

        // The observation is the earlier report's: with the report of that run hidden, only the thin copy the run kept (an empty observation) would come back.
        expect(carried).toHaveLength(1);
        expect(carried[0]!.observation).toContain(HOST_A);
    });

    it("each link reads its own run through the one row its policy lets it see (the filter on other runs is pinned in rls-organization-policies)", async () => {
        const w = await world();
        const asShare = (runId: string) => w.t.withIdentity({ activeOrganizationId: ORG, orgRole: "share", userId: `share:${runId}` });

        expect(await asShare(w.runA).query(runs.sharedShotAccess, { id: SHOT_ID })).toContain(w.runA);
        expect(await asShare(w.runB).query(runs.sharedShotAccess, { id: SHOT_ID })).toContain(w.runB);
    });
});

describe("the public functions of the per-organisation tables, as the narrowest identity their guard admits", () => {
    for (const entry of CASES) {
        for (const who of [entry.as].flat()) {
            it(`${entry.name} as ${who}`, async () => {
                const w = await world({ plan: entry.plan });
                const as = w.t.withIdentity(identityOf(who, w));
                const result = await entry.call(as, w);

                await entry.check(result, w);
                await entry.after?.(w);
            });
        }

        for (const who of entry.denied ?? []) {
            it(`${entry.name} is refused to ${who}`, async () => {
                const w = await world({ plan: entry.plan });
                const code = await codeOf(() => entry.call(w.t.withIdentity(identityOf(who, w)), w));

                // Refused by the function's own guard, before it reads a row: not an empty answer, not another error.
                expect(["FORBIDDEN", "UNAUTHORIZED"], `${who} got ${String(code)}`).toContain(code);
            });
        }
    }
});
