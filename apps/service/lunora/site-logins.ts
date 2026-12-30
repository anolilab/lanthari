/**
 * A test account's login for one site, so the check can read the pages behind it (plan 024). The details are a username and a password.
 *
 * Where the password is, and for how long: in the arguments of `set`, in memory, until it is sealed (`lib/secret-box.ts`, kind `site-login`, the
 * site id as associated data). Only the sealed text goes on: to the mutation that stores it, and into the table. No query, export, MCP tool,
 * API route, activity entry or log returns it, and nothing here puts it into an error text. Opening it is for the run's action alone.
 *
 * Owners and admins manage logins (`logins.manage`). Only a verified site on a plan with logins can hold one; losing the proof, removing the site
 * or leaving the plan erases it (`lib/login-erase.ts`).
 */
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import { internal } from "#lunora/_generated/internal.js";
import type { ActionCtx, MutationCtx } from "#lunora/_generated/server.js";
import { action, v } from "#lunora/_generated/server.js";

import { requireAction } from "./authz.js";
import { checkHeaderForRun } from "./lib/check-header-run.js";
import { callEngineLoginTest, isLoginLinkAllowed } from "./lib/engine.js";
import { readEngineLink } from "./lib/engine-link.js";
import { eraseLogin } from "./lib/login-erase.js";
import type { StoredLogin } from "./lib/login-run.js";
import { noticeLoginPaused, openLogin } from "./lib/login-run.js";
import { orgPlan } from "./lib/org-plan.js";
import { isSecretBoxAvailable, SECRET_BOX_UNAVAILABLE, seal } from "./lib/secret-box.js";
import type { LoginResult } from "./lib/site-login.js";
import { checkLoginInput, maskUsername } from "./lib/site-login.js";
import { actionRateLimiter, byCaller, dbLimiter } from "./ratelimit/index.js";
import { recordActivity } from "./saas/index.js";
import { planLimitError } from "./lib/refusal.js";
import { TERMS_VERSION } from "../src/lib/terms-version.js";
import { rlsInternalMutation, rlsInternalQuery, rlsMutation, rlsQuery } from "./policies/index.js";

/** The kind a login is sealed under; the site id is the associated data. */
export const SEAL_KIND = "site-login";

const actionLimits = { logins: { kind: "token bucket", period: 60_000, rate: 10 }, tests: { kind: "token bucket", period: 60_000, rate: 5 } } as const;
const testLimit = rateLimit((ctx: ActionCtx) => actionRateLimiter(ctx, actionLimits), "tests", { key: byCaller });
const saveLimit = rateLimit((ctx: ActionCtx) => actionRateLimiter(ctx, actionLimits), "logins", { key: byCaller });
const writeLimiter = dbLimiter(actionLimits);

const resultValue = v.union(v.literal("captcha"), v.literal("form-not-found"), v.literal("ok"), v.literal("success-check-failed"), v.literal("two-factor"), v.literal("unavailable"), v.literal("unsafe-form"), v.literal("wrong-credentials"));

/** What `set` and `store` say when the assurance is not given: a fixed code, like the other refusals of a login (`src/lib/errors.ts` maps it). */
const ASSURANCE_REQUIRED = "login: assurance";

const successCheckValue = v.object({ kind: v.union(v.literal("selector"), v.literal("url-prefix")), value: v.string().max(600) });

/** What the screen may know of a login: never the password, never the username, only its masked form. */
export interface LoginView {
    lastAt: number | null;
    lastResult: LoginResult | null;
    loginUrl: string;
    maskedUsername: string;
    passwordSelector: string | null;
    /** When the step was paused by two failed logins in a row; no run logs in until new details are saved. */
    pausedAt: number | null;
    paths: string[];
    submitSelector: string | null;
    successCheck: { kind: "selector" | "url-prefix"; value: string };
    updatedAt: number;
    usernameSelector: string | null;
}

/** What the section needs besides the login: whether the plan, the site's proof and the server's key allow one at all. */
export interface LoginState {
    /** The key that seals the details is set. Without it the section is hidden and the step is skipped. */
    available: boolean;
    /** The plan includes logins. */
    included: boolean;
    login: LoginView | null;
    /** The site is verified: only a verified site can hold login details. */
    verified: boolean;
}

export const get = rlsQuery.input({ siteId: v.id("sites") }).query(async ({ args: { siteId }, ctx }): Promise<LoginState> => {
    const { organizationId } = await requireAction(ctx, "logins.manage");
    const site = await ctx.db.get("sites", siteId);

    if (!site || site.organizationId !== organizationId) {
        throw new LunoraError("NOT_FOUND", "site not found");
    }

    const [{ plan }, row, available] = await Promise.all([
        orgPlan(ctx, organizationId),
        ctx.db
            .query("site_logins")
            .withIndex("bySite", (q) => q.eq("siteId", siteId))
            .first(),
        isSecretBoxAvailable(ctx),
    ]);

    return {
        available,
        included: plan.limits.siteLogin,
        login:
            row === null
                ? null
                : {
                      lastAt: row.lastAt ?? null,
                      lastResult: row.lastResult ?? null,
                      loginUrl: row.loginUrl,
                      maskedUsername: row.maskedUsername,
                      passwordSelector: row.passwordSelector ?? null,
                      pausedAt: row.pausedAt ?? null,
                      paths: row.paths,
                      submitSelector: row.submitSelector ?? null,
                      successCheck: row.successCheck,
                      updatedAt: row.updatedAt,
                      usernameSelector: row.usernameSelector ?? null,
                  },
        verified: site.verification.state === "verified",
    };
});

/** What `set` must know before it seals: the site's origin, whether it is verified, and whether the plan includes logins. */
export const setCheck = rlsInternalQuery.input({ organizationId: v.string(), siteId: v.id("sites") }).query(async ({ args: { organizationId, siteId }, ctx }): Promise<{ address: string | null; included: boolean; verified: boolean }> => {
    const site = await ctx.db.get("sites", siteId);

    if (!site || site.organizationId !== organizationId) {
        return { address: null, included: false, verified: false };
    }

    return { address: site.address, included: (await orgPlan(ctx, organizationId)).plan.limits.siteLogin, verified: site.verification.state === "verified" };
});

/** Stores a sealed login. Takes no password: only the sealed text and the masked username arrive here. */
export const store = rlsInternalMutation
    .input({
        assuranceGiven: v.boolean(),
        createdBy: v.string(),
        loginUrl: v.string(),
        maskedUsername: v.string(),
        organizationId: v.string(),
        passwordSelector: v.optional(v.string()),
        paths: v.array(v.string()),
        sealed: v.string().max(2000),
        siteId: v.id("sites"),
        submitSelector: v.optional(v.string()),
        successCheck: successCheckValue,
        usernameSelector: v.optional(v.string()),
    })
    .mutation(async ({ args, ctx }): Promise<null> => {
        if (ctx.shardKey !== args.organizationId) {
            throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
        }

        // Checked again where the row is written, like the plan: a caller of this mutation cannot skip it.
        if (args.assuranceGiven !== true) {
            throw new LunoraError("VALIDATION_ERROR", ASSURANCE_REQUIRED);
        }

        const [site, { plan }] = await Promise.all([ctx.db.get("sites", args.siteId), orgPlan(ctx, args.organizationId)]);

        // Checked again where the row is written: the proof may have been lost or the plan changed since `set` looked.
        if (!site || site.organizationId !== args.organizationId || site.verification.state !== "verified" || !plan.limits.siteLogin) {
            throw new LunoraError("UNPROCESSABLE", "this site cannot hold login details");
        }

        const existing = await ctx.db
            .query("site_logins")
            .withIndex("bySite", (q) => q.eq("siteId", args.siteId))
            .first();
        const { assuranceGiven: _given, siteId, ...fields } = args;
        // A replaced row starts clean: the details are new, so the last result is not theirs. The assurance is the server's record of who gave it, when, and under which terms.
        const row = { ...fields, assuranceAt: ctx.now, assuranceBy: args.createdBy, assuranceTermsVersion: TERMS_VERSION, siteId, updatedAt: ctx.now };

        if (existing) {
            await ctx.db.replace("site_logins", existing._id, row);
        } else {
            await ctx.db.insert("site_logins", row);
        }

        await recordActivity(ctx, { action: "login.set", actorId: args.createdBy, organizationId: args.organizationId, subjectId: String(siteId), subjectType: "site" });
        ctx.log.info("login.set", { organizationId: args.organizationId, subjectId: String(siteId) });

        return null;
    });

/**
 * Saves a site's login. The password is sealed here, in the action, and goes no further in the clear. A problem is a fixed code
 * (`login: <problem>`), never a text that carries what was typed.
 */
export const set = action
    .input({
        /** The ticked box: the operator of the site agreed to the login, and the account is a test account made for the checks. Refused unless `true`. */
        assuranceGiven: v.boolean(),
        loginUrl: v.string().max(2048),
        // `v.sensitive`: the request log, Logpush and the dev capture mask the value, so the password is in no log row.
        password: v.sensitive(v.string().max(1000)),
        passwordSelector: v.optional(v.string().max(1000)),
        paths: v.array(v.string().max(2048)).max(50),
        siteId: v.id("sites"),
        submitSelector: v.optional(v.string().max(1000)),
        successCheck: successCheckValue,
        username: v.sensitive(v.string().max(1000)),
        usernameSelector: v.optional(v.string().max(1000)),
    })
    .use(saveLimit)
    .action(async ({ args, ctx }): Promise<null> => {
        const { organizationId, userId } = await requireAction(ctx, "logins.manage");

        if (args.assuranceGiven !== true) {
            throw new LunoraError("VALIDATION_ERROR", ASSURANCE_REQUIRED);
        }

        const state = await ctx.runQuery(internal.site_logins.setCheck, { organizationId, siteId: args.siteId });

        if (state.address === null) {
            throw new LunoraError("NOT_FOUND", "site not found");
        }

        if (!state.included) {
            throw planLimitError("the plan does not include a login for a site");
        }

        if (!state.verified) {
            throw new LunoraError("UNPROCESSABLE", "verify the domain before login details are stored");
        }

        if (!(await isSecretBoxAvailable(ctx))) {
            throw new LunoraError("SERVICE_UNAVAILABLE", "login details cannot be stored here yet");
        }

        const checked = checkLoginInput(state.address, args);

        if (!checked.ok) {
            throw new LunoraError("VALIDATION_ERROR", `login: ${checked.problem}`);
        }

        const { password, username } = checked.value;
        let sealed: string;

        try {
            sealed = await seal(ctx, SEAL_KIND, String(args.siteId), JSON.stringify({ password, username }));
        } catch (error) {
            // Only the code of the secret box is passed on: any other error is not rethrown with a message that could name the input.
            throw new LunoraError("SERVICE_UNAVAILABLE", error instanceof Error && error.message === SECRET_BOX_UNAVAILABLE ? "login details cannot be stored here yet" : "login details could not be stored");
        }

        await ctx.runMutation(internal.site_logins.store, {
            assuranceGiven: true,
            createdBy: userId,
            loginUrl: checked.value.loginUrl,
            maskedUsername: maskUsername(username),
            organizationId,
            ...(checked.value.passwordSelector === undefined ? {} : { passwordSelector: checked.value.passwordSelector }),
            paths: checked.value.paths,
            sealed,
            siteId: args.siteId,
            ...(checked.value.submitSelector === undefined ? {} : { submitSelector: checked.value.submitSelector }),
            successCheck: checked.value.successCheck,
            ...(checked.value.usernameSelector === undefined ? {} : { usernameSelector: checked.value.usernameSelector }),
        });
        // Ids only: never a field of the input.
        ctx.log.info("login.saved", { organizationId, subjectId: String(args.siteId) });

        return null;
    });

/** Removes the site's login details. */
export const remove = rlsMutation
    .input({ siteId: v.id("sites") })
    .use(rateLimit(writeLimiter, "logins", { key: byCaller }))
    .mutation(async ({ args: { siteId }, ctx }): Promise<null> => {
        const { organizationId, userId } = await requireAction(ctx, "logins.manage");
        const site = await ctx.db.get("sites", siteId);

        if (!site || site.organizationId !== organizationId) {
            throw new LunoraError("NOT_FOUND", "site not found");
        }

        if (!(await eraseLogin(ctx as MutationCtx, organizationId, siteId, "owner", userId))) {
            throw new LunoraError("NOT_FOUND", "no login stored for this site");
        }

        ctx.log.info("login.remove_requested", { organizationId, subjectId: String(siteId) });

        return null;
    });

/**
 * The stored login of a site for the run's action (and for "Login testen"): the row with its sealed text, or `null` when there is none, the
 * site is not verified, or the plan does not include logins. Internal: the sealed text goes to an action only to be opened there.
 */
export const forRun = rlsInternalQuery.input({ organizationId: v.string(), siteId: v.id("sites") }).query(async ({ args: { organizationId, siteId }, ctx }): Promise<StoredLogin | null> => {
    const [site, row, { plan }] = await Promise.all([
        ctx.db.get("sites", siteId),
        ctx.db
            .query("site_logins")
            .withIndex("bySite", (q) => q.eq("siteId", siteId))
            .first(),
        orgPlan(ctx, organizationId),
    ]);

    if (!site || !row || site.organizationId !== organizationId || row.organizationId !== organizationId || site.verification.state !== "verified" || !plan.limits.siteLogin) {
        return null;
    }

    return {
        address: site.address,
        loginUrl: row.loginUrl,
        passwordSelector: row.passwordSelector ?? null,
        paths: row.paths,
        paused: row.pausedAt !== undefined,
        sealed: row.sealed,
        submitSelector: row.submitSelector ?? null,
        successCheck: row.successCheck,
        usernameSelector: row.usernameSelector ?? null,
    };
});

/** How many failed logins in a row pause the step. */
export const PAUSE_AFTER = 2;

/**
 * Keeps what the last login came to: for the screen, and for the count of failed logins in a row. A result that is the login's own (the
 * details were not taken, a captcha, a second factor, no form, an unsafe form) counts; one that is not (an engine or a browser that could not
 * be reached) is no failed login and leaves the count; a success starts it again. The second failure pauses the step, and answers `paused` so
 * the caller mails the owners once. Only new details end the pause (`store`). With `actorId` (a person tested it) the feed says so, with the code.
 */
export const recordResult = rlsInternalMutation
    .input({ actorId: v.optional(v.string()), organizationId: v.string(), result: resultValue, siteId: v.id("sites") })
    .mutation(async ({ args, ctx }): Promise<{ paused: boolean }> => {
        if (ctx.shardKey !== args.organizationId) {
            throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
        }

        const row = await ctx.db
            .query("site_logins")
            .withIndex("bySite", (q) => q.eq("siteId", args.siteId))
            .first();

        // Erased since the run began (the site was removed, the proof lost): there is nothing to record on.
        if (!row || row.organizationId !== args.organizationId) {
            return { paused: false };
        }

        const before = row.failures ?? 0;
        const failures = args.result === "ok" ? 0 : args.result === "unavailable" ? before : before + 1;
        const isPaused = failures >= PAUSE_AFTER && row.pausedAt === undefined;

        await ctx.db.patch("site_logins", row._id, { failures, lastAt: ctx.now, lastResult: args.result, ...(isPaused ? { pausedAt: ctx.now } : {}) });

        if (args.actorId !== undefined) {
            await recordActivity(ctx, { action: "login.tested", actorId: args.actorId, meta: { result: args.result }, organizationId: args.organizationId, subjectId: String(args.siteId), subjectType: "site" });
        }

        if (isPaused) {
            await recordActivity(ctx, { action: "login.paused", actorId: "system", organizationId: args.organizationId, subjectId: String(args.siteId), subjectType: "site" });
            ctx.log.info("login.paused", { organizationId: args.organizationId, subjectId: String(args.siteId) });
        }

        return { paused: isPaused };
    });

/**
 * "Login testen": logs in with the stored details and answers how it went, and reads no page. The details are opened here, in the action,
 * sent to the engine over a link that may carry them (`isLoginLinkAllowed`), and gone when the action ends. The answer is a code. For a confirmed site that has a
 * check header the test sends it too (`checkHeaderForRun`), so a login behind bot protection can be tested the way the checks reach the site.
 */
export const test = action
    .input({ siteId: v.id("sites") })
    .use(testLimit)
    .action(async ({ args: { siteId }, ctx }): Promise<{ result: LoginResult }> => {
        const { organizationId, userId } = await requireAction(ctx, "logins.manage");
        const row = await ctx.runQuery(internal.site_logins.forRun, { organizationId, siteId });

        if (row === null) {
            throw new LunoraError("NOT_FOUND", "no login stored for this site");
        }

        const { fetch: engineFetch, secret: engineSecret, url: engineUrl } = await readEngineLink(ctx, "runs");
        let result: LoginResult = "unavailable";

        // A link that could carry the password in the clear is not used: the test says it could not be made.
        if (isLoginLinkAllowed(engineUrl, import.meta.env.DEV) && engineSecret !== undefined) {
            const credentials = await openLogin(ctx, String(siteId), row as StoredLogin);

            if (credentials !== "unreadable") {
                // The site's secret check header, so the test gets through the bot protection the checks get through: only for a confirmed site that has a value (the owner asked for it
                // before), on the link and signature the password travels on, and never made here. A failure only leaves it out. It goes into the request body and nowhere else.
                const checkHeader = await checkHeaderForRun(ctx, organizationId, String(siteId), { isDevelopment: import.meta.env.DEV, secret: engineSecret, url: engineUrl });

                result = await callEngineLoginTest(engineFetch, engineUrl, { ...(checkHeader === undefined ? {} : { checkHeader }), credentials, url: row.address }, engineSecret);
            }
        }

        const recorded = await ctx.runMutation(internal.site_logins.recordResult, { actorId: userId, organizationId, result, siteId });

        if (recorded.paused) {
            await noticeLoginPaused(ctx, { host: new URL(row.address).hostname, organizationId, siteId: String(siteId) });
        }

        ctx.log.info("login.tested", { organizationId, result, subjectId: String(siteId) });

        return { result };
    });
