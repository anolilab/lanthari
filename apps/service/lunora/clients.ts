/**
 * Clients of an agency (plan 027, step 1; plan 034): people who sign in and see the websites of the clients they are contacts of,
 * read only.
 *
 * Three kinds of procedure live here.
 * - Staff (owners and admins, `clients.manage`): invite a contact to a client, see who has access, remove a contact.
 * - Internal, called by the organisation hooks of `lunora/auth/index.ts` on the organisation's shard: the invitation's check,
 *   its acceptance, a removal, a sign-in.
 * - Client: the five reads of `CLIENT_PROCEDURES` (`lib/permissions.ts`), each reduced to what the client view shows and
 *   each behind `requireClientSite` / `requireClientAccess` (`lunora/authz.ts`).
 *
 * Access is derived: a website is seen by the contacts of its client (`client_contacts`), so a contact is invited once and sees
 * the client's websites, including ones added later, and moving a website to another client takes it from the old contacts in
 * the same write. An invitation carries its client in `client_invites`, made before the invitation is sent, so the caps are
 * counted and held in one mutation; accepting it makes the contact rows.
 */
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import { internal } from "#lunora/_generated/internal.js";
import type { Doc, Id, MutationCtx, QueryCtx } from "#lunora/_generated/server.js";
import { action, v } from "#lunora/_generated/server.js";

import { requireAction, requireClientAccess, requireClientSite } from "./authz.js";
import { brandingFor } from "./branding.js";
import { CONTACT_ROWS, INVITE_ROWS, ownClient } from "./client-records.js";
import { capsProblem, effectiveCaps } from "./lib/client-caps.js";
import type { ClientHolds } from "./lib/client-caps.js";
import { reportWithCarried } from "./lib/carried.js";
import { csvFilename, findingsCsv } from "./lib/csv-findings.js";
import { appBaseUrl } from "./lib/env.js";
import { anchorOf } from "./lib/findings.js";
import type { FindingStatus } from "./lib/finding-status.js";
import type { Branding } from "./lib/logo.js";
import { CLIENT_WRITE_LIMITS } from "./lib/client-write-limits.js";
import { orgPlan } from "./lib/org-plan.js";
import { memberRoleOf } from "./lib/client-member.js";
import { CLIENT_ROLE, MAX_CLIENT_RECORDS } from "./lib/permissions.js";
import { readReport } from "./lib/report.js";
import { MAX_SITES } from "./plans.js";
import { actionRateLimiter, byCaller, dbLimiter } from "./ratelimit/index.js";
import { recordActivity } from "./saas/index.js";
import { INVITATION_EXPIRES_SECONDS } from "./seats.js";
import { planLimitError } from "./lib/refusal.js";
import { rlsInternalMutation, rlsInternalQuery, rlsMutation, rlsQuery } from "./policies/index.js";

const limiter = dbLimiter(CLIENT_WRITE_LIMITS);

/** The most triaged findings a site holds (`MAX_STATES` in `lunora/findings.ts`); the statuses a client sees are read to it. */
const STATES = 500;
/** How many runs the client's history lists. */
const HISTORY = 30;
/** The clients one person is a contact of: at most every client of the organisation. */
const OWN_CONTACTS = MAX_CLIENT_RECORDS + 1;

const normalise = (email: string): string => email.trim().toLowerCase();

/** A plain address check: the invitation mail is the real test, this stops a typo from taking a hold. */
const looksLikeAddress = (email: string): boolean => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const requireShard = (ctx: { shardKey: string }, organizationId: string): void => {
    if (ctx.shardKey !== organizationId) {
        throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
    }
};

/** The client records a person holds (`client_contacts`) go when they leave; answers the clients they were a contact of. */
const dropContacts = async (ctx: MutationCtx, organizationId: string, userId: string): Promise<string[]> => {
    const rows = await ctx.db
        .query("client_contacts")
        .withIndex("byOrgUser", (q) => q.eq("organizationId", organizationId).eq("userId", userId))
        .take(OWN_CONTACTS);

    const optOuts = await ctx.db
        .query("report_opt_outs")
        .withIndex("byOrgUser", (q) => q.eq("organizationId", organizationId).eq("userId", userId))
        .take(MAX_SITES);

    await Promise.all([...rows.map(async (row) => ctx.db.delete("client_contacts", row._id)), ...optOuts.map(async (row) => ctx.db.delete("report_opt_outs", row._id))]);

    return rows.map((row) => String(row.clientId));
};

/** The organisation's contacts and pending invitations, bounded by the caps. */
const holdsOf = async (ctx: QueryCtx, organizationId: string): Promise<{ holds: ClientHolds; invites: Doc<"client_invites">[] }> => {
    const [contacts, invites] = await Promise.all([
        ctx.db
            .query("client_contacts")
            .withIndex("byOrgUser", (q) => q.eq("organizationId", organizationId))
            .take(CONTACT_ROWS),
        ctx.db
            .query("client_invites")
            .withIndex("byOrgEmail", (q) => q.eq("organizationId", organizationId))
            .take(INVITE_ROWS),
    ]);

    return {
        holds: {
            contacts: contacts.map((row) => ({ clientId: String(row.clientId), userId: row.userId })),
            invites: invites.map((invite) => ({ clientIds: invite.clientIds.map(String), email: invite.email, expiresAt: invite.expiresAt })),
        },
        invites,
    };
};

/** Refuses an organisation whose plan has no client access; answers its settings row, which holds the caps. */
const requireClientPlan = async (ctx: QueryCtx, organizationId: string): Promise<Doc<"org_settings"> | null> => {
    const { plan, row } = await orgPlan(ctx, organizationId);

    if (!plan.limits.whiteLabel) {
        throw planLimitError("client access is part of the Agency plan");
    }

    return row;
};

const dropInviteRow = async (ctx: MutationCtx, organizationId: string, email: string): Promise<void> => {
    const row = await ctx.db
        .query("client_invites")
        .withIndex("byOrgEmail", (q) => q.eq("organizationId", organizationId).eq("email", email))
        .first();

    if (row !== null) {
        await ctx.db.delete("client_invites", row._id);
    }
};

/** The refusal at a cap: a fixed, English shape, which the screen words in German by its `contacts: <cap>` (`src/lib/errors.ts`). */
const CAP_MESSAGE = { client: "contacts: client", organization: "contacts: organization" } as const;

/** What the staff screen shows of one person: who they are (the id of the member; names and addresses are better-auth's) and where they are a contact. */
export interface ContactRow {
    clientId: string;
    userId: string;
}

export interface ClientInviteRow {
    clientIds: readonly string[];
    email: string;
    expiresAt: number;
}

/** Who has access to what, for the clients' screens: the contacts, the invitations still open and the caps. Owners and admins only. */
export const overview = rlsQuery.query(async ({ ctx }): Promise<{ allowed: boolean; contacts: ContactRow[]; invites: ClientInviteRow[]; maxPerClient: number; maxPerOrganization: number }> => {
    const { organizationId } = await requireAction(ctx, "clients.manage");
    const [{ holds }, { plan, row }] = await Promise.all([holdsOf(ctx, organizationId), orgPlan(ctx, organizationId)]);
    const caps = effectiveCaps(row);

    return {
        allowed: plan.limits.whiteLabel,
        contacts: [...holds.contacts],
        invites: holds.invites.filter((invite) => invite.expiresAt > ctx.now && invite.clientIds.length > 0),
        maxPerClient: caps.perClient,
        maxPerOrganization: caps.perOrganization,
    };
});

/**
 * Holds an invitation to `email` for a client, within the caps and the plan. The screen calls it first and then better-auth's
 * invitation with the role `client`; the organisation's hook refuses a client invitation that has no hold here, so an
 * invitation cannot name a client this mutation has not checked. Inviting an address again renews its hold; an address that
 * has a live hold for another client keeps it (one person may be a contact of several clients).
 *
 * The rule for an address whose invitation is still pending (better-auth refuses a second invitation unless it is sent with
 * `resend`, and a resend keeps the first invitation): the hold is the one thing that decides what accepting grants, so this call
 * renews it and adds the client to it, and accepting the first invitation or the re-sent one grants every client the hold names.
 * `added` says whether this call put the client on the hold; only a call that did may take it back (`cancelInvite`), so a failed
 * re-invitation never deletes a hold that was made for an invitation already sent.
 */
export const invite = rlsMutation
    .input({ clientId: v.id("clients"), email: v.string().max(254) })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args, ctx }): Promise<{ added: boolean; expiresAt: number }> => {
        const { organizationId, userId } = await requireAction(ctx, "clients.manage");
        const email = normalise(args.email);

        if (!looksLikeAddress(email)) {
            throw new LunoraError("VALIDATION_ERROR", "enter an email address");
        }

        const settings = await requireClientPlan(ctx, organizationId);

        const [client, { holds, invites }] = await Promise.all([ownClient(ctx, organizationId, args.clientId), holdsOf(ctx, organizationId)]);
        const problem = capsProblem({ caps: effectiveCaps(settings), clientId: String(client._id), exceptEmail: email, holds, now: ctx.now });

        if (problem !== undefined) {
            throw new LunoraError("UNPROCESSABLE", CAP_MESSAGE[problem]);
        }

        const expiresAt = ctx.now + INVITATION_EXPIRES_SECONDS * 1000;
        const existing = invites.find((row) => row.email === email);
        const live = existing !== undefined && existing.expiresAt > ctx.now ? existing.clientIds : [];
        const clientIds = [...new Set([...live, client._id])];
        const added = !live.includes(client._id);
        const holdId = existing === undefined ? await ctx.db.insert("client_invites", { clientIds, createdAt: ctx.now, email, expiresAt, invitedBy: userId, organizationId }) : existing._id;

        if (existing !== undefined) {
            await ctx.db.patch("client_invites", existing._id, { clientIds, expiresAt, invitedBy: userId });
        }

        // The hold keeps the address, so it is deleted when it lapses, by a job this shard schedules for itself (a root cron cannot list a shard's rows).
        await ctx.scheduler.runAt(expiresAt, internal.clients.dropExpired, { email, organizationId }, { shardKey: organizationId });
        await Promise.all(invites.filter((row) => row.expiresAt <= ctx.now && row._id !== holdId).map(async (row) => ctx.db.delete("client_invites", row._id)));
        await recordActivity(ctx, { action: "client.invited", actorId: userId, meta: { clientId: String(client._id) }, organizationId, subjectId: String(holdId), subjectType: "client" });
        ctx.log.info("client.invited", { clients: clientIds.length, organizationId });

        return { added, expiresAt };
    });

/**
 * Gives up an invitation that was held and not sent (the mail or better-auth refused it), or withdraws one. With a `clientId` it
 * takes back what the failed `invite` call added and nothing else: `added` is that call's answer, and without `added: true` the
 * hold stays as it was, since an earlier invitation may rely on it. Without a `clientId` the whole hold goes.
 */
export const cancelInvite = rlsMutation
    .input({ added: v.optional(v.boolean()), clientId: v.optional(v.id("clients")), email: v.string().max(254) })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args, ctx }): Promise<null> => {
        const { organizationId } = await requireAction(ctx, "clients.manage");
        const email = normalise(args.email);

        if (args.clientId !== undefined && args.added !== true) {
            return null;
        }

        const row = args.clientId === undefined ? null : await ctx.db.query("client_invites").withIndex("byOrgEmail", (q) => q.eq("organizationId", organizationId).eq("email", email)).first();
        const left = (row?.clientIds ?? []).filter((id) => id !== args.clientId);

        // Giving up one client's invitation keeps the hold the address has for other clients, which may have been sent already.
        if (row !== null && args.clientId !== undefined && left.length > 0) {
            await ctx.db.patch("client_invites", row._id, { clientIds: left });
        } else {
            await dropInviteRow(ctx, organizationId, email);
        }

        ctx.log.info("client.invite_dropped", { organizationId });

        return null;
    });

/**
 * Makes a client member of the organisation a contact of one more client, with no invitation: for a person who is a client already,
 * whom better-auth will not invite a second time. The same checks as an invitation, in one mutation (`addContactChecked`): the plan,
 * the client, and the caps. The person is checked here first, since the shard cannot read better-auth's members: they must be a
 * member of THIS organisation (the caller's active one) with the client role and no other, so staff and users of other
 * organisations are refused.
 */
export const addContact = action
    .input({ clientId: v.id("clients"), userId: v.string().max(128) })
    .use(rateLimit((ctx) => actionRateLimiter(ctx, CLIENT_WRITE_LIMITS), "write", { key: byCaller }))
    .action(async ({ args, ctx }): Promise<null> => {
        const { organizationId, userId: actorId } = await requireAction(ctx, "clients.manage");
        const role = await memberRoleOf(organizationId, args.userId);

        if (role === null || role.trim() !== CLIENT_ROLE) {
            throw new LunoraError("NOT_FOUND", "this person is not a client of the organization: invite them");
        }

        return ctx.runMutation(internal.clients.addContactChecked, { actorId, clientId: args.clientId, organizationId, userId: args.userId });
    });

/** The write behind `addContact`, after the person was checked: the plan, the client and the caps, held in this one mutation. */
export const addContactChecked = rlsInternalMutation
    .input({ actorId: v.string(), clientId: v.id("clients"), organizationId: v.string(), userId: v.string() })
    .mutation(async ({ args: { actorId, clientId, organizationId, userId }, ctx }): Promise<null> => {
        requireShard(ctx, organizationId);
        const settings = await requireClientPlan(ctx, organizationId);

        const [client, { holds }, known] = await Promise.all([
            ownClient(ctx, organizationId, clientId),
            holdsOf(ctx, organizationId),
            ctx.db
                .query("client_contacts")
                .withIndex("byClientUser", (q) => q.eq("clientId", clientId).eq("userId", userId))
                .first(),
        ]);

        if (known !== null) {
            return null;
        }

        const problem = capsProblem({ caps: effectiveCaps(settings), clientId: String(client._id), exceptUserId: userId, holds, now: ctx.now });

        if (problem !== undefined) {
            throw new LunoraError("UNPROCESSABLE", CAP_MESSAGE[problem]);
        }

        await ctx.db.insert("client_contacts", { clientId: client._id, createdAt: ctx.now, organizationId, userId });
        await recordActivity(ctx, { action: "client.contact_added", actorId, meta: { clientId: String(client._id) }, organizationId, subjectId: userId, subjectType: "client" });
        ctx.log.info("client.contact_added", { organizationId });

        return null;
    });

/**
 * Takes a client from a person: their contact row for it goes. Answers how many clients they are a contact of still; with none the
 * screen removes them from the organisation, which ends their access.
 */
export const removeContact = rlsMutation
    .input({ clientId: v.id("clients"), userId: v.string().max(128) })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args, ctx }): Promise<{ remaining: number }> => {
        const { organizationId, userId: actorId } = await requireAction(ctx, "clients.manage");
        const client = await ownClient(ctx, organizationId, args.clientId);
        const contact = await ctx.db
            .query("client_contacts")
            .withIndex("byClientUser", (q) => q.eq("clientId", client._id).eq("userId", args.userId))
            .first();

        if (contact === null) {
            throw new LunoraError("NOT_FOUND", "contact not found");
        }

        await ctx.db.delete("client_contacts", contact._id);
        await recordActivity(ctx, { action: "client.contact_ended", actorId, meta: { clientId: String(client._id) }, organizationId, subjectId: args.userId, subjectType: "client" });

        const left = await ctx.db
            .query("client_contacts")
            .withIndex("byOrgUser", (q) => q.eq("organizationId", organizationId).eq("userId", args.userId))
            .take(OWN_CONTACTS);

        ctx.log.info("client.contact_removed", { organizationId });

        return { remaining: left.length };
    });

/** One line of a client's contact history: who did what to whom, as ids; the screen puts the names to them. */
export interface ContactHistoryRow {
    action: "client.contact_added" | "client.contact_ended" | "client.invited" | "client.joined";
    actorId: string;
    at: number;
    /** The person the entry is about; none for an invitation, whose subject is the hold on an address. */
    subjectId?: string;
}

const HISTORY_ACTIONS = ["client.contact_added", "client.contact_ended", "client.invited", "client.joined"] as const satisfies readonly ContactHistoryRow["action"][];
/** How many lines the client's page shows. */
const CONTACT_HISTORY = 20;
/** How many of each kind of entry, newest first, are read before the client's own are kept: other clients' entries share them. */
const HISTORY_SCAN = 100;

/**
 * Who added or ended whose access to this client, newest first, read from the organisation's activity entries: the latest
 * `HISTORY_SCAN` of each of the four kinds, of which the client's are kept. Other entries of the feed (checks, findings) do not
 * crowd them out; the entries of many other clients can, on an organisation with a great many changes. Owners and admins.
 */
export const history = rlsQuery.input({ clientId: v.id("clients") }).query(async ({ args, ctx }): Promise<ContactHistoryRow[]> => {
    const { organizationId } = await requireAction(ctx, "clients.manage");
    const client = await ownClient(ctx, organizationId, args.clientId);
    const rows = await Promise.all(
        HISTORY_ACTIONS.map(async (action) =>
            ctx.db
                .query("saas_activity")
                .withIndex("byOrgActionCreatedAt", (q) => q.eq("organizationId", organizationId).eq("action", action))
                .order("desc")
                .take(HISTORY_SCAN),
        ),
    );

    return rows
        .flat()
        .filter((row) => (row.meta as { clientId?: unknown } | undefined)?.clientId === String(client._id))
        .toSorted((a, b) => b.createdAt - a.createdAt)
        .slice(0, CONTACT_HISTORY)
        .map((row) => ({
            action: row.action as ContactHistoryRow["action"],
            actorId: row.actorId,
            at: row.createdAt,
            ...(row.action === "client.invited" || row.subjectId === undefined ? {} : { subjectId: row.subjectId }),
        }));
});

/*
 * Internal: the organisation's hooks (`lunora/auth/index.ts`) call these on the organisation's shard. A client invitation that
 * has no live hold, or whose organisation has since lost the plan, is refused when it is sent and again when it is accepted.
 */

/** Refuses (`FORBIDDEN`) unless a live hold for `email` that names a client exists and the plan has client access. */
export const checkInvite = rlsInternalQuery.input({ email: v.string(), organizationId: v.string() }).query(async ({ args: { email, organizationId }, ctx }): Promise<null> => {
    requireShard(ctx, organizationId);

    const row = await ctx.db
        .query("client_invites")
        .withIndex("byOrgEmail", (q) => q.eq("organizationId", organizationId).eq("email", normalise(email)))
        .first();

    if (row === null || row.expiresAt <= ctx.now || row.clientIds.length === 0) {
        throw new LunoraError("FORBIDDEN", "invite a client from the client's page: the client comes first");
    }

    if (!(await orgPlan(ctx, organizationId)).plan.limits.whiteLabel) {
        throw new LunoraError("FORBIDDEN", "client access is part of the Agency plan");
    }

    return null;
});

/** An invitation was accepted: the person is a contact of the invitation's clients from now on, next to any they had. */
export const activate = rlsInternalMutation
    .input({ email: v.string(), organizationId: v.string(), userId: v.string() })
    .mutation(async ({ args: { email, organizationId, userId }, ctx }): Promise<{ clients: number }> => {
        requireShard(ctx, organizationId);

        const [held, mine] = await Promise.all([
            ctx.db
                .query("client_invites")
                .withIndex("byOrgEmail", (q) => q.eq("organizationId", organizationId).eq("email", normalise(email)))
                .first(),
            ctx.db
                .query("client_contacts")
                .withIndex("byOrgUser", (q) => q.eq("organizationId", organizationId).eq("userId", userId))
                .take(OWN_CONTACTS),
        ]);

        if (held === null) {
            return { clients: 0 };
        }

        // A client deleted since the invitation was sent is skipped: nothing points at a client that is gone.
        const kept = (await Promise.all(held.clientIds.map(async (clientId) => ctx.db.get("clients", clientId)))).filter((row): row is Doc<"clients"> => row !== null && row.organizationId === organizationId);
        const known = new Set(mine.map((row) => String(row.clientId)));

        const added = kept.filter((row) => !known.has(String(row._id)));

        await Promise.all(added.map(async (row) => ctx.db.insert("client_contacts", { clientId: row._id, createdAt: ctx.now, organizationId, userId })));
        await Promise.all(added.map(async (row) => recordActivity(ctx, { action: "client.joined", actorId: userId, meta: { clientId: String(row._id) }, organizationId, subjectId: userId, subjectType: "client" })));
        await ctx.db.delete("client_invites", held._id);
        ctx.log.info("client.accepted", { clients: kept.length, organizationId });

        return { clients: kept.length };
    });

/** An invitation was cancelled or rejected, or never sent: its hold goes. */
export const dropInvite = rlsInternalMutation.input({ email: v.string(), organizationId: v.string() }).mutation(async ({ args: { email, organizationId }, ctx }): Promise<null> => {
    requireShard(ctx, organizationId);
    await dropInviteRow(ctx, organizationId, normalise(email));

    return null;
});

/** A hold lapsed: its address goes. A hold renewed since then has a later end and stays; so does one that is not yet over. */
export const dropExpired = rlsInternalMutation.input({ email: v.string(), organizationId: v.string() }).mutation(async ({ args: { email, organizationId }, ctx }): Promise<{ dropped: boolean }> => {
    requireShard(ctx, organizationId);

    const row = await ctx.db
        .query("client_invites")
        .withIndex("byOrgEmail", (q) => q.eq("organizationId", organizationId).eq("email", normalise(email)))
        .first();

    if (row === null || row.expiresAt > ctx.now) {
        return { dropped: false };
    }

    await ctx.db.delete("client_invites", row._id);

    return { dropped: true };
});

/**
 * A client is gone (removed, left, or their account was deleted): every client and website they saw goes at once. With `removed`,
 * the feed says so for the owners and admins (`actorId` is the client who left, or `"system"` for a removal by staff).
 */
export const clear = rlsInternalMutation
    .input({ actorId: v.optional(v.string()), organizationId: v.string(), removed: v.boolean(), userId: v.string() })
    .mutation(async ({ args: { actorId, organizationId, removed, userId }, ctx }): Promise<{ cleared: number }> => {
        requireShard(ctx, organizationId);

        const ended = await dropContacts(ctx, organizationId, userId);

        await Promise.all(ended.map(async (clientId) => recordActivity(ctx, { action: "client.contact_ended", actorId: actorId ?? "system", meta: { clientId }, organizationId, subjectId: userId, subjectType: "client" })));

        if (removed) {
            await recordActivity(ctx, { action: "client.removed", actorId: actorId ?? "system", organizationId, subjectId: userId, subjectType: "client" });
            ctx.log.info("client.removed", { organizationId });
        }

        return { cleared: ended.length };
    });

/** A client signed in: the owners and admins see it in the feed. Only a person who has client access leaves an entry. */
export const recordSignIn = rlsInternalMutation.input({ organizationId: v.string(), userId: v.string() }).mutation(async ({ args: { organizationId, userId }, ctx }): Promise<null> => {
    requireShard(ctx, organizationId);
    await recordActivity(ctx, { action: "client.signed_in", actorId: userId, organizationId, subjectId: userId, subjectType: "client" });
    ctx.log.info("client.signed_in", { organizationId });

    return null;
});

/*
 * What a client sees. Each read answers a reduced shape: no recipients, issue targets, verification tokens, assignees, notes or
 * plan numbers, only what the client view shows.
 */

export interface ClientRun {
    at: number;
    counts?: { high: number; low: number; medium: number };
    newCount: number;
    partial: boolean;
    runId: string;
    state: "complete" | "failed" | "partial" | "running";
}

export interface ClientSite {
    address: string;
    host: string;
    language: "de" | "en";
    lastRun?: ClientRun;
    name: string;
    paused: boolean;
    siteId: string;
}

const runOf = (run: Doc<"runs">): ClientRun => ({
    at: run.startedAt,
    ...(run.counts === undefined ? {} : { counts: run.counts }),
    newCount: run.diff?.new.length ?? 0,
    partial: run.state === "partial",
    runId: String(run._id),
    state: run.state,
});

const siteOf = (site: Doc<"sites">): ClientSite => ({
    address: site.address,
    host: site.host,
    language: site.language,
    ...(site.lastRun === undefined ? {} : { lastRun: { at: site.lastRun.at, ...(site.lastRun.counts === undefined ? {} : { counts: site.lastRun.counts }), newCount: site.lastRun.newCount, partial: site.lastRun.partial, runId: String(site.lastRun.runId), state: site.lastRun.state } }),
    name: site.name,
    paused: site.paused,
    siteId: String(site._id),
});

/** The client's sites and the agency's branding for the view's header: the websites of every client they are a contact of. */
export const sites = rlsQuery.query(async ({ ctx }): Promise<{ branding: Branding | null; sites: ClientSite[] }> => {
    const { organizationId, userId } = await requireClientAccess(ctx);
    const contacts = await ctx.db
        .query("client_contacts")
        .withIndex("byOrgUser", (q) => q.eq("organizationId", organizationId).eq("userId", userId))
        .take(OWN_CONTACTS);
    const ofClients = await Promise.all(
        contacts.map(async (row) =>
            ctx.db
                .query("sites")
                .withIndex("byOrgClientId", (q) => q.eq("organizationId", organizationId).eq("clientId", row.clientId))
                .take(MAX_SITES),
        ),
    );

    return {
        branding: await brandingFor(ctx, organizationId),
        sites: ofClients
            .flat()
            .filter((row) => row.organizationId === organizationId)
            .toSorted((a, b) => a.name.localeCompare(b.name))
            .map((row) => siteOf(row)),
    };
});

/** One of the client's sites with its latest checks, newest first. */
export const site = rlsQuery.input({ siteId: v.id("sites") }).query(async ({ args: { siteId }, ctx }): Promise<{ runs: ClientRun[]; site: ClientSite }> => {
    const { site: own } = await requireClientSite(ctx, siteId);
    const runs = await ctx.db
        .query("runs")
        .withIndex("bySite", (q) => q.eq("siteId", siteId))
        .order("desc")
        .take(HISTORY);

    return { runs: runs.filter((entry) => entry.state !== "running").map((entry) => runOf(entry)), site: siteOf(own) };
});

/**
 * A run the client may read: the caller is a client of an organisation with the plan first (so an outsider learns nothing from
 * a missing run), then the run, whose site `requireClientSite` checks next. A run that is not there and one of an unassigned
 * site answer alike.
 */
const clientRun = async (ctx: QueryCtx, runId: Id<"runs">): Promise<Doc<"runs">> => {
    const { organizationId } = await requireClientAccess(ctx);
    const found = await ctx.db.get("runs", runId);

    if (!found || found.organizationId !== organizationId) {
        throw new LunoraError("NOT_FOUND", "run not found");
    }

    return found;
};

/** One check's report, with the findings carried over from earlier checks, as the shared report page reads it. */
export const run = rlsQuery.input({ runId: v.id("runs") }).query(async ({ args: { runId }, ctx }): Promise<{ branding: Branding | null; report: string; run: ClientRun; siteId: string; siteName: string }> => {
    const found = await clientRun(ctx, runId);
    const { organizationId, site: own } = await requireClientSite(ctx, found.siteId);
    const stored = await ctx.db
        .query("run_reports")
        .withIndex("byRun", (q) => q.eq("runId", runId))
        .first();

    if (stored === null) {
        throw new LunoraError("NOT_FOUND", "run not found");
    }

    return { branding: await brandingFor(ctx, organizationId), report: await reportWithCarried(ctx, found, stored.json), run: runOf(found), siteId: String(own._id), siteName: own.name };
});

/** The status of each finding of the site that was triaged: the anchor and the status, and when a later check set "fixed" (`verifiedAt`), but nothing of who or why. */
export const findings = rlsQuery.input({ siteId: v.id("sites") }).query(async ({ args: { siteId }, ctx }): Promise<{ anchor: string; status: FindingStatus; verifiedAt: number | null }[]> => {
    const { organizationId } = await requireClientSite(ctx, siteId);
    const rows = await ctx.db
        .query("finding_states")
        .withIndex("bySiteAnchor", (q) => q.eq("siteId", siteId))
        .take(STATES);

    return rows.filter((row) => row.organizationId === organizationId).map((row) => ({ anchor: row.anchor, status: row.status, verifiedAt: row.verifiedAt ?? null }));
});

/** The findings of one check as a CSV file, the client's download of the report. Under the plan's export gate, like the staff's. */
export const exportCsv = rlsQuery.input({ runId: v.id("runs") }).query(async ({ args: { runId }, ctx }): Promise<{ csv: string; filename: string }> => {
    const found = await clientRun(ctx, runId);
    const { organizationId, site: own } = await requireClientSite(ctx, found.siteId);

    if (!(await orgPlan(ctx, organizationId)).plan.limits.reportExport) {
        throw planLimitError("report export is part of the Pro and Agency plans");
    }

    const stored = await ctx.db
        .query("run_reports")
        .withIndex("byRun", (q) => q.eq("runId", runId))
        .first();
    const report = stored === null ? undefined : readReport(await reportWithCarried(ctx, found, stored.json));

    if (report === undefined) {
        throw new LunoraError("NOT_FOUND", "run not found");
    }

    const states = await ctx.db
        .query("finding_states")
        .withIndex("bySiteAnchor", (q) => q.eq("siteId", own._id))
        .take(STATES);
    const stateOf = new Map(states.filter((row) => row.organizationId === organizationId).map((row) => [row.anchor, row]));
    const csv = findingsCsv(
        own.language,
        await appBaseUrl(ctx),
        // The agency's own name for its customer stays with the agency.
        report.findings.map((finding) => {
            const state = stateOf.get(anchorOf(finding));

            return { clientName: null, finding, runId: String(runId), siteId: String(own._id), siteName: own.name, status: state?.status, verifiedAt: state?.verifiedAt };
        }),
    );

    // lunora-advisor-exempt nondeterministic_query_mutation -- the date is built from the stored run, not the clock
    return { csv, filename: csvFilename(own.host, new Date(found.startedAt).toISOString().slice(0, 10)) };
});
