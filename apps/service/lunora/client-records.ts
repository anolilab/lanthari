/**
 * The agency's clients as records of their own (plan 034): a name that websites are put under (`sites.clientId`) and whose
 * contacts (`client_contacts`) see every website of it. Who sees a website is derived from its client, so putting a website under
 * another client, or none, changes who sees it in the same write.
 *
 * The procedures here are for owners and admins (`clients.manage`) and need no plan: the Agency plan gates the contacts, not the
 * records. `resolveSiteClient` is the one check a change of a website's client passes; `lunora/sites.ts` calls it.
 */
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import type { Doc, Id, MutationCtx, QueryCtx } from "#lunora/_generated/server.js";
import { v } from "#lunora/_generated/server.js";

import { requireAction } from "./authz.js";
import { contactCounts, effectiveCaps } from "./lib/client-caps.js";
import { clientDisplayName, clientNameKey, MAX_CLIENT_NAME } from "./lib/client-name.js";
import { CLIENT_WRITE_LIMITS } from "./lib/client-write-limits.js";
import { orgPlan } from "./lib/org-plan.js";
import { MAX_CLIENT_RECORDS, MAX_CONTACT_CAP_PER_CLIENT, MAX_CONTACT_CAP_PER_ORGANIZATION } from "./lib/permissions.js";
import { syncReportJob } from "./monthly-report.js";
import { MAX_SITES } from "./plans.js";
import { byCaller, dbLimiter } from "./ratelimit/index.js";
import { recordActivity } from "./saas/index.js";
import { planLimitError } from "./lib/refusal.js";
import { rlsMutation, rlsQuery } from "./policies/index.js";

const limiter = dbLimiter(CLIENT_WRITE_LIMITS);

/**
 * Rows read for one organisation's contacts and invitations: sized from the highest caps a platform admin can set, not from the caps
 * the organisation has now, since a cap can be lowered below what is held and the rows held must all be read (the count, the list and a
 * client's deletion depend on it).
 */
export const CONTACT_ROWS = MAX_CLIENT_RECORDS * MAX_CONTACT_CAP_PER_CLIENT * 2 + 1;
export const INVITE_ROWS = MAX_CONTACT_CAP_PER_ORGANIZATION * 2 + 1;

/** The name once checked: not empty, not longer than a name may be, no control characters. */
export const checkedName = (value: string): { key: string; name: string } => {
    const name = clientDisplayName(value);

    if (name === "") {
        throw new LunoraError("VALIDATION_ERROR", "name: enter the client's name");
    }

    // eslint-disable-next-line no-control-regex
    if (name.length > MAX_CLIENT_NAME || /[\u0000-\u001F\u007F]/.test(name)) {
        throw new LunoraError("VALIDATION_ERROR", `name: at most ${String(MAX_CLIENT_NAME)} characters, no control characters`);
    }

    return { key: clientNameKey(name), name };
};

/** The client of the organisation, or `NOT_FOUND` (another organisation's and an unknown id answer alike). */
export const ownClient = async (ctx: QueryCtx, organizationId: string, clientId: Id<"clients">): Promise<Doc<"clients">> => {
    const client = await ctx.db.get("clients", clientId);

    if (!client || client.organizationId !== organizationId) {
        throw new LunoraError("NOT_FOUND", "client not found");
    }

    return client;
};

const clientByKey = async (ctx: QueryCtx, organizationId: string, key: string): Promise<Doc<"clients"> | null> =>
    ctx.db
        .query("clients")
        .withIndex("byOrgNameKey", (q) => q.eq("organizationId", organizationId).eq("nameKey", key))
        .first();

/** A new client with a name no other client of the organisation has, within the cap on records. */
export const insertClient = async (ctx: MutationCtx, organizationId: string, value: string): Promise<Doc<"clients">> => {
    const { key, name } = checkedName(value);
    const [same, held] = await Promise.all([
        clientByKey(ctx, organizationId, key),
        ctx.db
            .query("clients")
            .withIndex("byOrgNameKey", (q) => q.eq("organizationId", organizationId))
            .take(MAX_CLIENT_RECORDS + 1),
    ]);

    if (same !== null) {
        throw new LunoraError("CONFLICT", "a client with this name exists already");
    }

    if (held.length >= MAX_CLIENT_RECORDS) {
        throw planLimitError(`an organization may have at most ${String(MAX_CLIENT_RECORDS)} clients`);
    }

    const id = await ctx.db.insert("clients", { createdAt: ctx.now, name, nameKey: key, organizationId });
    const row = await ctx.db.get("clients", id);

    if (row === null) {
        throw new LunoraError("INTERNAL", "client was not saved");
    }

    return row;
};

/** The clients behind these names, by `clientNameKey`: the organisation's own where it has one, made otherwise. Needs `clients.manage` when there is a name. */
export const clientsByName = async (ctx: MutationCtx, organizationId: string, names: readonly string[]): Promise<Map<string, Id<"clients">>> => {
    const found = new Map<string, Id<"clients">>();

    if (names.length > 0) {
        await requireAction(ctx, "clients.manage");
    }

    for (const value of names) {
        const { key, name } = checkedName(value);

        if (!found.has(key)) {
            // eslint-disable-next-line no-await-in-loop, react-doctor/async-await-in-loop -- one after another: each new client counts against the cap for the next
            found.set(key, ((await clientByKey(ctx, organizationId, key)) ?? (await insertClient(ctx, organizationId, name)))._id);
        }
    }

    return found;
};

/**
 * What a website form asks for, as the client to put the site under: `undefined` when it changes nothing. `clientId` is an id, or
 * `null` for none. Changing the client needs `clients.manage`; the client the site has already passes for anyone who may edit it,
 * since the form sends every field on every save.
 */
export const resolveSiteClient = async (
    ctx: MutationCtx,
    input: { clientId?: Id<"clients"> | null | undefined; current?: Doc<"sites"> | undefined; organizationId: string },
): Promise<{ clientId: Id<"clients"> | null } | undefined> => {
    const { clientId, current, organizationId } = input;

    if (clientId === undefined || clientId === (current?.clientId ?? null)) {
        return undefined;
    }

    await requireAction(ctx, "clients.manage");

    return { clientId: clientId === null ? null : (await ownClient(ctx, organizationId, clientId))._id };
};

export interface ClientListRow {
    contacts: number;
    id: string;
    invites: number;
    name: string;
    sites: number;
}

/** The clients with how many websites, contacts and open invitations each has. Owners and admins. */
export const list = rlsQuery.query(async ({ ctx }): Promise<{ allowed: boolean; clients: ClientListRow[]; contactsInOrganization: number; maxClients: number; maxContactsPerClient: number; maxContactsPerOrganization: number }> => {
    const { organizationId } = await requireAction(ctx, "clients.manage");
    const [clients, sites, contacts, invites, { plan, row: settings }] = await Promise.all([
        ctx.db
            .query("clients")
            .withIndex("byOrgNameKey", (q) => q.eq("organizationId", organizationId))
            .take(MAX_CLIENT_RECORDS + 1),
        ctx.db
            .query("sites")
            .withIndex("byOrgHost", (q) => q.eq("organizationId", organizationId))
            .take(MAX_SITES),
        ctx.db
            .query("client_contacts")
            .withIndex("byOrgUser", (q) => q.eq("organizationId", organizationId))
            .take(CONTACT_ROWS),
        ctx.db
            .query("client_invites")
            .withIndex("byOrgEmail", (q) => q.eq("organizationId", organizationId))
            .take(INVITE_ROWS),
        orgPlan(ctx, organizationId),
    ]);
    const count = <Row>(rows: readonly Row[], idOf: (row: Row) => string | undefined): Map<string, number> => {
        const counts = new Map<string, number>();

        for (const row of rows) {
            const id = idOf(row);

            if (id !== undefined) {
                counts.set(id, (counts.get(id) ?? 0) + 1);
            }
        }

        return counts;
    };
    const ofSites = count(sites, (row) => (row.clientId === undefined || row.clientId === null ? undefined : String(row.clientId)));
    const ofContacts = count(contacts, (row) => String(row.clientId));
    const ofInvites = count(
        invites.filter((invite) => invite.expiresAt > ctx.now).flatMap((invite) => invite.clientIds.map((clientId) => ({ clientId }))),
        (row) => String(row.clientId),
    );

    const caps = effectiveCaps(settings);
    const { inOrganization } = contactCounts({
        clientId: "",
        holds: {
            contacts: contacts.map((row) => ({ clientId: String(row.clientId), userId: row.userId })),
            invites: invites.map((invite) => ({ clientIds: invite.clientIds.map(String), email: invite.email, expiresAt: invite.expiresAt })),
        },
        now: ctx.now,
    });

    return {
        allowed: plan.limits.whiteLabel,
        clients: clients
            .toSorted((a, b) => a.name.localeCompare(b.name))
            .map((row) => ({
                contacts: ofContacts.get(String(row._id)) ?? 0,
                id: String(row._id),
                invites: ofInvites.get(String(row._id)) ?? 0,
                name: row.name,
                sites: ofSites.get(String(row._id)) ?? 0,
            })),
        contactsInOrganization: inOrganization,
        maxClients: MAX_CLIENT_RECORDS,
        maxContactsPerClient: caps.perClient,
        maxContactsPerOrganization: caps.perOrganization,
    };
});

export interface ClientDetail {
    client: { id: string; name: string };
    sites: { host: string; id: string; name: string }[];
}

/** One client and its websites. Owners and admins. */
export const get = rlsQuery.input({ clientId: v.id("clients") }).query(async ({ args, ctx }): Promise<ClientDetail> => {
    const { organizationId } = await requireAction(ctx, "clients.manage");
    const client = await ownClient(ctx, organizationId, args.clientId);
    const sites = await ctx.db
        .query("sites")
        .withIndex("byOrgClientId", (q) => q.eq("organizationId", organizationId).eq("clientId", client._id))
        .take(MAX_SITES);

    return { client: { id: String(client._id), name: client.name }, sites: sites.map((row) => ({ host: row.host, id: String(row._id), name: row.name })) };
});

/** Makes a client. The name is unique per organisation, whatever its case or spacing. */
export const create = rlsMutation
    .input({ name: v.string().max(MAX_CLIENT_NAME * 2) })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args, ctx }): Promise<Id<"clients">> => {
        const { organizationId, userId } = await requireAction(ctx, "clients.manage");
        const client = await insertClient(ctx, organizationId, args.name);

        ctx.log.info("client.created", { actorId: userId, organizationId });

        return client._id;
    });

/** Renames a client. */
export const rename = rlsMutation
    .input({ clientId: v.id("clients"), name: v.string().max(MAX_CLIENT_NAME * 2) })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args, ctx }): Promise<null> => {
        const { organizationId } = await requireAction(ctx, "clients.manage");
        const client = await ownClient(ctx, organizationId, args.clientId);
        const { key, name } = checkedName(args.name);
        const same = await clientByKey(ctx, organizationId, key);

        if (same !== null && same._id !== client._id) {
            throw new LunoraError("CONFLICT", "a client with this name exists already");
        }

        await ctx.db.patch("clients", client._id, { name, nameKey: key });
        ctx.log.info("client.renamed", { organizationId });

        return null;
    });

/**
 * Deletes a client: its websites stay and belong to none, its contacts lose it, and the invitations that name it lapse. Answers what went, and the people left with no access at all, whom the
 * screen then removes from the organisation.
 */
export const remove = rlsMutation
    .input({ clientId: v.id("clients") })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args, ctx }): Promise<{ contacts: number; invites: number; orphans: string[]; sites: number }> => {
        const { organizationId, userId } = await requireAction(ctx, "clients.manage");
        const client = await ownClient(ctx, organizationId, args.clientId);
        const [sites, contacts, invites] = await Promise.all([
            ctx.db
                .query("sites")
                .withIndex("byOrgClientId", (q) => q.eq("organizationId", organizationId).eq("clientId", client._id))
                .take(MAX_SITES),
            ctx.db
                .query("client_contacts")
                .withIndex("byClientUser", (q) => q.eq("clientId", client._id))
                .take(CONTACT_ROWS),
            ctx.db
                .query("client_invites")
                .withIndex("byOrgEmail", (q) => q.eq("organizationId", organizationId))
                .take(INVITE_ROWS),
        ]);
        const named = invites.filter((invite) => invite.clientIds.includes(client._id));

        await Promise.all(sites.map(async (row) => ctx.db.patch("sites", row._id, { clientId: null })));
        // A report that went to this client's contacts has nobody left to go to: it goes off, as when its last own address unsubscribes.
        await Promise.all(
            sites
                .filter((row) => row.clientReport?.enabled === true && row.clientReport.recipients.length === 0)
                .map(async (row) => {
                    const clientReport = { enabled: false, recipients: [] };

                    await ctx.db.patch("sites", row._id, { clientReport });
                    await syncReportJob(ctx, { ...row, clientReport });
                }),
        );
        await Promise.all(contacts.map(async (row) => ctx.db.delete("client_contacts", row._id)));
        await Promise.all(
            named.map(async (invite) => {
                const left = invite.clientIds.filter((id) => id !== client._id);

                return left.length === 0 ? ctx.db.delete("client_invites", invite._id) : ctx.db.patch("client_invites", invite._id, { clientIds: left });
            }),
        );
        await ctx.db.delete("clients", client._id);

        // Someone who held nothing but this client is left with no access: the screen removes them from the organisation.
        const orphans = (
            await Promise.all(
                [...new Set(contacts.map((row) => row.userId))].map(async (person) => {
                    const other = await ctx.db
                        .query("client_contacts")
                        .withIndex("byOrgUser", (q) => q.eq("organizationId", organizationId).eq("userId", person))
                        .first();

                    return other === null ? person : undefined;
                }),
            )
        ).filter((id): id is string => id !== undefined);

        await recordActivity(ctx, { action: "client.deleted", actorId: userId, meta: { contacts: contacts.length, sites: sites.length }, organizationId, subjectId: String(client._id), subjectType: "client" });
        ctx.log.info("client.deleted", { actorId: userId, contacts: contacts.length, organizationId, sites: sites.length });

        return { contacts: contacts.length, invites: named.length, orphans, sites: sites.length };
    });

/** The organisation's clients by id, for read paths that show a website's client by name. */
export const clientNames = async (ctx: QueryCtx, organizationId: string): Promise<Map<string, string>> => {
    const rows = await ctx.db
        .query("clients")
        .withIndex("byOrgNameKey", (q) => q.eq("organizationId", organizationId))
        .take(MAX_CLIENT_RECORDS + 1);

    return new Map(rows.map((row) => [String(row._id), row.name]));
};

/** The client's name for a website, from the clients table; `null` for a website that is under no client. */
export const clientNameOf = (site: Pick<Doc<"sites">, "clientId">, names: ReadonlyMap<string, string>): string | null =>
    site.clientId === undefined || site.clientId === null ? null : (names.get(String(site.clientId)) ?? null);
