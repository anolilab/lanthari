import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it, vi } from "vitest";

import { action } from "#lunora/_generated/server.js";
import * as dataExport from "../../lunora/data-export";
import { EXPORTED_TABLE_NAMES, EXPORTED_TABLES, NOT_EXPORTED, NOT_EXPORTED_OTHER, NOT_EXPORTED_TABLES } from "../../lunora/lib/data-export-scope";
import { can } from "../../lunora/lib/permissions";
import * as ratelimit from "../../lunora/ratelimit";
import schema from "../../lunora/schema";
import { report } from "../support/report";

/**
 * The export of an organisation's own data: which tables are in it, who may run it, that it holds the organisation's rows and
 * nothing of another one, and that no secret leaves. One shard holds two organisations' rows here, so a read that forgot the
 * organisation would show the other one's markers.
 */

const team = vi.hoisted(() => ({
    calls: [] as { limit?: number; model: string; where: { field: string; operator?: string; value: unknown }[] }[],
    /** Rows a test adds to what the mocked auth tables hold. */
    more: {} as Record<string, Record<string, unknown>[]>,
}));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("../../lunora/auth/index", () => {
    const rows: Record<string, Record<string, unknown>[]> = {
        invitation: [
            { createdAt: new Date("2026-12-01T00:00:00Z"), email: "einladung-own@mail.example", expiresAt: new Date("2099-12-03T00:00:00Z"), id: "i1", organizationId: "org_1", role: "member", status: "pending" },
            { createdAt: new Date("2026-12-01T00:00:00Z"), email: "einladung-fremd@mail.example", expiresAt: new Date("2099-12-03T00:00:00Z"), id: "i2", organizationId: "org_2", role: "member", status: "pending" },
            // Addresses no screen shows: cancelled, rejected, accepted, and one that is pending but ran out.
            { createdAt: new Date("2026-12-01T00:00:00Z"), email: "widerrufen-own@mail.example", expiresAt: new Date("2099-12-03T00:00:00Z"), id: "i3", organizationId: "org_1", role: "member", status: "canceled" },
            { createdAt: new Date("2026-12-01T00:00:00Z"), email: "abgelehnt-own@mail.example", expiresAt: new Date("2099-12-03T00:00:00Z"), id: "i4", organizationId: "org_1", role: "member", status: "rejected" },
            { createdAt: new Date("2026-12-01T00:00:00Z"), email: "angenommen-own@mail.example", expiresAt: new Date("2099-12-03T00:00:00Z"), id: "i5", organizationId: "org_1", role: "member", status: "accepted" },
            { createdAt: new Date("2026-12-01T00:00:00Z"), email: "abgelaufen-own@mail.example", expiresAt: new Date("2026-12-03T00:00:00Z"), id: "i6", organizationId: "org_1", role: "member", status: "pending" },
        ],
        member: [
            { createdAt: new Date("2026-01-01T00:00:00Z"), id: "m1", organizationId: "org_1", role: "owner", userId: "u1" },
            { createdAt: new Date("2026-02-01T00:00:00Z"), id: "m2", organizationId: "org_1", role: "admin", userId: "u2" },
            { createdAt: new Date("2026-03-01T00:00:00Z"), id: "m3", organizationId: "org_2", role: "owner", userId: "u9" },
        ],
        organization: [
            { createdAt: new Date("2026-01-01T00:00:00Z"), id: "org_1", name: "Eigene Agentur", slug: "eigene-agentur" },
            { createdAt: new Date("2026-01-01T00:00:00Z"), id: "org_2", name: "Fremde GmbH", slug: "fremde-gmbh" },
        ],
        user: [
            { email: "owner-own@mail.example", id: "u1", name: "Olga Own" },
            { email: "admin-own@mail.example", id: "u2", name: "Anton Own" },
            { email: "person-fremd@mail.example", id: "u9", name: "Fritz Fremd" },
        ],
    };
    const matches = (row: Record<string, unknown>, where: { field: string; operator?: string; value: unknown }[]): boolean =>
        where.every((clause) => (clause.operator === "in" ? (clause.value as unknown[]).includes(row[clause.field]) : row[clause.field] === clause.value));

    return {
        getAuth: () => ({
            $context: Promise.resolve({
                adapter: {
                    findMany: async (query: { limit?: number; model: string; offset?: number; where?: { field: string; operator?: string; value: unknown }[] }) => {
                        team.calls.push({ ...(query.limit === undefined ? {} : { limit: query.limit }), model: query.model, where: query.where ?? [] });

                        return [...(rows[query.model] ?? []), ...(team.more[query.model] ?? [])].filter((row) => matches(row, query.where ?? [])).slice(query.offset ?? 0, (query.offset ?? 0) + (query.limit ?? 100));
                    },
                    findOne: async (query: { model: string; where: { field: string; operator?: string; value: unknown }[] }) => (rows[query.model] ?? []).find((row) => matches(row, query.where)) ?? null,
                },
            }),
        }),
    };
});

const ORG = "org_1";
const OTHER = "org_2";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const admin = { ...owner, orgRole: "admin", userId: "u2" };
const member = { ...owner, orgRole: "member", userId: "u3" };
const viewer = { ...owner, orgRole: "viewer", userId: "u4" };
const client = { ...owner, orgRole: "client", userId: "u5" };
const agent = { ...owner, mcpClient: "oauth:client", mcpScopes: "lanthari:read lanthari:write" };
const apiKey = { ...owner, apiClient: "key:k1", apiScopes: "read run", orgRole: "member" };

/** A public door onto `build`, because the harness calls an action only through another function. */
const callBuild = action.action(async ({ ctx }): Promise<{ filename: string; json: string }> => ctx.runAction(dataExport.build, {}));

const harness = () =>
    lunoraTest(schema, {
        functions: {
            "data_export:collectBulk": dataExport.collectBulk,
            "data_export:collectCore": dataExport.collectCore,
            "data_export:recordExport": dataExport.recordExport,
            "ratelimit:readBucket": ratelimit.readBucket,
            "ratelimit:writeBucket": ratelimit.writeBucket,
        },
        shardKey: ORG,
    }).withIdentity(owner);

let current: ReturnType<typeof harness> | undefined;

afterEach(() => {
    current?.close();
    current = undefined;
    team.calls.length = 0;
    team.more = {};
});

type Seed = Parameters<Parameters<ReturnType<typeof harness>["run"]>[0]>[0];

/** One row in every table of the organisation's shard, each carrying `tag` in its text, for `org`. */
const seedOrganization = async (ctx: Seed, org: string, tag: string): Promise<void> => {
    const clientId = await ctx.db.insert("clients", { createdAt: 1, name: `Kunde ${tag}`, nameKey: `kunde ${tag}`, organizationId: org });
    const siteId = await ctx.db.insert("sites", {
        address: `https://${tag}.example.de`,
        cadence: "weekly",
        clientId,
        createdAt: 1,
        createdBy: "u1",
        host: `${tag}.example.de`,
        language: "de",
        minAlertSeverity: "low",
        name: `Website ${tag}`,
        organizationId: org,
        paused: false,
        recipients: [`empfaenger-${tag}@mail.example`],
        verification: { state: "verified", token: `TOKEN-${tag}` },
    });
    const runId = await ctx.db.insert("runs", { findings: [], organizationId: org, siteId, siteVerified: true, startedAt: 1, state: "partial", trigger: "manual" });
    const base = report({ findings: [{ observation: `Die Regel \`button-name\` meldet 2 Elemente auf \`https://${tag}.example.de/\`.`, ruleId: "a11y-violation" }] });

    await ctx.db.insert("run_reports", { createdAt: 1, json: JSON.stringify({ ...base, findings: base.findings.map((entry) => ({ ...entry, group: "accessibility", title: `Barriere-${tag}` })) }), organizationId: org, runId, siteId });
    await ctx.db.insert("alert_channels", { createdAt: 1, createdBy: "u1", destination: `DEST-${tag}`, failures: 0, hint: "…abcd", host: `hooks.${tag}.example`, kind: "slack", organizationId: org, ref: `REF-${tag}`, sealed: `SEALED-${tag}`, siteId: null });
    await ctx.db.insert("check_allowance", { month: 1, organizationId: org, used: tag === "own" ? 3 : 77 });
    await ctx.db.insert("client_contacts", { clientId, createdAt: 1, organizationId: org, userId: `contact-${tag}` });
    await ctx.db.insert("client_invites", { clientIds: [clientId], createdAt: 1, email: `kunde-${tag}@mail.example`, expiresAt: 2, invitedBy: "u1", organizationId: org });
    await ctx.db.insert("client_reports", { claimedAt: 1, month: `2026-1${tag === "own" ? 1 : 2}`, organizationId: org, runId, siteId });
    await ctx.db.insert("finding_states", { actorId: "u1", anchor: `anchor-${tag}`, assigneeId: "u2", createdAt: 1, note: `Notiz ${tag}`, organizationId: org, ruleId: "seo-title", siteId, status: "ignored", updatedAt: 1 });
    await ctx.db.insert("legal_texts", { at: 1, format: 1, kind: "imprint", lines: `Impressum ${tag}`, organizationId: org, runId, siteId, truncated: false, url: `https://${tag}.example.de/impressum` });
    await ctx.db.insert("manual_checks", { criterion: "1.1.1", note: `Test ${tag}`, organizationId: org, result: "pass", siteId, testedAt: 1, testerId: "u1" });
    await ctx.db.insert("org_settings", { logo: `data:image/png;base64,LOGOBYTES-${tag}`, organizationId: org, plan: "free", planAsOf: 1, reportName: `Bericht ${tag}`, trialEndsAt: 123_456_789 });
    await ctx.db.insert("page_changes", { added: [`neu ${tag}`], addedCount: 1, after: `nachher ${tag}`, at: 1, before: `vorher ${tag}`, kind: "title", organizationId: org, removed: [], removedCount: 0, runId, siteId, url: `https://${tag}.example.de/` });
    await ctx.db.insert("page_facts", { canonical: [], firstSeenAt: 1, format: 1, key: `fact-${tag}`, lastReadAt: 1, organizationId: org, robots: [], siteId, status: [], title: [], url: `https://${tag}.example.de/`, vendors: [] });
    await ctx.db.insert("report_opt_outs", { createdAt: 1, organizationId: org, siteId, userId: `abmelder-${tag}` });
    await ctx.db.insert("saas_activity", { action: "site.created", actorId: "u1", createdAt: 1, meta: { host: `${tag}.example.de` }, organizationId: org, subjectType: "site" });
    await ctx.db.insert("saas_projects", { createdBy: "u1", name: `Projekt ${tag}`, organizationId: org, slug: `projekt-${tag}` });
    await ctx.db.insert("site_a11y_pages", { isSample: false, key: `a11y-${tag}`, lastAttemptedAt: 1, lastScannedAt: 1, organizationId: org, siteId, url: `https://${tag}.example.de/a11y` });
    await ctx.db.insert("site_inventory", { firstSeenAt: 1, key: `inv-${tag}`, lastAttemptedAt: 1, lastCheckedAt: 1, organizationId: org, section: "/", siteId, url: `https://${tag}.example.de/seite` });
    await ctx.db.insert("site_links", { firstSeenAt: 1, host: `link.${tag}.example`, key: `link-${tag}`, lastAttemptedAt: 1, lastCheckedAt: 1, organizationId: org, pages: [], scope: "external", siteId, state: "ok", url: `https://link.${tag}.example/` });
    await ctx.db.insert("site_check_headers", { createdAt: 1, createdBy: "u1", organizationId: org, sealed: `CHECKHEADER-SEALED-${tag}`, siteId });
    await ctx.db.insert("site_logins", { createdBy: "u1", loginUrl: `https://${tag}.example.de/login`, maskedUsername: "a***", organizationId: org, paths: [], sealed: `LOGIN-SEALED-${tag}`, siteId, successCheck: { kind: "selector", value: "#x" }, updatedAt: 1 });
    await ctx.db.insert("site_pages", { createdAt: 1, organizationId: org, path: `/${tag}-kontakt`, siteId });
    await ctx.db.insert("statement_answers", { contact: `kontakt-${tag}@mail.example`, date: "2026-12-04", description: `Beschreibung ${tag}`, organizationId: org, serviceName: `Dienst ${tag}`, siteId, updatedAt: 1 });
    await ctx.db.insert("terms_acceptances", { acceptedAt: 1, companyName: `Firma ${tag}`, organizationId: org, termsVersion: "2026-12", userId: "u1" });
    await ctx.db.insert("terms_answers", { answer: "accepted", answeredAt: 1, organizationId: org, termsVersion: `2027-${tag}`, userId: "u1" });
};

const seeded = async () => {
    const t = (current = harness());

    await t.run(async (ctx) => {
        await seedOrganization(ctx, ORG, "own");
        await seedOrganization(ctx, OTHER, "fremd");
    });

    return t;
};

interface ExportFile {
    notExported: { name: string; reason: string }[];
    organization: { id: string; name: string };
    statementDrafts: { siteId: string; text: string }[];
    tables: Record<string, Record<string, unknown>[]>;
    team: { invitations: Record<string, unknown>[]; members: Record<string, unknown>[] };
    truncated: string[];
}

const build = async (t: ReturnType<typeof harness>, identity = owner): Promise<{ file: ExportFile; json: string }> => {
    const { json } = await t.withIdentity(identity).action(callBuild, {});

    return { file: JSON.parse(json) as ExportFile, json };
};

describe("what the export covers", () => {
    const shardedTables = (): string[] => {
        const tables = (schema as unknown as { tables: Record<string, { shardMode?: { field?: string; kind: string } }> }).tables;

        return Object.entries(tables)
            .filter(([, table]) => table.shardMode?.kind === "shardBy" && table.shardMode.field === "organizationId")
            .map(([name]) => name)
            .sort();
    };

    it("decides every table the schema shards by organizationId: exported, or on the list of what is left out", () => {
        const decided = [...EXPORTED_TABLES.map((entry) => entry.table), ...NOT_EXPORTED_TABLES.map((entry) => entry.name)].sort();

        expect(decided).toEqual(shardedTables());
    });

    it("lists no table twice and gives every entry its German words", () => {
        const names = [...EXPORTED_TABLES.map((entry) => entry.table), ...NOT_EXPORTED.map((entry) => entry.name)];

        expect(new Set(names).size).toBe(names.length);

        for (const entry of EXPORTED_TABLES) {
            expect(entry.note.trim(), entry.table).not.toBe("");
        }

        for (const entry of NOT_EXPORTED) {
            expect(entry.reason.trim(), entry.name).not.toBe("");
        }

        expect(NOT_EXPORTED_OTHER.length).toBeGreaterThan(0);
    });

    it("builds a section for exactly the exported tables, so the function cannot forget one the list names", async () => {
        const { file } = await build(await seeded());

        expect(Object.keys(file.tables).sort()).toEqual([...EXPORTED_TABLE_NAMES].sort());
        expect(file.notExported).toEqual(NOT_EXPORTED);
    });
});

describe("who may export", () => {
    it("lets an owner and an admin", async () => {
        const t = await seeded();

        expect((await build(t, owner)).file.organization.id).toBe(ORG);
        expect((await build(t, admin)).file.organization.id).toBe(ORG);
        expect(can("owner", "data.export")).toBe(true);
        expect(can("admin", "data.export")).toBe(true);
    });

    it("refuses a member, a viewer, a client, an MCP client and an API key, before anything is read, limited or written", async () => {
        const t = await seeded();

        for (const identity of [member, viewer, client, agent, apiKey]) {
            await expect(t.withIdentity(identity).action(callBuild, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
        }

        expect(team.calls).toHaveLength(0);
        expect(await t.run((ctx) => ctx.db.query("ratelimit_buckets").collect())).toHaveLength(0);
        expect((await t.run((ctx) => ctx.db.query("saas_activity").collect())).filter((row) => row.action === "data.exported")).toHaveLength(0);
        expect(can("member", "data.export")).toBe(false);
        expect(can("viewer", "data.export")).toBe(false);
        expect(can("client", "data.export")).toBe(false);
    });

    it("refuses a caller who is on another organisation's shard", async () => {
        const t = await seeded();

        await expect(t.withIdentity({ ...owner, activeOrganizationId: OTHER }).action(callBuild, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("writes one line to the organisation's activity log per export, naming who ran it", async () => {
        const t = await seeded();

        await build(t, admin);
        await build(t, owner);

        const lines = (await t.run((ctx) => ctx.db.query("saas_activity").collect())).filter((row) => row.action === "data.exported");

        expect(lines.map((row) => row.actorId).sort()).toEqual(["u1", "u2"]);
        expect(lines.every((row) => row.organizationId === ORG && row.meta === undefined)).toBe(true);
    });

    it("allows five exports an hour for the organisation, whoever asks, and answers RATE_LIMITED after", async () => {
        const t = await seeded();

        for (let index = 0; index < 5; index += 1) {
            await build(t, index % 2 === 0 ? owner : admin);
        }

        await expect(t.withIdentity(owner).action(callBuild, {})).rejects.toMatchObject({ code: "RATE_LIMITED" });
        await expect(t.withIdentity(admin).action(callBuild, {})).rejects.toMatchObject({ code: "RATE_LIMITED" });
        expect((await t.run((ctx) => ctx.db.query("saas_activity").collect())).filter((row) => row.action === "data.exported")).toHaveLength(5);
    });
});

describe("what the file holds", () => {
    it("holds the organisation's rows of every exported table, and none of another organisation's", async () => {
        const { file, json } = await build(await seeded());

        for (const table of EXPORTED_TABLE_NAMES) {
            expect(file.tables[table], table).toHaveLength(1);
        }

        // The other organisation's rows are all tagged `fremd`, its people and invitations too.
        expect(json.toLowerCase()).not.toContain("fremd");
        expect(json).not.toContain("org_2");
        expect(json).toContain("Notiz own");
        expect(json).toContain("empfaenger-own@mail.example");
        expect(file.tables["check_allowance"]?.[0]).toMatchObject({ used: 3 });
        expect(file.organization).toMatchObject({ id: ORG, name: "Eigene Agentur" });
    });

    it("asks the team for this organisation only, and holds names, roles and days, no member address", async () => {
        const { file, json } = await build(await seeded());

        for (const call of team.calls.filter((entry) => entry.model !== "user")) {
            expect(call.where).toContainEqual({ field: call.model === "organization" ? "id" : "organizationId", value: ORG });
        }

        expect(file.team.members).toEqual([
            { id: "u1", joinedAt: "2026-01-01T00:00:00.000Z", name: "Olga Own", role: "owner" },
            { id: "u2", joinedAt: "2026-02-01T00:00:00.000Z", name: "Anton Own", role: "admin" },
        ]);
        expect(file.team.invitations).toEqual([{ createdAt: "2026-12-01T00:00:00.000Z", email: "einladung-own@mail.example", expiresAt: "2099-12-03T00:00:00.000Z", id: "i1", role: "member", status: "pending" }]);
        // Only the pending, unexpired invitation: the addresses of the other four are on no screen.
        for (const gone of ["widerrufen-own", "abgelehnt-own", "angenommen-own", "abgelaufen-own"]) {
            expect(json, gone).not.toContain(gone);
        }

        expect(json).not.toContain("owner-own@mail.example");
        expect(json).not.toContain("admin-own@mail.example");
    });

    it("carries no secret, no image bytes and nothing of the tables it leaves out", async () => {
        const { file, json } = await build(await seeded());

        // A channel's sealed address, its reference and the hash of its destination; a site's proof token; a stored login; the logo's bytes; the Pro trial.
        for (const secret of ["SEALED", "REF-own", "DEST-own", "TOKEN-own", "LOGIN-SEALED", "CHECKHEADER", "LOGOBYTES", "123456789", "trialEndsAt", "\"sealed\"", "\"token\"", "scheduledJobId"]) {
            expect(json, secret).not.toContain(secret);
        }

        for (const left of NOT_EXPORTED_TABLES) {
            expect(Object.keys(file.tables), left.name).not.toContain(left.name);
        }

        expect(file.tables["alert_channels"]?.[0]).toMatchObject({ host: "hooks.own.example", hint: "…abcd", kind: "slack" });
        expect(file.tables["org_settings"]?.[0]).toMatchObject({ hasLogo: true, reportName: "Bericht own" });
        expect(file.tables["sites"]?.[0]).toMatchObject({ host: "own.example.de", verification: { state: "verified" } });
    });

    it("holds an activity entry's meta only as far as the feed lists it for that action, and none for an unlisted action", async () => {
        const t = await seeded();

        await t.run(async (ctx) => {
            await ctx.db.insert("saas_activity", { action: "run.started", actorId: "u1", createdAt: 2, meta: { client: "oauth:GEHEIMER-CLIENT", via: "mcp" }, organizationId: ORG, subjectType: "site" });
            await ctx.db.insert("saas_activity", { action: "unbekannt.aktion", actorId: "u1", createdAt: 3, meta: { sonst: "GEHEIMNIS" }, organizationId: ORG, subjectType: "site" });
        });

        const { file, json } = await build(t);
        const started = file.tables["saas_activity"]?.find((row) => row["action"] === "run.started");
        const unknown = file.tables["saas_activity"]?.find((row) => row["action"] === "unbekannt.aktion");

        expect(started?.["meta"]).toEqual({ via: "mcp" });
        expect(unknown).not.toHaveProperty("meta");
        expect(json).not.toContain("GEHEIMER-CLIENT");
        expect(json).not.toContain("GEHEIMNIS");
    });

    it("carries the draft text of the accessibility information, built from the answers, in any plan", async () => {
        const { file } = await build(await seeded());

        expect(file.statementDrafts).toHaveLength(1);
        expect(file.statementDrafts[0]?.text).toContain("Barriere-own");
        expect(file.statementDrafts[0]?.text).not.toContain("fremd");
    });

    it("names a table it had to cut instead of cutting silently", async () => {
        const { file } = await build(await seeded());

        expect(file.truncated).toEqual([]);
    });
});

describe("a large team", () => {
    const people = (count: number) => {
        team.more["member"] = Array.from({ length: count }, (_, index) => ({ createdAt: new Date("2026-04-01T00:00:00Z"), id: `bm${index}`, organizationId: ORG, role: "client", userId: `bu${index}` }));
        team.more["user"] = Array.from({ length: count }, (_, index) => ({ email: `b${index}@mail.example`, id: `bu${index}`, name: `Person ${index}` }));
    };

    it("reads the names of 130 members in chunks of at most 50 ids, so no statement binds the 100 parameters D1 allows", async () => {
        people(128);

        const { file } = await build(await seeded());
        const reads = team.calls.filter((call) => call.model === "user");

        expect(file.team.members).toHaveLength(130);
        expect(file.team.members.at(-1)).toMatchObject({ name: "Person 127" });
        expect(reads.length).toBeGreaterThanOrEqual(3);

        for (const read of reads) {
            expect((read.where[0]?.value as unknown[]).length).toBeLessThanOrEqual(50);
            expect(read.limit ?? 0).toBeLessThanOrEqual(500);
        }

        expect(file.truncated).toEqual([]);
    });

    it("names the team in `truncated` when it is cut at 500 members", async () => {
        people(520);

        const { file } = await build(await seeded());

        expect(file.team.members).toHaveLength(500);
        expect(file.truncated).toContain("team.members");
        expect(file.truncated).not.toContain("team.invitations");
    });
});
