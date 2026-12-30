/**
 * Auth instance + request handler — added by `lunora registry add auth`.
 *
 * This file is YOURS: it's copied into your project so you own and edit it.
 * `@lunora/auth` is a thin wrapper over better-auth — `createAuth(options)` is
 * `betterAuth(options)` with a clearer error when `secret` is missing, and it
 * passes every better-auth option (`socialProviders`, `plugins`, `session`, …)
 * straight through. See https://www.better-auth.com/docs for the full surface.
 *
 * What this exports:
 *   - `authOptions(env)` — the better-auth options: email/password with
 *     verification, and the `organization()` + `admin()` plugins the kit's
 *     tenancy runs on. `lunora/server.ts` hands it to `.auth({ d1, options })`,
 *     which builds the request instance over `lunoraD1Adapter`, builds the
 *     migration instance over raw D1 from THE SAME options (so the plugin tables
 *     and columns are migrated too), and serves `/api/auth/*`.
 *   - `getAuth(env)` — a memoized instance over the same options, for the two
 *     reads `.auth()` does not expose: the session + member lookup in
 *     `resolveIdentity`, and the member count the organization hooks project.
 */
import type { LunoraAuth, LunoraAuthOptions } from "@lunora/auth";
import { createAuth, isDevEnvironment, lunoraD1Adapter } from "@lunora/auth";
import { admin, captcha, organization, uiConfig } from "@lunora/auth/plugins";
import { isLunoraError } from "@lunora/errors";
import { createMailerFromEnv } from "@lunora/mail";
import { APIError, createAuthEndpoint, createAuthMiddleware, getSessionFromCtx, sessionMiddleware } from "better-auth/api";
import type { ShardNamespaceLike } from "lunorash/runtime";
import { createShardClient } from "lunorash/runtime";

import { internal } from "../_generated/internal.js";
import { deleteAccountMail, invitationMail, ownershipMail, resetMail, verificationMail } from "../lib/account-mail.js";
import type { AccountDeletionPreview, TeamMember } from "../lib/account-organizations.js";
import { isOwner, successorsOf } from "../lib/account-organizations.js";
import { consoleLog, COUNT_WAIT_MS, countSafely } from "../lib/count-event.js";
import type { Metric } from "../lib/metrics.js";
import { errorCodeOf, logFailure } from "../lib/failure.js";
import { mailLocale, personLocale, storedLocale } from "../lib/mail-locale.js";
import { API_CONFIG_ID, apiKeyPlugin } from "../api/auth.js";
import { CAPTCHA_ACTION, CAPTCHA_ENDPOINTS } from "../auth-ui/core/captcha-endpoints.js";
import { isMcpEnabled } from "../mcp/catalog.js";
import { mcpPlugins } from "../mcp/auth.js";
import { can, CLIENT_ROLE, isClientRole } from "../lib/permissions.js";
import type { TokenAdapter } from "../lib/token-rows.js";
import { dropMemberTokens as dropTokens } from "../lib/token-rows.js";
import { ROOT_SHARD } from "../lib/platform-admin.js";
import { recordAcceptance, requireBusinessConfirmation } from "../lib/require-business.js";
import { mayCreateOrganization, RANGE_LIMIT_MESSAGE } from "../lib/range-cap.js";
import { hostnameOf } from "../lib/turnstile.js";
import { hashVisitor } from "../lib/visitor-hash.js";
import { organizationAccess, organizationRoles } from "../lib/org-roles.js";
import { isCode } from "../lib/referral.js";
import { INVITATION_EXPIRES_SECONDS } from "../seats.js";
import { AUTH_RATE_LIMITS, authRateLimitRules, CLIENT_IP_HEADERS, rateLimitWindowsPlugin } from "./limits.js";

/**
 * The Worker env bindings this module needs. Lunora generates a richer `Env`
 * for your project; this is the minimal slice `buildAuth` reads. `DB` is your
 * D1 binding (declared in `wrangler.jsonc`); better-auth accepts a D1Database
 * directly as its `database`.
 */
export interface AuthEnv {
    /** better-auth encryption secret (min 32 chars). Set as a secret. */
    BETTER_AUTH_SECRET: string;
    /** Public base URL of your app, e.g. "http://localhost:8787". */
    BETTER_AUTH_URL?: string;
    /** `1` turns the Turnstile check on for sign-up, sign-in and password reset (`CAPTCHA_ENDPOINTS`). On in production (`wrangler.jsonc`); never in development (`WORKER_ENV=development`), where the local client has no widget. */
    AUTH_CAPTCHA?: string;
    /** Cloudflare D1 binding better-auth persists users/sessions into. */
    DB: unknown;
    /** The shard namespace — the organization hooks write the admin projection through it. */
    SHARD: ShardNamespaceLike;
    /** Turnstile secret key; with `AUTH_CAPTCHA=1` it guards the routes in `CAPTCHA_ENDPOINTS`. */
    TURNSTILE_SECRET?: string;
    /** `1` turns the MCP server's OAuth provider and personal tokens on (`lunora/mcp/auth.ts`). Off by default. */
    MCP_ENABLED?: string;
    /** `development` on a local stack (`.dev.vars`); the bot check is not added there. Never set in production. */
    WORKER_ENV?: string;
}

// The routes behind the bot check: exactly the three the sign-in kit attaches its token to (`captchaHeaders()` in `lunora/auth-ui/client.ts`
// has no other list). Creating an organisation is left out on purpose: its page is not an auth view, so no widget runs there and every
// call would be refused; it needs a signed-in account and has its own per-address cap (`lunora/lib/range-cap.ts`).
export { CAPTCHA_ENDPOINTS };

// The per-address limits of sign-up, sign-in and password reset (the three routes behind the bot check), the rules built from them and the plugin that keeps their
// counters from being pruned early live in `./limits.ts`; they are re-exported here, so a caller keeps importing them from this module.
export { AUTH_RATE_LIMITS, authRateLimitRules, rateLimitWindowsPlugin };

/** One person may create this many organizations, so the Free plan cannot be multiplied (plan 009, Part 3c). */
const ORGANIZATION_LIMIT = 3;

/**
 * Send a transactional auth email (verification link, password reset) through
 * `@lunora/mail`. In a dev environment this is captured into the studio's Mail
 * inbox; in production it delivers via the `SEND_EMAIL` binding (or
 * `RESEND_API_KEY`). `createMailerFromEnv` owns the capture-vs-deliver decision,
 * so auth mail behaves exactly like `api.mail.sendEmail`.
 *
 * If mail isn't set up yet (`MAIL_FROM` unset — you haven't run `lunora add
 * email`), the link is logged to the console **in development only** so sign-up
 * / reset still work before you wire mail. In production this fails closed: auth
 * links are bearer credentials, so we throw rather than write them to Worker
 * logs where anyone with log access could use them to take over the account.
 * Cast through the full `env` since the mailer reads bindings (`SHARD`,
 * `SEND_EMAIL`) and vars (`MAIL_FROM`) outside {@link AuthEnv}'s slice.
 *
 * `html` is optional so the `auth-emails` registry item's recipe compiles as
 * documented: `renderEmail(<ResetPasswordEmail … />)` returns `{ html, text }`
 * and both are passed straight through to `@lunora/mail`.
 */
const sendAuthEmail = async (env: AuthEnv, message: { html?: string; subject: string; text: string; to: string }): Promise<void> => {
    const fullEnv = env as unknown as Record<string, unknown>;

    if (typeof fullEnv["MAIL_FROM"] !== "string") {
        if (!isDevEnvironment(fullEnv)) {
            // Production with no mailer configured — never log the link (it's a
            // bearer credential). Fail loudly so the deploy gets mail wired up.
            throw new Error(
                "auth: mail is not configured (`MAIL_FROM` unset) — run `lunora add email` before deploying. Refusing to log auth links in production.",
            );
        }

        // Dev only — surface the link so the flow still works. Run `lunora add email`.
        // eslint-disable-next-line no-console -- dev fallback: surface the auth link when no mailer is set up
        console.log(`[auth] email → ${message.to}: ${message.subject}\n${message.text}`);

        return;
    }

    const cloudflareSend = async (from: string, to: string, raw: string): Promise<void> => {
        const { EmailMessage } = await import("cloudflare:email");
        const binding = fullEnv["SEND_EMAIL"] as { send: (m: InstanceType<typeof EmailMessage>) => Promise<void> } | undefined;

        if (binding === undefined) {
            throw new Error("auth: no SEND_EMAIL binding to deliver mail — run `lunora add email` or set RESEND_API_KEY.");
        }

        await binding.send(new EmailMessage(from, to, raw));
    };

    // Only hand over `cloudflareSend` when the binding exists: `createMailerFromEnv`
    // prefers it over `RESEND_API_KEY` whenever it is supplied, so passing it
    // unconditionally would make a Resend-only deployment (no `SEND_EMAIL`
    // binding) throw inside `cloudflareSend` instead of falling back to Resend.
    await createMailerFromEnv(fullEnv, fullEnv["SEND_EMAIL"] === undefined ? {} : { cloudflareSend }).send(message);
};

/**
 * Per-isolate memoized instance for {@link getAuth}. Cloudflare reuses the same
 * `env` bindings across invocations within an isolate, so building once avoids
 * reconstructing better-auth (and its adapter) on every request.
 */
let cached: LunoraAuth | undefined;

/**
 * Get (or lazily build) this isolate's instance over {@link authOptions}.
 *
 * ponytail: this is a second instance beside the one `.auth()` builds for
 * `/api/auth/*` — same options, same D1, so the only cost is one construction
 * per isolate. Drop it if `.auth()` ever hands its instance to `.extend()`.
 */
export const getAuth = (env: AuthEnv): LunoraAuth => {
    cached ??= createAuth({ ...authOptions(env), database: lunoraD1Adapter(env.DB as never) });

    return cached;
};

/** The organisation fields every hook carries. */
interface OrganizationRecord {
    id: string;
    name: string;
    slug: string;
}

/** Upper bound on write-then-recount rounds in {@link projectOrganization}. */
const MAX_PROJECTION_ROUNDS = 3;

/**
 * Project one organisation into `saas_organizations` — the `.global()` table the
 * admin screen reads and the billing page takes its seat count from.
 *
 * Through `createShardClient`, the supported way for Worker code (this runs
 * inside better-auth's `/api/auth/*` handler, not a Lunora function) to call an
 * `internal` function. It is a system caller, which is what an internal
 * mutation needs; `saas_organizations` is `.global()`, so the root shard it
 * lands on reaches the same D1 table every other shard does.
 *
 * The member count is re-read rather than kept as a delta, so a missed or
 * repeated hook cannot leave the number permanently off by one. Two hooks can
 * overlap, though, and the one that counted first can write last — so after each
 * write the count is taken again, and written again if it moved. Whichever write
 * lands last was followed by a recount, which converges on the real number; the
 * rounds are capped so a membership storm cannot hold the request open. A
 * failure is logged and swallowed: better-auth has already committed the change,
 * so failing the request would tell the user their organisation was not created
 * when it was. The next event for that organisation re-projects the whole row.
 */
const projectOrganization = async (env: AuthEnv, organization: OrganizationRecord, fields: { status?: string } = {}): Promise<void> => {
    try {
        const { adapter } = await getAuth(env).$context;
        const shard = createShardClient(env.SHARD, { shardKey: ROOT_SHARD });
        let written: number | undefined;

        for (let round = 0; round < MAX_PROJECTION_ROUNDS; round += 1) {
            // Clients take no seat (plan 027), so the billing page's meter counts the people who work in the organisation.
            const seats = await adapter.count({ model: "member", where: [{ field: "organizationId", value: organization.id }, { field: "role", operator: "ne", value: CLIENT_ROLE }] });

            if (seats === written) {
                break;
            }

            await shard.call(internal.saas.syncOrganization, {
                name: organization.name,
                organizationId: organization.id,
                seats,
                slug: organization.slug,
                ...fields,
            });
            written = seats;
        }
    } catch (error) {
        logFailure("saas.projection_failed", { error: errorCodeOf(error), organizationId: organization.id });
    }
};

/**
 * The language a person asked for when they created an organisation, kept from the `before` hook to `afterCreateOrganization`
 * (which gets no request): the trial's reminder mails go out in it. Both run in the same request.
 */
const creatorLocales = new Map<string, "de" | "en">();

/**
 * Gives a new organisation its Pro trial (plan 023). Best-effort like the projection: the organisation exists whatever
 * happens here, and a trial that could not start is simply not given.
 */
const startTrial = async (env: AuthEnv, organizationId: string, userId: string): Promise<void> => {
    const locale = creatorLocales.get(userId) ?? "de";

    creatorLocales.delete(userId);

    try {
        await createShardClient(env.SHARD, { shardKey: ROOT_SHARD }).call(internal.trials.start, { locale, organizationId, userId });
    } catch (error) {
        logFailure("trial.start_failed", { error: errorCodeOf(error), organizationId });
    }
};

/**
 * Adds one to a daily counter (`lunora/metrics.ts`). Never throws: the sign-up and the organisation exist whatever happens here, and a count
 * that could not be made is logged by its code and dropped.
 */
const countOnRoot = async (env: AuthEnv, metric: Metric): Promise<void> =>
    countSafely(consoleLog, metric, () => createShardClient(env.SHARD, { shardKey: ROOT_SHARD }).call(internal.metrics.increment, { at: Date.now(), metric }), COUNT_WAIT_MS);

/**
 * The acceptance of the terms and the business confirmation of a new organisation, written on its own shard
 * (`lunora/terms-acceptance.ts`, through `recordAcceptance`). When it cannot be written, the organisation is removed again: its members, the
 * organisation itself and its row in the admin projection, which the member hook has already filled. A failing undo is logged and does not
 * replace the error that caused it.
 */
const acceptanceHook = (env: AuthEnv): ReturnType<typeof recordAcceptance> =>
    recordAcceptance({
        record: async ({ companyName, organizationId, userId }) => {
            await createShardClient(env.SHARD, { shardKey: organizationId }).call(internal.terms_acceptance.record, { companyName, organizationId, userId });
        },
        undo: async (organizationId) => {
            try {
                const { adapter } = await getAuth(env).$context;
                const found = await adapter.findOne<OrganizationRecord>({ model: "organization", where: [{ field: "id", value: organizationId }] });

                await adapter.deleteMany({ model: "member", where: [{ field: "organizationId", value: organizationId }] });
                await adapter.delete({ model: "organization", where: [{ field: "id", value: organizationId }] });

                if (found !== null) {
                    await projectOrganization(env, found, { status: "deleted" });
                }
            } catch (error) {
                logFailure("terms.creation_undo_failed", { error: errorCodeOf(error), organizationId });
            }
        },
    });

/** The referral code a new organisation was created with: `metadata.ref`, as an object or as the JSON text it may be stored as. */
const referralCodeOf = (metadata: unknown): unknown => {
    try {
        const value = typeof metadata === "string" ? (JSON.parse(metadata) as unknown) : metadata;

        return typeof value === "object" && value !== null ? (value as Record<string, unknown>)["ref"] : undefined;
    } catch {
        return undefined;
    }
};

/**
 * Records that a new organisation came from a referral link (plan 023, step 2). The code is checked on the root shard; a code
 * of an organisation the creator belongs to, an unknown one and a blocked one record nothing. Never fails the creation.
 */
const startReferral = async (env: AuthEnv, organizationId: string, userId: string, metadata: unknown): Promise<void> => {
    const code = referralCodeOf(metadata);

    if (!isCode(code)) {
        return;
    }

    try {
        const root = createShardClient(env.SHARD, { shardKey: ROOT_SHARD });
        const referrerId = await root.call(internal.referrals.referrerOf, { code });

        if (referrerId === null) {
            return;
        }

        const { adapter } = await getAuth(env).$context;
        const own = await adapter.findOne({ model: "member", where: [{ field: "organizationId", value: referrerId }, { field: "userId", value: userId }] });

        if (own === null) {
            // The creator's address is kept to spot a referral made by the referrer's own people (the check runs when it pays).
            const creator = await adapter.findOne<{ email?: string | null }>({ model: "user", where: [{ field: "id", value: userId }] });

            await root.call(internal.referrals.attribute, { code, organizationId, ...(typeof creator?.email === "string" ? { creatorEmail: creator.email } : {}) });
        }
    } catch (error) {
        logFailure("referral.attribute_failed", { error: errorCodeOf(error), organizationId });
    }
};

/**
 * The organisation's seat cap. better-auth's `membershipLimit` checks it when a
 * member is added or an invitation is accepted, and {@link holdInvitationSeat}
 * when one is sent. The plan comes from billing on the root shard
 * (`payment:seatAllowance`); an unmetered plan has no cap. A failed lookup
 * throws, so the addition is refused rather than let through unchecked.
 */
const seatLimit = async (env: AuthEnv, organizationId: string): Promise<number> => {
    const allowance = await createShardClient(env.SHARD, { shardKey: ROOT_SHARD }).call(internal.payment.seatAllowance, { referenceId: organizationId });

    return allowance ?? Number.POSITIVE_INFINITY;
};

/** The members who take a seat: everyone but the clients, who are free (`lib/permissions.ts`). */
const countStaff = async (env: AuthEnv, organizationId: string): Promise<number> => {
    const { adapter } = await getAuth(env).$context;

    return adapter.count({ model: "member", where: [{ field: "organizationId", value: organizationId }, { field: "role", operator: "ne", value: CLIENT_ROLE }] });
};

/** A refusal from the organisation's shard, as better-auth's own: the shard client rebuilds the error from its wire form. */
const asRefusal = (error: unknown): unknown => (isLunoraError(error) && error.code === "FORBIDDEN" ? new APIError("FORBIDDEN", { message: error.message }) : error);

/**
 * Refuses a seat for a person who is not a client when the organisation's seats are all taken. better-auth counts every member
 * against `membershipLimit`; a client takes no seat, so that limit is lifted (below) and this runs in its place, when an invitation
 * is accepted and when a member is added.
 */
const requireSeat = async (env: AuthEnv, organizationId: string): Promise<void> => {
    const [limit, staff] = await Promise.all([seatLimit(env, organizationId), countStaff(env, organizationId)]);

    if (staff >= limit) {
        throw new APIError("FORBIDDEN", { code: "ORGANIZATION_MEMBERSHIP_LIMIT_REACHED", message: "every seat on this plan is taken: upgrade the plan to add more" });
    }
};

/** The roles of an invitation or a member, whole: a client has no other role, so `client` next to another is refused. */
const requireOnlyClient = (role: unknown): void => {
    if (typeof role === "string" && isClientRole(role) && role.trim() !== CLIENT_ROLE) {
        throw new APIError("FORBIDDEN", { message: "a client has no other role" });
    }
};

/** Whether the person is a client of the organisation, by their member row. */
const isClientOf = async (env: AuthEnv, userId: string, organizationId: string): Promise<boolean> => {
    const { adapter } = await getAuth(env).$context;
    const row = await adapter.findOne<{ role: string }>({ model: "member", where: [{ field: "userId", value: userId }, { field: "organizationId", value: organizationId }] });

    return row !== null && isClientRole(row.role);
};

/**
 * Takes the sites away from a client who is going (removed, leaving, account being deleted), on the organisation's shard, and for
 * a removal says so in the feed. It runs BEFORE the member row goes and it fails closed: if the shard cannot be reached the
 * removal does not happen. After the row is gone nothing could repair a miss, and a client's open socket keeps the role it
 * connected with: only the deleted rows stop it from reading the sites it had.
 */
const clearClient = async (env: AuthEnv, userId: string, organizationId: string, removed: boolean, actorId?: string): Promise<void> => {
    try {
        await createShardClient(env.SHARD, { shardKey: organizationId }).call(internal.clients.clear, { ...(actorId === undefined ? {} : { actorId }), organizationId, removed, userId });
    } catch (error) {
        logFailure("clients.clear_access_failed", { error: errorCodeOf(error), organizationId });

        throw new APIError("INTERNAL_SERVER_ERROR", { message: "could not end the client's access, so nothing was changed: try again" });
    }
};

/** Clears the sites of every organisation the person is a client of, before their account is deleted. */
const clearClientMemberships = async (env: AuthEnv, userId: string): Promise<void> => {
    const { adapter } = await getAuth(env).$context;
    const memberships = await adapter.findMany<{ organizationId: string; role: string }>({ model: "member", where: [{ field: "userId", value: userId }] });

    for (const { organizationId, role } of memberships) {
        if (isClientRole(role)) {
            // eslint-disable-next-line no-await-in-loop, react-doctor/async-await-in-loop -- a person is a client of a few organisations, one shard each
            await clearClient(env, userId, organizationId, false, userId);
        }
    }
};

/** Records that a client signed in, for the owners and admins. Best-effort: a sign-in never waits on the feed. */
const recordClientSignIn = async (env: AuthEnv, userId: string, organizationId: string): Promise<void> => {
    try {
        if (await isClientOf(env, userId, organizationId)) {
            await createShardClient(env.SHARD, { shardKey: organizationId }).call(internal.clients.recordSignIn, { organizationId, userId });
        }
    } catch (error) {
        logFailure("clients.sign_in_record_failed", { error: errorCodeOf(error), organizationId });
    }
};

/** Drops the hold of an invitation that was cancelled, rejected or never sent. A hold this misses is deleted when it lapses (`clients.dropExpired`, scheduled with the hold). */
const dropClientInvite = async (env: AuthEnv, organizationId: string, email: string, role: unknown): Promise<void> => {
    if (typeof role !== "string" || !isClientRole(role)) {
        return;
    }

    try {
        await createShardClient(env.SHARD, { shardKey: organizationId }).call(internal.clients.dropInvite, { email, organizationId });
    } catch (error) {
        logFailure("clients.invitation_hold_drop_failed", { error: errorCodeOf(error), organizationId });
    }
};

/**
 * What a client may ask of better-auth's organisation routes: the ones about their own memberships and invitations, and making an
 * organisation of their own. Every other
 * `/organization/*` route reads or changes the organisation's team (members and their addresses, invitations, roles, teams), and
 * is refused to a client of that organisation, whichever way the request names it (body, query, slug, or the active one).
 */
const CLIENT_ORGANIZATION_PATHS: ReadonlySet<string> = new Set([
    "/organization/accept-invitation",
    "/organization/check-slug",
    "/organization/create",
    "/organization/get-invitation",
    "/organization/leave",
    "/organization/list",
    "/organization/list-user-invitations",
    "/organization/reject-invitation",
    "/organization/set-active",
]);

const refuseClientOrganizationCall = async (env: AuthEnv, ctx: { body?: unknown; query?: unknown }, userId: string, activeOrganizationId: unknown): Promise<void> => {
    const { adapter } = await getAuth(env).$context;
    const named = [ctx.body, ctx.query].map((value) => (typeof value === "object" && value !== null ? (value as { organizationId?: unknown; organizationSlug?: unknown }) : {}));
    const ids = new Set<string>();

    for (const entry of named) {
        if (typeof entry.organizationId === "string") {
            ids.add(entry.organizationId);
        }
    }

    const slugs = named.flatMap((entry) => (typeof entry.organizationSlug === "string" ? [entry.organizationSlug] : []));
    const found = await Promise.all(slugs.map(async (slug) => adapter.findOne<{ id: string }>({ model: "organization", where: [{ field: "slug", value: slug }] })));

    for (const organization of found) {
        if (organization !== null) {
            ids.add(organization.id);
        }
    }

    if (typeof activeOrganizationId === "string") {
        ids.add(activeOrganizationId);
    }

    const clientOf = await Promise.all([...ids].map(async (organizationId) => isClientOf(env, userId, organizationId)));

    if (clientOf.includes(true)) {
        throw new APIError("FORBIDDEN", { message: "not available to a client" });
    }
};

/**
 * Reserve the seat an invitation to `email` would take, or refuse it. better-auth
 * checks `membershipLimit` only when an invitation is accepted, so without this an
 * owner could send invitations every invitee would then fail to accept. The hold
 * is taken in a mutation (`seats:holdInvitationSeat`), which is what keeps two
 * invitations racing for the last seat from both getting it.
 */
const holdInvitationSeat = async (env: AuthEnv, organizationId: string, email: string): Promise<void> => {
    const [limit, members] = await Promise.all([seatLimit(env, organizationId), countStaff(env, organizationId)]);

    try {
        await createShardClient(env.SHARD, { shardKey: ROOT_SHARD }).call(internal.seats.holdInvitationSeat, {
            email,
            limit: Number.isFinite(limit) ? limit : null,
            members,
            organizationId,
        });
    } catch (error) {
        // Structural: the shard client rebuilds the refusal from its wire form, not as this module's class.
        if (isLunoraError(error) && error.code === "FORBIDDEN") {
            throw new APIError("FORBIDDEN", { message: error.message });
        }

        throw error;
    }
};

/**
 * Give back an invitation's seat once it is accepted (the member now counts),
 * rejected or cancelled. Best-effort: better-auth has already committed the
 * change, and a hold that is not released lapses with its invitation.
 */
const releaseInvitationSeat = async (env: AuthEnv, organizationId: string, email: string): Promise<void> => {
    try {
        await createShardClient(env.SHARD, { shardKey: ROOT_SHARD }).call(internal.seats.releaseInvitationSeat, { email, organizationId });
    } catch (error) {
        logFailure("seats.invitation_release_failed", { error: errorCodeOf(error), organizationId });
    }
};

/**
 * Refuses an organisation from an address range that has already created its share today (`lib/range-cap.ts`). A counter that
 * cannot be reached refuses nothing: the cap is an abuse limit, and sign-up must not stop with the counter. The same holds without the secret that keys the range
 * (`lib/visitor-hash.ts`): nothing is counted, and no clear address is stored in its place.
 */
const checkRangeCap = async (env: AuthEnv, ctx: { path: string; request?: Request | undefined }): Promise<void> => {
    const take = async (key: string, limit: number, windowMs: number): Promise<boolean> =>
        (await createShardClient(env.SHARD, { shardKey: ROOT_SHARD }).call(internal.abuse.take, { key, limit, windowMs })).allowed;
    const ip = ctx.request?.headers.get("cf-connecting-ip") ?? undefined;

    if (!(await mayCreateOrganization({ ip, path: ctx.path }, take, (range) => hashVisitor(env.BETTER_AUTH_SECRET, range)).catch(() => true))) {
        throw new APIError("TOO_MANY_REQUESTS", { code: "ORGANIZATION_RANGE_LIMIT", message: RANGE_LIMIT_MESSAGE });
    }
};

/**
 * Tell each organisation of `memberId` that a platform admin started or stopped acting as them. Best-effort and
 * after the fact, like the other projections here: the impersonation has already happened, and failing the
 * request would strand an admin inside someone else's session. A failure is logged.
 */
const recordSupportAccess = async (env: AuthEnv, action: "support.impersonation_started" | "support.impersonation_stopped", adminId: string, memberId: string): Promise<void> => {
    try {
        const { adapter } = await getAuth(env).$context;
        const memberships = await adapter.findMany<{ organizationId: string }>({ model: "member", where: [{ field: "userId", value: memberId }] });

        await Promise.all(
            memberships.map(async ({ organizationId }) =>
                createShardClient(env.SHARD, { shardKey: organizationId }).call(internal.team.recordSupportAccess, { action, adminId, memberId, organizationId }),
            ),
        );
    } catch (error) {
        logFailure("team.support_access_record_failed", { action, error: errorCodeOf(error) });
    }
};

/** Whether the user is staff of the organisation: a member row that is not a client's (a client has no MCP grant). */
const isMemberOf = async (env: AuthEnv, userId: string, organizationId: string): Promise<boolean> => {
    const { adapter } = await getAuth(env).$context;
    const row = await adapter.findOne<{ role: string }>({ model: "member", where: [{ field: "userId", value: userId }, { field: "organizationId", value: organizationId }] });

    return row !== null && !isClientRole(row.role);
};

/**
 * Revoking a program's consent also ends its tokens. The provider only deletes the consent row, and its refresh grant never
 * looks at consent, so an old refresh token would mint access tokens again, with its old scopes, once the person approved
 * the same client anew. Only the person's own consent; the provider checks that again before it deletes.
 */
const revokeConsentTokens = async (env: AuthEnv, userId: string, consentId: unknown): Promise<void> => {
    if (typeof consentId !== "string" || consentId === "") {
        return;
    }

    const { adapter } = await getAuth(env).$context;
    const consent = await adapter.findOne<{ clientId: string; referenceId?: string | null; userId: string }>({ model: "oauthConsent", where: [{ field: "id", value: consentId }] });

    if (consent?.userId !== userId) {
        return;
    }

    const where = [
        { field: "userId", value: userId },
        { field: "clientId", value: consent.clientId },
        ...(consent.referenceId ? [{ field: "referenceId", value: consent.referenceId }] : []),
    ];

    await Promise.all(["oauthRefreshToken", "oauthAccessToken"].map(async (model) => adapter.deleteMany({ model, where })));
    // The client was in use until now: it counts as unused from here, not from when it registered (`pruneUnusedClients`).
    await adapter.update({ model: "oauthClient", update: { updatedAt: new Date() }, where: [{ field: "clientId", value: consent.clientId }] }).catch(() => undefined);
    await countOnRoot(env, "assistant_disconnected");
};

/** Deletes an organisation's API keys when the organisation is deleted: a key of a deleted organisation must not wait for a new one with the same id. */
const dropOrganizationKeys = async (env: AuthEnv, organizationId: string): Promise<void> => {
    try {
        const { adapter } = await getAuth(env).$context;

        await adapter.deleteMany({ model: "apikey", where: [{ field: "referenceId", value: organizationId }, { field: "configId", value: API_CONFIG_ID }] });
    } catch (error) {
        logFailure("auth.organization_keys_drop_failed", { error: errorCodeOf(error), organizationId });
    }
};

/**
 * Deletes a person's personal tokens for one organisation when they leave it or lose the right to make tokens. Such a token
 * already stops working (the MCP layer re-checks the role), but would start again if the person came back as an admin.
 */
const dropMemberTokens = async (env: AuthEnv, userId: string, organizationId: string): Promise<void> => {
    try {
        const { adapter } = await getAuth(env).$context;

        // The feed hears only of tokens that were really deleted, by count and member, never a token.
        await dropTokens(adapter as unknown as TokenAdapter, userId, organizationId, async (count) => {
            try {
                await createShardClient(env.SHARD, { shardKey: organizationId }).call(internal.team.recordTokensDropped, { count, memberId: userId, organizationId });
            } catch (error) {
                logFailure("auth.tokens_dropped_record_failed", { error: errorCodeOf(error), organizationId });
            }
        });
    } catch (error) {
        // The plugin, and with it the table, is off; or the delete failed and the role check still stops the token.
        logFailure("auth.member_tokens_drop_failed", { error: errorCodeOf(error), organizationId });
    }
};

/**
 * Takes a person off the findings they were assigned to in an organisation they left, were removed from, or lost with their
 * account, on the organisation's own shard. Best-effort like the other projections: a failure is logged and not retried, the
 * membership is gone either way, and an assignee who is no longer a member is shown as "former member".
 */
const clearAssignments = async (env: AuthEnv, userId: string, organizationId: string): Promise<void> => {
    try {
        const shard = createShardClient(env.SHARD, { shardKey: organizationId });

        // The same person is also the tester of the manual accessibility results.
        await Promise.all([shard.call(internal.findings.clearAssignee, { organizationId, userId }), shard.call(internal.manual_checks.clearTester, { organizationId, userId })]);
    } catch (error) {
        logFailure("auth.member_assignments_clear_failed", { error: errorCodeOf(error), organizationId });
    }
};

/** How long a client that registered itself may sit without a consent or a token before it is deleted. */
const UNUSED_CLIENT_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Deletes a few clients that registered themselves and have had no consent and no token for 30 days, so the open
 * registration cannot fill the table. Runs on each new registration, a handful at a time; clients an admin made (with a
 * `userId`) stay. Best-effort: a failure here never refuses the registration.
 */
const pruneUnusedClients = async (env: AuthEnv): Promise<void> => {
    try {
        const { adapter } = await getAuth(env).$context;
        const stale = await adapter.findMany<{ clientId: string; userId?: string | null }>({
            limit: 10,
            model: "oauthClient",
            where: [{ field: "updatedAt", operator: "lt", value: new Date(Date.now() - UNUSED_CLIENT_MS) }],
        });

        await Promise.all(
            stale.map(async ({ clientId, userId }) => {
                const where = [{ field: "clientId", value: clientId }];

                // Made by an admin: kept, and moved out of the window so it does not take a slot of every pass.
                if (userId) {
                    await adapter.update({ model: "oauthClient", update: { updatedAt: new Date() }, where });

                    return;
                }

                const used = await Promise.all(["oauthConsent", "oauthRefreshToken", "oauthAccessToken"].map(async (model) => adapter.findOne({ model, where })));

                if (used.every((row) => row === null)) {
                    await adapter.delete({ model: "oauthClient", where });

                    return;
                }

                // Still in use: looked at again in 30 days, so used clients do not fill the few slots of each pass.
                await adapter.update({ model: "oauthClient", update: { updatedAt: new Date() }, where });
            }),
        );
    } catch (error) {
        logFailure("auth.oauth_clients_prune_failed", { error: errorCodeOf(error) });
    }
};

/** The provider routes that only read: allowed to an impersonation session, every other `/oauth2/*` route is not. */
const OAUTH_READ_PATHS: ReadonlySet<string> = new Set(["/oauth2/public-client", "/oauth2/public-client-prelogin"]);

/** better-auth reads 100 rows when no limit is given: a cut list could hide another owner or the next one, and the organisation would be deleted. */
const ALL_ROWS = 100_000;

/** What becomes of an organisation the person owns alone when their account goes. */
interface AccountOrganizations {
    /** Nobody is left who could run it: it is deleted with the account. */
    deleted: { id: string; name: string }[];
    /** It passes to the first active member of `successorsOf`. */
    handedOver: { id: string; name: string; successor: { email: string; locale?: unknown; memberId: string; name: string } }[];
}

/** The one place that decides it: the confirmation mail names the result, and the deletion reads it again when the link is opened. An organisation with another owner is in neither list. */
const accountOrganizations = async (env: AuthEnv, userId: string): Promise<AccountOrganizations> => {
    const { adapter } = await getAuth(env).$context;
    const owned = (await adapter.findMany<TeamMember & { organizationId: string }>({ limit: ALL_ROWS, model: "member", where: [{ field: "userId", value: userId }] })).filter((member) => isOwner(member));
    const plan: AccountOrganizations = { deleted: [], handedOver: [] };

    /* eslint-disable no-await-in-loop, react-doctor/async-await-in-loop -- a person owns a few organisations, and the first candidate nearly always fits */
    for (const { organizationId } of owned) {
        const members = await adapter.findMany<TeamMember>({
            limit: ALL_ROWS,
            model: "member",
            where: [{ field: "organizationId", value: organizationId }, { field: "role", operator: "ne", value: CLIENT_ROLE }],
        });

        if (members.some((member) => member.userId !== userId && isOwner(member))) {
            continue;
        }

        const name = (await adapter.findOne<{ name: string }>({ model: "organization", where: [{ field: "id", value: organizationId }] }))?.name ?? organizationId;
        let successor: AccountOrganizations["handedOver"][number]["successor"] | undefined;

        for (const candidate of successorsOf(members, userId)) {
            const person = await adapter.findOne<{ banned?: boolean | null; email: string; locale?: unknown; name: string }>({ model: "user", where: [{ field: "id", value: candidate.userId }] });

            // A suspended person could not run it.
            if (person && !person.banned) {
                successor = { email: person.email, locale: person.locale, memberId: candidate.id, name: person.name };
                break;
            }
        }

        if (successor === undefined) {
            plan.deleted.push({ id: organizationId, name });
        } else {
            plan.handedOver.push({ id: organizationId, name, successor });
        }
    }
    /* eslint-enable no-await-in-loop, react-doctor/async-await-in-loop */

    return plan;
};

/** `GET /delete-user/preview`: what deleting the account does to the organisations the signed-in person owns alone. An auth route, because it needs no organisation. */
const accountDeletionPlugin = (env: AuthEnv) => ({
    endpoints: {
        previewDeleteUser: createAuthEndpoint("/delete-user/preview", { method: "GET", use: [sessionMiddleware] }, async (ctx) => {
            const { deleted, handedOver } = await accountOrganizations(env, ctx.context.session.user.id);
            const preview: AccountDeletionPreview = { deleted, handedOver: handedOver.map(({ id, name, successor }) => ({ id, name, successor: successor.name })) };

            return ctx.json(preview);
        }),
    },
    id: "account-deletion",
});

/** The page that says how the mailed deletion link ended (`account-deletion-result.tsx`). */
const DELETION_RESULT_PATH = "/auth/account-deletion";

/**
 * Settles the organisations the person owns alone, before the account goes: each one gets its next owner or is deleted. Any failure stops the deletion of the
 * account, and every step can be repeated. What belongs to the person who leaves does not pass on: a paid plan of an organisation that is handed over runs until
 * the end of the paid time, because it is paid with their means, and their bank account for commissions is deleted.
 */
const settleOrganizations = async (env: AuthEnv, userId: string, request: Request | undefined): Promise<AccountOrganizations> => {
    const plan = await accountOrganizations(env, userId);
    const auth = getAuth(env);
    const { adapter } = await auth.$context;

    try {
        const root = createShardClient(env.SHARD, { shardKey: ROOT_SHARD });

        for (const { id } of plan.handedOver) {
            // eslint-disable-next-line no-await-in-loop, react-doctor/async-await-in-loop -- a person owns a few organisations
            await root.call(internal.payment.cancelAllForOrganization, { atPeriodEnd: true, organizationId: id });
            // The payer's customer and bank account are the leaver's; the next owner gets neither.
            // eslint-disable-next-line no-await-in-loop, react-doctor/async-await-in-loop -- as above
            await root.call(internal.payment.forgetCustomer, { organizationId: id });
            // eslint-disable-next-line no-await-in-loop, react-doctor/async-await-in-loop -- as above
            await root.call(internal.referrals.dropPayoutDetails, { organizationId: id });
        }

        await clearClientMemberships(env, userId);

        for (const { id } of plan.deleted) {
            // better-auth's own way of deleting it, with the session of the person: its hooks end the subscription, drop the keys and have the data erased.
            // eslint-disable-next-line no-await-in-loop, react-doctor/async-await-in-loop -- one after the other: a failure stops before the next one goes
            await (auth.api as unknown as { deleteOrganization: (input: { body: { organizationId: string }; headers: Headers }) => Promise<unknown> }).deleteOrganization({
                body: { organizationId: id },
                headers: request?.headers ?? new Headers(),
            });
        }

        // Last: when a step above fails the account stays, and nobody else has become an owner of its organisations.
        for (const { successor } of plan.handedOver) {
            // eslint-disable-next-line no-await-in-loop, react-doctor/async-await-in-loop -- as above
            await adapter.update({ model: "member", update: { role: "owner" }, where: [{ field: "id", value: successor.memberId }] });
        }
    } catch (error) {
        logFailure("auth.account_settlement_failed", { error: errorCodeOf(error) });

        throw error instanceof APIError ? error : new APIError("INTERNAL_SERVER_ERROR", { message: "could not settle your organizations, so the account was not deleted: try again" });
    }

    return plan;
};

/** Tells the next owners. Best-effort: the account is gone and the organisation is theirs either way. */
const mailSuccessors = async (env: AuthEnv, handedOver: AccountOrganizations["handedOver"]): Promise<void> => {
    await Promise.all(
        handedOver.map(async ({ id, name, successor }) => {
            try {
                await sendAuthEmail(env, { ...ownershipMail(personLocale(successor.locale, undefined), { organization: name, url: new URL("/dashboard", env.BETTER_AUTH_URL).toString() }), to: successor.email });
            } catch (error) {
                logFailure("auth.successor_mail_failed", { error: errorCodeOf(error), organizationId: id });
            }
        }),
    );
};

/**
 * The organisations of an account about to be deleted, kept from `beforeDelete` to `afterDelete`: by the time the account
 * is gone, better-auth has removed its member rows too, so they can no longer be read then. Both run in the same request.
 */
const deletedMemberships = new Map<string, string[]>();

/** The organisations that got a next owner, kept from `beforeDelete` to `afterDelete` for the same reason: the next owners hear of it once the account is gone. */
const handedOverOrganizations = new Map<string, AccountOrganizations["handedOver"]>();

const noteMemberships = async (env: AuthEnv, userId: string): Promise<void> => {
    const { adapter } = await getAuth(env).$context;
    const memberships = await adapter.findMany<{ organizationId: string }>({ model: "member", where: [{ field: "userId", value: userId }] });

    deletedMemberships.set(
        userId,
        memberships.map((membership) => membership.organizationId),
    );
};

/** After an account is deleted: any member rows left go, and each organisation's feed says the member left. */
const removeMemberships = async (env: AuthEnv, userId: string): Promise<void> => {
    const { adapter } = await getAuth(env).$context;
    const organizationIds = deletedMemberships.get(userId) ?? [];

    deletedMemberships.delete(userId);
    await adapter.deleteMany({ model: "member", where: [{ field: "userId", value: userId }] });
    // The person's MCP credentials go with the account: personal tokens, and the OAuth grants of the clients they approved.
    // Each table exists only with the MCP plugins on, so a missing one is skipped.
    const credentials: [string, string][] = [
        ["apikey", "referenceId"],
        ["oauthAccessToken", "userId"],
        ["oauthRefreshToken", "userId"],
        ["oauthConsent", "userId"],
    ];

    await Promise.all(
        credentials.map(async ([model, field]) => {
            try {
                await adapter.deleteMany({ model, where: [{ field, value: userId }] });
            } catch (error) {
                // The plugin, and with it the table, may be off; a failed delete leaves a live credential behind, so log it.
                logFailure("auth.account_credential_delete_failed", { error: errorCodeOf(error), model });
            }
        }),
    );
    await Promise.all(
        organizationIds.map(async (organizationId) => {
            try {
                await createShardClient(env.SHARD, { shardKey: organizationId }).call(internal.team.recordAccountDeleted, { memberId: userId, organizationId });
            } catch (error) {
                logFailure("auth.account_deleted_record_failed", { error: errorCodeOf(error), organizationId });
            }

            // Its own step: a failed feed write must not leave the person assigned to findings. It handles its own failure.
            await clearAssignments(env, userId, organizationId);
        }),
    );
    // The trial rows keep the person's id only to give one trial per person; with the account gone it protects nothing.
    try {
        await createShardClient(env.SHARD, { shardKey: ROOT_SHARD }).call(internal.trials.forgetUser, { userId });
    } catch (error) {
        logFailure("auth.account_trial_clear_failed", { error: errorCodeOf(error) });
    }
};

/**
 * The invitation link's target: the page that shows the organisation, asks for a decision and bounces through
 * sign-in or sign-up when there is no session. The address rides along so the sign-up form is seeded with it.
 */
const invitationLink = (env: AuthEnv, request: Request | undefined, invitation: { email: string; id: string }): string => {
    const origin = env.BETTER_AUTH_URL ?? (request === undefined ? "" : new URL(request.url).origin);
    const url = new URL("/invitation", origin);

    url.searchParams.set("invitationId", invitation.id);
    url.searchParams.set("email", invitation.email);

    return url.toString();
};

/**
 * The OAuth tables keep their list fields (`scopes`, `redirectUris`, ...) as JSON in a TEXT column on SQLite and D1. better-auth's migration
 * check only accepts a column type with "json" in its name for such a field, so it warns once per list field of every OAuth table at each start.
 * That one warning is dropped; any other drift it finds is still logged.
 */
const LIST_FIELD_AS_TEXT = /^Field \w+ in table oauth\w+ has a different type in the database\. Expected (?:string|number)\[\] but got TEXT\.$/;

const logAuth = (level: "debug" | "error" | "info" | "warn", message: string, ...args: unknown[]): void => {
    if (level === "warn" && LIST_FIELD_AS_TEXT.test(message)) {
        return;
    }

    // eslint-disable-next-line no-console -- the sink of better-auth's own logger, which writes the same way by default
    console[level === "info" ? "log" : level](`[Better Auth]: ${message}`, ...args);
};

/**
 * The better-auth options. Edit freely — add `socialProviders`, `plugins` (from
 * `@lunora/auth/plugins`), or a `session` policy (`sessionPresets` from
 * `@lunora/auth`). The `auth-clerk` / `auth-auth0` registry items scaffold
 * provider snippets you merge into the options here.
 *
 * No `database`: `.auth({ d1, options })` in `lunora/server.ts` supplies it —
 * `lunoraD1Adapter` for requests, raw D1 for the migration sweep — and both are
 * built from THESE options, so whatever plugin you add here gets its tables
 * migrated too.
 *
 * Email/password sign-up enables verification + a forgot-password reset; both
 * deliver through {@link sendAuthEmail} (captured into the studio Mail tab in
 * dev). Edit the subjects/bodies — or swap to a React template via
 * `@lunora/mail`'s `renderEmail` — to taste.
 */
export const authOptions = (env: AuthEnv): LunoraAuthOptions => {
    return {
        // The visitor's address for the limits below (and for `lunora/lib/range-cap.ts`), from the header only Cloudflare sets.
        advanced: { ipAddress: { ipAddressHeaders: CLIENT_IP_HEADERS } },
        baseURL: env.BETTER_AUTH_URL,
        logger: { log: logAuth },
        // @lunora/auth turns the limiter on over D1 (it works across isolates); these are the rules for sign-up, sign-in and password reset.
        rateLimit: { customRules: authRateLimitRules(env) },
        emailAndPassword: {
            enabled: true,
            requireEmailVerification: true,
            sendResetPassword: async ({ url, user }, request) => {
                await sendAuthEmail(env, { ...resetMail(personLocale((user as { locale?: unknown }).locale, request), url), to: user.email });
            },
        },
        emailVerification: {
            // Sign-up creates no session while `requireEmailVerification` is on, so
            // following the link would otherwise leave the user signed out.
            autoSignInAfterVerification: true,
            sendVerificationEmail: async ({ url, user }, request) => {
                await sendAuthEmail(env, { ...verificationMail(personLocale((user as { locale?: unknown }).locale, request), url), to: user.email });
            },
        },
        // A platform admin acting as someone else is visible to that person's organisations (`lunora/team.ts`).
        databaseHooks: {
            user: {
                create: {
                    // Every way of creating a person passes here: the language of the page they signed up on (the cookie of the switch, then the browser's, then German), never a value from the request's body.
                    before: async (user, context) => ({ data: { ...user, locale: mailLocale(context?.request) } }),
                    // A person's row is created once (the address is unique, so a sign-up that is sent again fails before it gets here): the one place a sign-up is
                    // counted, whether or not the address is confirmed yet. An account an administrator creates for someone else is no sign-up.
                    after: async (_user, context) => {
                        if (!context?.path?.startsWith("/admin/")) {
                            await countOnRoot(env, "sign_up_completed");
                        }
                    },
                },
                update: {
                    // The language is written by a person's own language switch only, and only to a language the service writes in. A refusal throws: a
                    // `false` would drop the whole update (a name sent with it, too) while better-auth answers that it worked. An administrator who acts as
                    // someone else, or edits another person in the admin's user table, changes nothing of theirs.
                    before: async (data, context) => {
                        if (!("locale" in data)) {
                            return undefined;
                        }

                        if (storedLocale(data["locale"]) === undefined) {
                            throw new APIError("BAD_REQUEST", { message: "the language is de or en" });
                        }

                        const current = context == null ? null : await getSessionFromCtx(context);

                        if (current === null || context?.path === "/admin/update-user" || (current.session as { impersonatedBy?: string | null }).impersonatedBy) {
                            throw new APIError("FORBIDDEN", { message: "the language is changed by the person themselves" });
                        }

                        return undefined;
                    },
                },
            },
            session: {
                create: {
                    // A new session starts in an organisation, so signing in lands on its dashboard, not the picker: the only one
                    // when there is one; otherwise the one the person last worked in (the one they last switched to, kept on the
                    // user across sign-outs, else the newest of their other sessions), as long as they still belong to it;
                    // failing that, the first one they joined. A session that
                    // already names one (impersonation, an explicit switch) keeps it; with no membership, or if the lookup
                    // fails, it starts without one and the app's gate offers the organisation page.
                    before: async (session) => {
                        const { activeOrganizationId, userId } = session as { activeOrganizationId?: string | null; userId: string };

                        if (activeOrganizationId) {
                            return undefined;
                        }

                        try {
                            const { adapter } = await getAuth(env).$context;
                            const memberships = await adapter.findMany<{ organizationId: string }>({
                                model: "member",
                                sortBy: { direction: "asc", field: "createdAt" },
                                where: [{ field: "userId", value: userId }],
                            });
                            const first = memberships[0];

                            if (!first) {
                                return undefined;
                            }

                            let chosen = first.organizationId;

                            if (memberships.length > 1) {
                                const belongs = new Set(memberships.map((membership) => membership.organizationId));
                                const user = await adapter.findOne<{ lastOrganizationId?: string | null }>({ model: "user", where: [{ field: "id", value: userId }] });

                                if (user?.lastOrganizationId && belongs.has(user.lastOrganizationId)) {
                                    return { data: { ...session, activeOrganizationId: user.lastOrganizationId } };
                                }

                                const recent = await adapter.findMany<{ activeOrganizationId?: string | null }>({
                                    limit: 20,
                                    model: "session",
                                    sortBy: { direction: "desc", field: "updatedAt" },
                                    where: [{ field: "userId", value: userId }],
                                });
                                const last = recent.find((entry) => entry.activeOrganizationId && belongs.has(entry.activeOrganizationId));

                                chosen = last?.activeOrganizationId ?? chosen;
                            }

                            return { data: { ...session, activeOrganizationId: chosen } };
                        } catch (error) {
                            logFailure("auth.session_organization_pick_failed", { error: errorCodeOf(error) });

                            return undefined;
                        }
                    },
                    after: async (session) => {
                        const { impersonatedBy } = session as { impersonatedBy?: string | null };

                        if (impersonatedBy) {
                            await recordSupportAccess(env, "support.impersonation_started", impersonatedBy, session.userId);

                            return;
                        }

                        const { activeOrganizationId } = session as { activeOrganizationId?: string | null };

                        if (activeOrganizationId) {
                            await recordClientSignIn(env, session.userId, activeOrganizationId);
                        }
                    },
                },
                update: {
                    // A switch of organisation is remembered on the user, for the next sign-in. Not while support acts as the
                    // person: their choice of organisation is not the person's. A failed write only costs that convenience.
                    after: async (session) => {
                        const { activeOrganizationId, id } = session as { activeOrganizationId?: string | null; id?: string };

                        if (!activeOrganizationId || !id) {
                            return;
                        }

                        try {
                            const { adapter } = await getAuth(env).$context;
                            // The stored row, not the update's payload: whether it carries `impersonatedBy` is not part of the hook's contract.
                            const row = await adapter.findOne<{ impersonatedBy?: string | null; userId: string }>({ model: "session", where: [{ field: "id", value: id }] });

                            if (!row || row.impersonatedBy) {
                                return;
                            }

                            await adapter.update({ model: "user", update: { lastOrganizationId: activeOrganizationId }, where: [{ field: "id", value: row.userId }] });
                        } catch (error) {
                            logFailure("auth.session_organization_remember_failed", { error: errorCodeOf(error) });
                        }
                    },
                },
            },
        },
        // One `before` hook for both checks: better-auth takes a single middleware per phase.
        hooks: {
            after: createAuthMiddleware(async (ctx) => {
                // A person let an assistant in. An assistant that is connected again asks again, so this counts approvals and not connections.
                if (ctx.path === "/oauth2/consent" && !(ctx.context.returned instanceof Error) && (ctx.body as { accept?: unknown } | undefined)?.accept === true) {
                    await countOnRoot(env, "assistant_approved");

                    return;
                }

                // A link that is used up or expired, or a deletion that was refused: a page in words, not the error's JSON. The redirect of a deletion that went through is an `APIError` too.
                if (ctx.path === "/delete-user/callback" && ctx.context.returned instanceof APIError && ctx.context.returned.status !== "FOUND") {
                    throw ctx.redirect(`${DELETION_RESULT_PATH}?result=failed`);
                }

                // Leaving an organisation skips the plugin's member hooks, so its tokens are dropped here, once the leave went through.
                if (ctx.path !== "/organization/leave" || ctx.context.returned instanceof Error) {
                    return;
                }

                const current = await getSessionFromCtx(ctx);
                const organizationId = (ctx.body as { organizationId?: unknown } | undefined)?.organizationId;

                if (current && typeof organizationId === "string") {
                    await dropMemberTokens(env, current.user.id, organizationId);
                    await clearAssignments(env, current.user.id, organizationId);
                }
            }),
            before: createAuthMiddleware(async (ctx) => {
                await checkRangeCap(env, ctx);

                if (ctx.path === "/organization/create" && ctx.request !== undefined) {
                    const creator = await getSessionFromCtx(ctx);

                    if (creator) {
                        creatorLocales.set(creator.user.id, mailLocale(ctx.request));
                    }
                }

                // A client who leaves loses their sites first: the leave skips the plugin's member hooks, and a miss afterwards could not be repaired.
                if (ctx.path === "/organization/leave" && ctx.request !== undefined) {
                    const leaving = await getSessionFromCtx(ctx);
                    const organizationId = (ctx.body as { organizationId?: unknown } | undefined)?.organizationId;

                    if (leaving && typeof organizationId === "string" && (await isClientOf(env, leaving.user.id, organizationId))) {
                        await clearClient(env, leaving.user.id, organizationId, true, leaving.user.id);
                    }
                }

                // A client may not read or change the organisation's team through better-auth's routes (`CLIENT_ORGANIZATION_PATHS`).
                if (ctx.path.startsWith("/organization/") && !CLIENT_ORGANIZATION_PATHS.has(ctx.path) && ctx.request !== undefined) {
                    const current = await getSessionFromCtx(ctx);

                    if (current) {
                        await refuseClientOrganizationCall(env, ctx, current.user.id, current.session["activeOrganizationId"]);
                    }
                }

                // Personal tokens are made, listed and revoked only through `lunora/tokens.ts`, which checks `mcp.tokens` and sets
                // the organisation on the server. The plugin's own HTTP routes would let any signed-in person make one and write
                // its `metadata` (the organisation) themselves, so a request from outside is refused; server calls carry none.
                if (ctx.path.startsWith("/api-key/") && ctx.request !== undefined) {
                    throw new APIError("NOT_FOUND", { message: "not found" });
                }

                // The mailed link needs the session. Opened in a browser without one, it leads to a page that says so, and the link stays good.
                if (ctx.path === "/delete-user/callback" && (await getSessionFromCtx(ctx)) === null) {
                    throw ctx.redirect(`${DELETION_RESULT_PATH}?result=sign-in`);
                }

                // A grant for an MCP client outlives the session; support acting as the person may not start or give one.
                // Every route that uses the session: authorize (with consent already given it issues a code without asking),
                // continue, consent, and the ones that change or list grants and clients. Clients' own calls carry no session.
                if (ctx.path === "/oauth2/register" && ctx.request !== undefined) {
                    await pruneUnusedClients(env);
                }

                if (ctx.path.startsWith("/oauth2/") && !OAUTH_READ_PATHS.has(ctx.path) && ctx.request !== undefined) {
                    const current = await getSessionFromCtx(ctx);

                    if ((current?.session as { impersonatedBy?: string | null } | undefined)?.impersonatedBy) {
                        throw new APIError("FORBIDDEN", { message: "no grants while acting as someone else" });
                    }

                    if (ctx.path === "/oauth2/delete-consent" && current) {
                        await revokeConsentTokens(env, current.user.id, (ctx.body as { id?: unknown } | undefined)?.id);
                    }

                    return;
                }

                // The session JWT is not used here; the jwt plugin is on only to sign the MCP access tokens.
                if (ctx.path === "/token" && ctx.request !== undefined) {
                    throw new APIError("NOT_FOUND", { message: "not found" });
                }

                // Before, because afterwards the session that says who was impersonated is gone.
                if (ctx.path !== "/admin/stop-impersonating") {
                    return;
                }

                const current = await getSessionFromCtx(ctx);
                const impersonatedBy = (current?.session as { impersonatedBy?: string | null } | undefined)?.impersonatedBy;

                if (current && impersonatedBy) {
                    await recordSupportAccess(env, "support.impersonation_stopped", impersonatedBy, current.user.id);
                }
            }),
        },
        // Publishes which plugins and social providers you enabled at
        // `GET /api/auth/ui-config`, so `lunora add auth-ui`'s screens configure
        // themselves — add a social provider here and its button appears, with
        // no second list to keep in sync client-side. Only facts a sign-in page
        // reveals by existing are exposed; drop the plugin to turn it off.
        plugins: [
            uiConfig(),
            rateLimitWindowsPlugin,
            // A token counts only when its widget ran on this app's own address; without a known address none does.
            ...(env.AUTH_CAPTCHA === "1" && env.WORKER_ENV !== "development" && env.TURNSTILE_SECRET ? [captcha({ allowedHostnames: [hostnameOf(env.BETTER_AUTH_URL) ?? ""], endpoints: [...CAPTCHA_ENDPOINTS], expectedAction: CAPTCHA_ACTION, provider: "cloudflare-turnstile", secretKey: env.TURNSTILE_SECRET })] : []),
            ...(isMcpEnabled(env) ? mcpPlugins(env, async (userId, organizationId) => isMemberOf(env, userId, organizationId)) : []),
            // The key store of the MCP server's personal tokens and of the HTTP API's organisation keys: on whether or not MCP is.
            apiKeyPlugin(),
            /*
             * The kit's tenancy runs on these two. `organization()` owns the
             * organizations, members and invitations that `saas_organizations`
             * projects, and the `activeOrganizationId` claim every org-scoped
             * function reads comes off the session it manages. `admin()` supplies
             * the platform-wide `user.role` the admin screens check, and the
             * impersonation an admin uses to enter a tenant with that tenant's
             * own authorization applied.
             *
             * Both add fields to the session and user that `createAuth`'s erased
             * `LunoraAuth` return type does not carry — see the narrowing in
             * `resolveIdentity` in `lunora/server.ts`.
             */
            organization({
                // The four roles of the service: owner, admin and member as better-auth defines them,
                // plus `viewer`, which holds no organisation permission at all. What each role may do with
                // sites and runs is `lunora/authz.ts`; this list only decides which role strings may be
                // stored on a member and invited.
                ac: organizationAccess,
                organizationLimit: ORGANIZATION_LIMIT,
                roles: organizationRoles,
                // The seat hold an invitation takes (`lunora/seats.ts`) lapses with it, so both come from one constant.
                invitationExpiresIn: INVITATION_EXPIRES_SECONDS,
                sendInvitationEmail: async ({ email, id, inviter, organization: record, role }, request) => {
                    const who = inviter.user.name || inviter.user.email;

                    // In the language the invited person stored, when they have an account; otherwise in the inviter's, the one known when the mail goes out.
                    const invitee = await getAuth(env)
                        .$context.then(async ({ adapter }) => adapter.findOne<{ locale?: unknown }>({ model: "user", where: [{ field: "email", value: email.toLowerCase() }] }))
                        // A failed lookup must not cost the invitation its mail: the inviter's language then.
                        .catch(() => null);

                    await sendAuthEmail(env, {
                        ...invitationMail(storedLocale(invitee?.locale) ?? mailLocale(request), { link: invitationLink(env, request, { email, id }), organization: record.name, role, who }),
                        to: email,
                    });
                },
                // Clients take no seat, so better-auth's own count of every member is lifted; the seats of the other members are
                // held where an invitation is made (`holdInvitationSeat`) and checked when it is accepted or a member is added (`requireSeat`).
                membershipLimit: async () => Number.POSITIVE_INFINITY,
                // Keep the admin projection in step with the records it mirrors.
                organizationHooks: {
                    // Every way of creating an organisation passes here (the HTTP route, a call on the server, the call with a `userId`): the
                    // creator must confirm they act as a business (§ 14 BGB) and name the company. Existing organisations are not looked at.
                    beforeCreateOrganization: requireBusinessConfirmation,
                    // The subscription ends first; if the provider refuses, the deletion stops here.
                    beforeDeleteOrganization: async ({ organization: record }) => {
                        await createShardClient(env.SHARD, { shardKey: ROOT_SHARD }).call(internal.payment.cancelAllForOrganization, { organizationId: record.id });
                    },
                    // A client invitation takes no seat; it needs the hold `clients.invite` made (the sites, the caps, the plan).
                    beforeCreateInvitation: async ({ invitation, organization: record }) => {
                        requireOnlyClient(invitation.role);

                        if (typeof invitation.role === "string" && isClientRole(invitation.role)) {
                            await createShardClient(env.SHARD, { shardKey: record.id })
                                .call(internal.clients.checkInvite, { email: invitation.email, organizationId: record.id })
                                .catch((error: unknown) => {
                                    throw asRefusal(error);
                                });

                            return;
                        }

                        await holdInvitationSeat(env, record.id, invitation.email);
                    },
                    beforeAcceptInvitation: async ({ invitation, organization: record }) => {
                        requireOnlyClient(invitation.role);

                        if (typeof invitation.role === "string" && isClientRole(invitation.role)) {
                            await createShardClient(env.SHARD, { shardKey: record.id })
                                .call(internal.clients.checkInvite, { email: invitation.email, organizationId: record.id })
                                .catch((error: unknown) => {
                                    throw asRefusal(error);
                                });

                            return;
                        }

                        await requireSeat(env, record.id);
                    },
                    afterAcceptInvitation: async ({ invitation, member, organization: record }) => {
                        await dropMemberTokens(env, member.userId, record.id);

                        if (typeof invitation.role === "string" && isClientRole(invitation.role)) {
                            // The sites come from the hold; a failure here leaves a client with no site, who sees nothing until it is fixed.
                            await createShardClient(env.SHARD, { shardKey: record.id }).call(internal.clients.activate, { email: invitation.email, organizationId: record.id, userId: member.userId });
                        } else {
                            await releaseInvitationSeat(env, record.id, invitation.email);
                        }

                        await projectOrganization(env, record);
                    },
                    afterCancelInvitation: async ({ invitation, organization: record }) => {
                        await dropClientInvite(env, record.id, invitation.email, invitation.role);
                        await releaseInvitationSeat(env, record.id, invitation.email);
                    },
                    afterRejectInvitation: async ({ invitation, organization: record }) => {
                        await dropClientInvite(env, record.id, invitation.email, invitation.role);
                        await releaseInvitationSeat(env, record.id, invitation.email);
                    },
                    // A client joins by invitation only, so the sites they see are the ones that were checked (`clients.invite`).
                    beforeAddMember: async ({ member, organization: record }) => {
                        if (isClientRole(member.role)) {
                            throw new APIError("FORBIDDEN", { message: "a client joins by invitation" });
                        }

                        await requireSeat(env, record.id);
                    },
                    // The role of a client does not change, either way: it would take a seat the cap never counted, or hand a
                    // client the sites it was never checked for. Remove the client and invite again.
                    beforeUpdateMemberRole: async ({ member, newRole, organization: record }) => {
                        if (isClientRole(member.role) || isClientRole(newRole)) {
                            throw new APIError("FORBIDDEN", { message: "the role of a client does not change: remove the client and invite again" });
                        }

                        // An owner handing the organisation over: end the previous payer's subscription with its period and
                        // detach their billing customer, so the new owner neither sees the old payment details nor inherits
                        // the charge. Before the role changes, so a provider failure leaves the old owner in place.
                        const wasOwner = member.role.split(",").some((role) => role.trim() === "owner");
                        const isOwnerNow = newRole.split(",").some((role) => role.trim() === "owner");

                        if (wasOwner && !isOwnerNow) {
                            const root = createShardClient(env.SHARD, { shardKey: ROOT_SHARD });

                            await root.call(internal.payment.cancelAllForOrganization, { atPeriodEnd: true, organizationId: record.id });
                            await root.call(internal.payment.forgetCustomer, { organizationId: record.id });
                        }
                    },
                    // Tokens a person made in an earlier membership (left before tokens were dropped on leaving) do not come back.
                    afterAddMember: async ({ member, organization: record }) => {
                        await dropMemberTokens(env, member.userId, record.id);
                        await projectOrganization(env, record);
                    },
                    afterCreateOrganization: async ({ organization: record, user }) => {
                        // Not best-effort: the acceptance is the proof of what was agreed, so the creation fails with it.
                        await acceptanceHook(env)({ organization: record, user });
                        await projectOrganization(env, record);
                        await startTrial(env, record.id, user.id);
                        await startReferral(env, record.id, user.id, record["metadata"]);
                        // Last, so the person waits for none of the work above on the count; after the acceptance, so an organisation that was undone because it could
                        // not be written is not counted. One creation passes here once. The wait is bounded (`COUNT_WAIT_MS`).
                        await countOnRoot(env, "organization_created");
                    },
                    afterDeleteOrganization: async ({ organization: record }) => {
                        await dropOrganizationKeys(env, record.id);
                        await projectOrganization(env, record, { status: "deleted" });
                    },
                    // A client's sites go before the member does, and a failure stops the removal (`clearClient`).
                    beforeRemoveMember: async ({ member, organization: record }) => {
                        if (isClientRole(member.role)) {
                            await clearClient(env, member.userId, record.id, true);
                        }
                    },
                    afterRemoveMember: async ({ member, organization: record }) => {
                        await dropMemberTokens(env, member.userId, record.id);
                        await clearAssignments(env, member.userId, record.id);
                        await projectOrganization(env, record);
                    },
                    afterUpdateMemberRole: async ({ member, organization: record }) => {
                        if (!can(member.role, "mcp.tokens")) {
                            await dropMemberTokens(env, member.userId, record.id);
                        }
                    },
                    afterUpdateOrganization: async ({ organization: record }) => {
                        if (record) {
                            await projectOrganization(env, record);
                        }
                    },
                },
            }),
            admin(),
            accountDeletionPlugin(env),
        ],
        secret: env.BETTER_AUTH_SECRET,
        /*
         * No cookie cache. The tenant claims `resolveIdentity` derives from the
         * `member` row are not part of the session cookie, so a removed or demoted
         * member keeps presenting the same credential. With the cache on, the
         * generated worker memoises the resolved identity per credential for up
         * to 60s, and the old organisation and role would keep passing
         * `authorizeShard` for that long. Off, identity resolves on every request.
         */
        session: { cookieCache: { enabled: false } },
        // The organisation the person last switched to, so the next sign-in opens it even after a sign-out deleted every session.
        user: {
            additionalFields: {
                lastOrganizationId: { input: false, required: false, type: "string" },
                // The language the person chose, for the mails that are not an answer to their request (`lunora/lib/mail-locale.ts`). Set at sign-up
                // from the language of the page and by the language switch; `input` is on so the switch can write it, and the hooks below accept
                // nothing but a language the service writes in.
                locale: { input: true, required: false, type: "string" },
            },
            // Self-service deletion, confirmed by mail, so a stolen session alone cannot delete the account. An organisation the
            // person owns alone gets a next owner or goes with the account (`settleOrganizations`): none is left with nobody who may manage it.
            deleteUser: {
                afterDelete: async (user) => {
                    await removeMemberships(env, user.id);
                    await mailSuccessors(env, handedOverOrganizations.get(user.id) ?? []);
                    handedOverOrganizations.delete(user.id);
                },
                beforeDelete: async (user, request) => {
                    const { handedOver } = await settleOrganizations(env, user.id, request);

                    handedOverOrganizations.set(user.id, handedOver);
                    // After the organisations that go with the account are gone, so nothing is written to a shard that is being erased.
                    await noteMemberships(env, user.id);
                },
                enabled: true,
                sendDeleteAccountVerification: async ({ url, user }, request) => {
                    const { deleted, handedOver } = await accountOrganizations(env, user.id);

                    await sendAuthEmail(env, {
                        ...deleteAccountMail(personLocale((user as { locale?: unknown }).locale, request), {
                            deleted: deleted.map(({ name }) => name),
                            exportUrl: new URL("/settings/data#export", url).toString(),
                            handedOver: handedOver.map(({ name, successor }) => ({ organization: name, successor: successor.name })),
                            url,
                        }),
                        to: user.email,
                    });
                },
            },
        },
    };
};
