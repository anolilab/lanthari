/**
 * The export of an organisation's own data as one JSON file ("Meine Eingaben exportieren"): what the organisation entered, and what
 * the service made for it, except what `lib/data-export-scope.ts` lists as left out. Part of every plan; owners and admins only
 * (`data.export`), and never an MCP client or an API key. A few runs per hour per organisation, and each run is one line of the
 * organisation's activity log.
 *
 * The file is read from the organisation's own shard only (every table here is sharded by `organizationId`, and each read goes through
 * an index that starts with it). The team is better-auth's, read for this organisation alone. Every table names the columns it exports;
 * a row is never spread into the file, so a column added later stays out until someone decides. Reads are capped, and a cut table is
 * named in `truncated` instead of being cut silently.
 */
import { LunoraError } from "@lunora/errors";

import { internal } from "#lunora/_generated/internal.js";
import { action, v } from "#lunora/_generated/server.js";

import { requireAction } from "./authz.js";
import { FEED } from "./lib/activity-feed.js";
import { NOT_EXPORTED } from "./lib/data-export-scope.js";
import type { TokenAdapter } from "./lib/token-rows.js";
import { readWhereIn } from "./lib/token-rows.js";
import { rateLimitedError } from "./lib/refusal.js";
import { rlsInternalMutation, rlsInternalQuery } from "./policies/index.js";
import { actionRateLimiter } from "./ratelimit/index.js";
import { recordActivity } from "./saas/index.js";
import { statementTextFor } from "./statement.js";

/** A few per hour for one organisation: the bucket is keyed by the organisation, not the person, so two admins share it. */
const EXPORT_LIMITS = { export: { kind: "token bucket", period: 3_600_000, rate: 5 } } as const;

/** The most rows of one table in the file; a table with more is cut and named in `truncated`. */
const ROW_CAP = 10_000;
/** The stored texts of a website's pages are up to 64 KB each, so fewer of them. */
const TEXT_CAP = 300;
const TEAM_CAP = 500;

const FORMAT = "lanthari-organization-export";
const FORMAT_VERSION = 1;

/** The named columns of a row, and nothing else. */
const pick = <Row extends object, Key extends keyof Row>(row: Row, keys: readonly Key[]): Record<string, unknown> => {
    const out: Record<string, unknown> = {};

    for (const key of keys) {
        if (row[key] !== undefined) {
            out[key as string] = row[key];
        }
    }

    return out;
};

/** The row's id and its named columns. */
const own = <Row extends { _id: unknown }, Key extends Exclude<keyof Row, "_id">>(row: Row, keys: readonly Key[]): Record<string, unknown> => ({ id: String(row._id), ...pick(row, keys) });

interface Cut {
    rows: Record<string, unknown>[];
    table: string;
    truncated: boolean;
}

const cut = <Row extends { _id: unknown }, Key extends Exclude<keyof Row, "_id">>(table: string, rows: readonly Row[], cap: number, keys: readonly Key[]): Cut => ({
    rows: rows.slice(0, cap).map((row) => own(row, keys)),
    table,
    truncated: rows.length > cap,
});

/** What the small tables hold: settings, websites, clients, recipients, channels, states, manual results, answers, the terms row. */
export const collectCore = rlsInternalQuery.input({ organizationId: v.string() }).query(async ({ args: { organizationId }, ctx }) => {
    if (ctx.shardKey !== organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }

    const [settings, sites, channels, allowance, contacts, invites, reports, clients, states, manual, optOuts, answers, terms, termsAnswers, pages] = await Promise.all([
        ctx.db
            .query("org_settings")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .first(),
        ctx.db
            .query("sites")
            .withIndex("byOrgHost", (q) => q.eq("organizationId", organizationId))
            .take(ROW_CAP + 1),
        ctx.db
            .query("alert_channels")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .take(ROW_CAP + 1),
        ctx.db
            .query("check_allowance")
            .withIndex("byOrgMonth", (q) => q.eq("organizationId", organizationId))
            .take(ROW_CAP + 1),
        ctx.db
            .query("client_contacts")
            .withIndex("byOrgUser", (q) => q.eq("organizationId", organizationId))
            .take(ROW_CAP + 1),
        ctx.db
            .query("client_invites")
            .withIndex("byOrgEmail", (q) => q.eq("organizationId", organizationId))
            .take(ROW_CAP + 1),
        ctx.db
            .query("client_reports")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .take(ROW_CAP + 1),
        ctx.db
            .query("clients")
            .withIndex("byOrgNameKey", (q) => q.eq("organizationId", organizationId))
            .take(ROW_CAP + 1),
        ctx.db
            .query("finding_states")
            .withIndex("byOrgAssignee", (q) => q.eq("organizationId", organizationId))
            .take(ROW_CAP + 1),
        ctx.db
            .query("manual_checks")
            .withIndex("byOrgTester", (q) => q.eq("organizationId", organizationId))
            .take(ROW_CAP + 1),
        ctx.db
            .query("report_opt_outs")
            .withIndex("byOrgUser", (q) => q.eq("organizationId", organizationId))
            .take(ROW_CAP + 1),
        ctx.db
            .query("statement_answers")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .take(ROW_CAP + 1),
        ctx.db
            .query("terms_acceptances")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .take(ROW_CAP + 1),
        ctx.db
            .query("terms_answers")
            .withIndex("byOrgVersion", (q) => q.eq("organizationId", organizationId))
            .take(ROW_CAP + 1),
        ctx.db
            .query("site_pages")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .take(ROW_CAP + 1),
    ]);

    const siteRows = sites.slice(0, ROW_CAP).map((site) => ({
        ...own(site, ["address", "archivedAt", "bfsgScope", "cadence", "changeWatch", "clientId", "clientReport", "crawlerVisit", "createdAt", "createdBy", "euTarget", "host", "issueTarget", "language", "lastRun", "legalArea", "legalPageUrls", "linkCount", "minAlertSeverity", "name", "nextRunAt", "pageList", "pauseReason", "paused", "recipients", "reportNextAt", "resultMail"]),
        // The state of the proof of ownership, never its token.
        verification: pick(site.verification, ["checkedAt", "failure", "method", "state", "verifiedAt"]),
    }));

    // The statement drafts are built on the shard from the answers and the latest check, so they are read here, per website.
    const statementDrafts: { siteId: string; text: string }[] = [];

    for (const site of sites.slice(0, ROW_CAP)) {
        const text = await statementTextFor(ctx, site, organizationId);

        if (text !== undefined) {
            statementDrafts.push({ siteId: String(site._id), text });
        }
    }

    const tables: Cut[] = [
        { rows: siteRows, table: "sites", truncated: sites.length > ROW_CAP },
        // The address of a channel is sealed and is a secret for most kinds, so only its kind, host and last characters leave.
        cut("alert_channels", channels, ROW_CAP, ["createdAt", "createdBy", "disabledAt", "failures", "hint", "host", "kind", "lastAt", "lastStatus", "siteId"]),
        cut("check_allowance", allowance, ROW_CAP, ["month", "used"]),
        cut("client_contacts", contacts, ROW_CAP, ["clientId", "createdAt", "userId"]),
        cut("client_invites", invites, ROW_CAP, ["clientIds", "createdAt", "email", "expiresAt", "invitedBy"]),
        cut("client_reports", reports, ROW_CAP, ["claimedAt", "month", "recipients", "runId", "sentAt", "siteId"]),
        cut("clients", clients, ROW_CAP, ["createdAt", "name"]),
        cut("finding_states", states, ROW_CAP, ["actorId", "anchor", "assigneeId", "createdAt", "lastSeenRunId", "note", "reopenedAt", "ruleId", "siteId", "status", "updatedAt", "verifiedAt"]),
        cut("manual_checks", manual, ROW_CAP, ["criterion", "note", "pagePath", "result", "siteId", "testedAt", "testerId"]),
        cut("report_opt_outs", optOuts, ROW_CAP, ["createdAt", "siteId", "userId"]),
        cut("site_pages", pages, ROW_CAP, ["createdAt", "path", "siteId"]),
        cut("statement_answers", answers, ROW_CAP, ["contact", "date", "description", "serviceName", "siteId", "updatedAt"]),
        cut("terms_acceptances", terms, ROW_CAP, ["acceptedAt", "companyName", "termsVersion", "userId"]),
        cut("terms_answers", termsAnswers, ROW_CAP, ["answer", "answeredAt", "termsVersion", "userId"]),
    ];

    return {
        // The plan as paid for, the report name, and whether a logo is stored; the image itself (a data URL) is not in the file.
        orgSettings: settings === null ? null : { ...pick(settings, ["plan", "planAsOf", "reportName"]), hasLogo: typeof settings.logo === "string" && settings.logo !== "" },
        statementDrafts,
        tables,
    };
});

/** What can be large: the activity log, the page and link lists, the stored texts and the recorded changes. */
export const collectBulk = rlsInternalQuery.input({ organizationId: v.string() }).query(async ({ args: { organizationId }, ctx }) => {
    if (ctx.shardKey !== organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }

    const [activity, inventory, links, texts, changes] = await Promise.all([
        ctx.db
            .query("saas_activity")
            .withIndex("byOrgCreatedAt", (q) => q.eq("organizationId", organizationId))
            .order("desc")
            .take(ROW_CAP + 1),
        ctx.db
            .query("site_inventory")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .take(ROW_CAP + 1),
        ctx.db
            .query("site_links")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .take(ROW_CAP + 1),
        ctx.db
            .query("legal_texts")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .take(TEXT_CAP + 1),
        ctx.db
            .query("page_changes")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .take(ROW_CAP + 1),
    ]);

    const tables: Cut[] = [
        // The feed's own rule for what leaves the server (`lib/activity-feed.ts`): per action, the `meta` fields it lists, and none for an action it does not know.
        {
            rows: activity.slice(0, ROW_CAP).map((row) => {
                const meta = pick((row.meta ?? {}) as Record<string, unknown>, FEED[row.action]?.meta ?? []);

                return { ...own(row, ["action", "actorId", "createdAt", "subjectId", "subjectType"]), ...(Object.keys(meta).length === 0 ? {} : { meta }) };
            }),
            table: "saas_activity",
            truncated: activity.length > ROW_CAP,
        },
        cut("site_inventory", inventory, ROW_CAP, ["firstSeenAt", "lastAttemptedAt", "lastCheckedAt", "lastmod", "section", "siteId", "url"]),
        cut("site_links", links, ROW_CAP, ["broken", "firstSeenAt", "host", "lastCheckedAt", "pages", "scope", "siteId", "state", "url"]),
        cut("legal_texts", texts, TEXT_CAP, ["at", "kind", "lines", "runId", "siteId", "truncated", "url"]),
        cut("page_changes", changes, ROW_CAP, ["added", "addedCount", "after", "at", "before", "fromAt", "kind", "removed", "removedCount", "runId", "siteId", "toAt", "url"]),
    ];

    return { tables };
});

/** Writes the one line of the activity log for an export. Internal: the action calls it on the organisation's shard. */
export const recordExport = rlsInternalMutation.input({ actorId: v.string(), organizationId: v.string() }).mutation(async ({ args: { actorId, organizationId }, ctx }): Promise<null> => {
    if (ctx.shardKey !== organizationId) {
        throw new LunoraError("FORBIDDEN", "the entry belongs on the organization's own shard");
    }

    await recordActivity(ctx, { action: "data.exported", actorId, organizationId, subjectId: organizationId, subjectType: "organization" });

    return null;
});

const iso = (value: unknown): string | undefined => {
    const date = value instanceof Date ? value : typeof value === "string" || typeof value === "number" ? new Date(value) : undefined;

    return date === undefined || Number.isNaN(date.getTime()) ? undefined : date.toISOString();
};

interface MemberRecord {
    createdAt?: Date | number | string;
    id: string;
    role: string;
    userId: string;
}

interface InvitationRecord {
    createdAt?: Date | number | string;
    email: string;
    expiresAt?: Date | number | string;
    id: string;
    role?: string;
    status?: string;
}

/** The sections of the team that were cut at `TEAM_CAP`, named in `truncated` like the tables. */
interface Team {
    invitations: Record<string, unknown>[];
    members: Record<string, unknown>[];
    organization: Record<string, unknown>;
    truncated: string[];
}

/**
 * The organisation's name, the members (name, role, day they joined; no address) and the pending invitations that have not run out
 * (address, role, expiry), from better-auth, read for this organisation only. The addresses of members are not in the file: the person
 * who exports sees them on the team page. Invitations that were accepted, cancelled, rejected or have expired are on no screen, so their
 * addresses stay out. The names of the members are read in chunks, because D1 binds at most 100 parameters in a statement.
 */
const readTeam = async (organizationId: string): Promise<Team> => {
    // The auth module and the Worker bindings are imported where they are used, because neither exists in the unit tests.
    const [{ env }, { getAuth }] = await Promise.all([import("cloudflare:workers"), import("./auth/index.js")]);
    const { adapter } = await getAuth(env as never).$context;
    const where = [{ field: "organizationId", value: organizationId }];
    const now = Date.now();
    // One row more than the cap, to tell a team of exactly that size from a longer one.
    const [members, invitations, organization] = await Promise.all([
        adapter.findMany<MemberRecord>({ limit: TEAM_CAP + 1, model: "member", where }),
        adapter.findMany<InvitationRecord>({ limit: TEAM_CAP + 1, model: "invitation", where: [...where, { field: "status", value: "pending" }] }),
        adapter.findOne<{ createdAt?: Date | number | string; id: string; name: string; slug?: string }>({ model: "organization", where: [{ field: "id", value: organizationId }] }),
    ]);
    const shown = members.slice(0, TEAM_CAP);
    const open = invitations.filter((invitation) => Date.parse(iso(invitation.expiresAt) ?? "") > now).slice(0, TEAM_CAP);
    const users = await readWhereIn<{ id: string; name?: string | null }>(adapter as unknown as TokenAdapter, "user", "id", [...new Set(shown.map((member) => member.userId))]);
    const names = new Map(users.map((user) => [user.id, user.name ?? ""]));

    return {
        invitations: open.map((invitation) => ({ createdAt: iso(invitation.createdAt), email: invitation.email, expiresAt: iso(invitation.expiresAt), id: invitation.id, role: invitation.role, status: invitation.status })),
        members: shown.map((member) => ({ id: member.userId, joinedAt: iso(member.createdAt), name: names.get(member.userId) ?? "", role: member.role })),
        organization: { createdAt: iso(organization?.createdAt), id: organizationId, name: organization?.name ?? "", slug: organization?.slug },
        truncated: [...(members.length > TEAM_CAP ? ["team.members"] : []), ...(invitations.length > TEAM_CAP ? ["team.invitations"] : [])],
    };
};

export interface DataExportFile {
    filename: string;
    json: string;
}

/**
 * Builds the file. Needs `data.export` (owner or admin); the limit is taken after that check, so someone who may not export cannot
 * use up the organisation's runs. The one line in the activity log is written once the file is built.
 */
// lunora-advisor-exempt public_mutation_without_ratelimit -- the limit is taken in the body, keyed by the organisation and only after the role check, so someone who may not export cannot use it up
export const build = action.action(async ({ ctx }): Promise<DataExportFile> => {
    const { organizationId, userId } = await requireAction(ctx, "data.export");
    const status = await actionRateLimiter(ctx, EXPORT_LIMITS).limit("export", { key: organizationId });

    if (!status.ok) {
        throw rateLimitedError("the organization's data was exported several times in the last hour; try again later");
    }

    const [core, bulk, team] = await Promise.all([ctx.runQuery(internal.data_export.collectCore, { organizationId }), ctx.runQuery(internal.data_export.collectBulk, { organizationId }), readTeam(organizationId)]);
    const sections = [...core.tables, ...bulk.tables];
    const tables: Record<string, unknown> = Object.fromEntries(sections.map((section) => [section.table, section.rows]));

    tables["org_settings"] = core.orgSettings === null ? [] : [core.orgSettings];

    const exportedAt = new Date();

    await ctx.runMutation(internal.data_export.recordExport, { actorId: userId, organizationId });
    ctx.log.info("data.exported", { organizationId });

    const file = {
        exportedAt: exportedAt.toISOString(),
        format: FORMAT,
        formatVersion: FORMAT_VERSION,
        // What is in the file under `tables`, and what is left out and why.
        notExported: NOT_EXPORTED,
        organization: team.organization,
        statementDrafts: core.statementDrafts,
        tables,
        team: { invitations: team.invitations, members: team.members },
        // Tables whose rows were cut at the cap, if any.
        truncated: [...sections.filter((section) => section.truncated).map((section) => section.table), ...team.truncated],
    };

    return { filename: `lanthari-eingaben-${exportedAt.toISOString().slice(0, 10)}.json`, json: JSON.stringify(file, null, 2) };
});
