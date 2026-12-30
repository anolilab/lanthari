import { lunoraTest } from "@lunora/testing";

import { monthStart } from "../../lunora/lib/allowance";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import { report } from "./report";

/** A world for the tests of the policies of the per-organisation tables (stage 2): two clients, two websites, a finished check on each, and a row in every table the public functions read. */

export const ORG = "org_1";
export const HOST_A = "a.example.de";
export const HOST_B = "b.example.de";
export const KEY_A = `technical-security-headers-missing|https://${HOST_A}/`;
export const KEY_B = `seo-title|https://${HOST_B}/`;
export const SHOT_ID = "0123456789abcdef0123456789abcdef";

export const base = { activeOrganizationId: ORG };
export const WHO = {
    admin: { ...base, orgRole: "admin", userId: "u_admin" },
    apiRead: { ...base, apiClient: "key:k1", apiScopes: "read", orgRole: "member", userId: "apikey:k1" },
    apiRun: { ...base, apiClient: "key:k2", apiScopes: "read run", orgRole: "member", userId: "apikey:k2" },
    client: { ...base, orgRole: "client", userId: "c1" },
    clientB: { ...base, orgRole: "client", userId: "c2" },
    mcpRead: { ...base, mcpClient: "oauth:c1", mcpScopes: "lanthari:read", orgRole: "member", userId: "u_mcp" },
    mcpWrite: { ...base, mcpClient: "oauth:c2", mcpScopes: "lanthari:read lanthari:write", orgRole: "member", userId: "u_mcp_w" },
    member: { ...base, orgRole: "member", userId: "u_member" },
    owner: { ...base, orgRole: "owner", userId: "u_owner" },
    viewer: { ...base, orgRole: "viewer", userId: "u_viewer" },
} as const;

export type Who = keyof typeof WHO | "share";

let opened: { close: () => void }[] = [];

/** Closes every world made since the last call; a test file calls it from `afterEach`. */
export const closeWorlds = (): void => {
    for (const t of opened) {
        t.close();
    }

    opened = [];
};

export interface World {
    channel: string;
    change: string;
    clientA: string;
    clientB: string;
    page: string;
    project: string;
    runA: string;
    runB: string;
    siteA: string;
    siteB: string;
    t: ReturnType<typeof lunoraTest>;
}

/** An Agency organisation with two websites under two clients, each with a finished check, and a row in every table the public functions read. */
export const world = async (options: { env?: Record<string, string>; plan?: string } = {}): Promise<World> => {
    const t = lunoraTest(schema, { env: { WORKER_ENV: "development", ...options.env }, shardKey: ORG });

    opened.push(t);

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: options.plan ?? "agency" }));

    const ids = await t.run(async (ctx) => {
        const at = Date.UTC(2026, 10, 30);
        const clientA = await ctx.db.insert("clients", { createdAt: 1, name: "Kunde A", nameKey: "kunde a", organizationId: ORG });
        const clientB = await ctx.db.insert("clients", { createdAt: 1, name: "Kunde B", nameKey: "kunde b", organizationId: ORG });

        await ctx.db.insert("client_contacts", { clientId: clientA, createdAt: 1, organizationId: ORG, userId: "c1" });
        await ctx.db.insert("client_contacts", { clientId: clientB, createdAt: 1, organizationId: ORG, userId: "c2" });
        await ctx.db.insert("client_invites", { clientIds: [clientA], createdAt: 1, email: "invitee@example.de", expiresAt: Date.now() + 86_400_000 * 30, invitedBy: "u_owner", organizationId: ORG });

        const site = async (host: string, clientId: typeof clientA) =>
            ctx.db.insert("sites", {
                address: `https://${host}`,
                cadence: "weekly",
                clientId,
                createdAt: 1,
                createdBy: "u_owner",
                host,
                language: "de",
                minAlertSeverity: "low",
                name: host,
                organizationId: ORG,
                paused: false,
                recipients: [],
                verification: { state: "verified", token: "t" },
            });
        const siteA = await site(HOST_A, clientA);
        const siteB = await site(HOST_B, clientB);
        const run = async (siteId: typeof siteA, host: string, key: string, ruleId: string) => {
            const runId = await ctx.db.insert("runs", {
                counts: { high: 1, low: 0, medium: 0 },
                finishedAt: at + 1000,
                findings: [{ group: "technical", key, ruleId, severity: "high", title: "x" }],
                organizationId: ORG,
                pagesChecked: 3,
                siteId,
                siteVerified: true,
                startedAt: at,
                state: "complete",
                trigger: "manual",
            });

            await ctx.db.insert("run_reports", {
                createdAt: 1,
                json: JSON.stringify(report({ findings: [{ observation: `Header fehlen auf \`https://${host}/\``, ruleId, severity: "high" }] })),
                organizationId: ORG,
                runId,
                siteId,
            });

            return runId;
        };
        const runA = await run(siteA, HOST_A, KEY_A, "technical-security-headers-missing");
        const runB = await run(siteB, HOST_B, KEY_B, "seo-title");

        await ctx.db.insert("finding_states", { actorId: "u_owner", anchor: KEY_A, createdAt: 1, organizationId: ORG, ruleId: "technical-security-headers-missing", siteId: siteA, status: "ignored", updatedAt: 1 });
        await ctx.db.insert("manual_checks", { criterion: "2.1.2", organizationId: ORG, result: "pass", siteId: siteA, testedAt: at, testerId: "u_owner" });
        await ctx.db.insert("statement_answers", { contact: "a@example.de", date: "2026-11-30", description: "Test", organizationId: ORG, serviceName: "Dienst", siteId: siteA, updatedAt: 1 });
        await ctx.db.insert("check_allowance", { month: monthStart(Date.now()), organizationId: ORG, used: 3 });

        const channel = await ctx.db.insert("alert_channels", {
            createdAt: 1,
            createdBy: "u_owner",
            destination: "hooks.slack.com",
            failures: 0,
            hint: "…abcd",
            host: "hooks.slack.com",
            kind: "slack",
            organizationId: ORG,
            ref: "ref_1",
            sealed: "sealed",
            siteId: siteA,
        });
        const page = await ctx.db.insert("site_pages", { createdAt: 1, organizationId: ORG, path: "/kontakt", siteId: siteA });

        await ctx.db.insert("site_inventory", { firstSeenAt: at, key: "https://a.example.de/", lastAttemptedAt: at, lastCheckedAt: at, organizationId: ORG, section: "/", siteId: siteA, url: `https://${HOST_A}/` });
        await ctx.db.insert("page_facts", { canonical: [], firstSeenAt: at, format: 1, key: "https://a.example.de/", lastReadAt: at, organizationId: ORG, robots: [], siteId: siteA, status: [], title: [], url: `https://${HOST_A}/`, vendors: [] });
        await ctx.db.insert("legal_texts", { at, format: 1, kind: "privacy", lines: "eins\nzwei", organizationId: ORG, runId: runA, siteId: siteA, truncated: false, url: `https://${HOST_A}/datenschutz` });

        const change = await ctx.db.insert("page_changes", {
            added: ["zwei"],
            addedCount: 1,
            after: "",
            at,
            before: "",
            kind: "privacy",
            organizationId: ORG,
            removed: [],
            removedCount: 0,
            runId: runA,
            siteId: siteA,
            url: `https://${HOST_A}/datenschutz`,
        });

        await ctx.db.insert("site_logins", {
            createdBy: "u_owner",
            loginUrl: `https://${HOST_A}/login`,
            maskedUsername: "t***",
            organizationId: ORG,
            paths: ["/konto"],
            sealed: "sealed",
            siteId: siteA,
            successCheck: { kind: "url-prefix", value: `https://${HOST_A}/konto` },
            updatedAt: 1,
        });
        await ctx.db.insert("site_check_headers", { createdAt: 1, createdBy: "u_owner", organizationId: ORG, sealed: "sealed", siteId: siteA });

        await ctx.db.insert("site_a11y_pages", { failures: 0, isSample: true, key: "https://a.example.de/", lastAttemptedAt: at, lastScannedAt: at, organizationId: ORG, siteId: siteA, url: `https://${HOST_A}/` });
        await ctx.db.insert("site_links", { firstSeenAt: at, host: HOST_A, key: "https://a.example.de/x", lastAttemptedAt: at, lastCheckedAt: at, organizationId: ORG, pages: [], scope: "internal", siteId: siteA, state: "ok", url: `https://${HOST_A}/x` });
        await ctx.db.insert("client_reports", { claimedAt: at, month: "2026-11", organizationId: ORG, runId: runA, siteId: siteA });
        await ctx.db.insert("report_opt_outs", { createdAt: 1, organizationId: ORG, siteId: siteA, userId: "c1" });
        await ctx.db.insert("terms_acceptances", { acceptedAt: 1, companyName: "Studio", organizationId: ORG, termsVersion: "2026-01", userId: "u_owner" });
        await ctx.db.insert("terms_answers", { answer: "accepted", answeredAt: 1, organizationId: ORG, termsVersion: "2026-02", userId: "u_owner" });

        const project = await ctx.db.insert("saas_projects", { createdBy: "u_owner", name: "Projekt", organizationId: ORG, slug: "projekt" });

        await ctx.db.insert("saas_activity", { action: "site.created", actorId: "u_owner", createdAt: at, organizationId: ORG, subjectId: String(siteA), subjectType: "site" });
        await ctx.db.insert("saas_activity", { action: "run.finished", actorId: "u_owner", createdAt: at + 1, meta: { runId: String(runA) }, organizationId: ORG, subjectId: String(siteA), subjectType: "site" });
        await ctx.db.insert("saas_activity", { action: "client.invited", actorId: "u_owner", createdAt: at + 3, meta: { clientId: String(clientA) }, organizationId: ORG, subjectType: "client" });
        await ctx.db.insert("saas_activity", { action: "support.impersonation_started", actorId: "u_support", createdAt: at + 2, organizationId: ORG, subjectId: "u_member", subjectType: "member" });

        return {
            channel: String(channel),
            change: String(change),
            clientA: String(clientA),
            clientB: String(clientB),
            page: String(page),
            project: String(project),
            runA: String(runA),
            runB: String(runB),
            siteA: String(siteA),
            siteB: String(siteB),
        };
    });

    return { ...ids, t };
};

export const identityOf = (who: Who, w: World) => (who === "share" ? { ...base, orgRole: "share", userId: `share:${w.runA}` } : WHO[who]);

