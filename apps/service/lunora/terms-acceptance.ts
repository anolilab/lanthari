/**
 * The record that whoever created an organisation confirmed they act as a business (§ 14 BGB) and accepted the terms of that day.
 *
 * It is written on the organisation's own shard right after better-auth created the organisation (`afterCreateOrganization` in
 * `lunora/auth/index.ts`), once per organisation. The version and the time are the server's: `TERMS_VERSION` and `ctx.now`, never
 * what the request says. Nothing reads this table to decide access, so organisations that exist from before it stay as they are; only the visit under AI
 * crawlers' names waits for the version that brought it in (`acceptedTerms`).
 * It stays until the organisation is erased (`lunora/privacy.ts`), because it is the proof of what was agreed.
 *
 * A later version applies to an organisation only when its owner expressly agrees (§ 9 of the terms). `pending` says whether the owner still has
 * to be asked, `answer` stores what they said in `terms_answers`, beside the first acceptance, which is never changed.
 */
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import type { QueryCtx } from "#lunora/_generated/server.js";
import { v } from "#lunora/_generated/server.js";

import { TERMS_VERSION } from "../src/lib/terms-version.js";
import { requireAction } from "./authz.js";
import { COMPANY_NAME_MAX, COMPANY_NAME_MIN } from "./lib/business-confirmation.js";
import { rlsInternalMutation, rlsMutation, rlsQuery } from "./policies/index.js";
import { byCaller, dbLimiter } from "./ratelimit/index.js";
import { recordActivity } from "./saas/index.js";

const limiter = dbLimiter({ write: { kind: "token bucket", period: 60_000, rate: 30 } } as const);

/** Records the acceptance. A second call for the same organisation changes nothing. Internal: better-auth's hook calls it. */
export const record = rlsInternalMutation
    .input({ companyName: v.string().max(COMPANY_NAME_MAX), organizationId: v.string(), userId: v.string() })
    .mutation(async ({ args: { companyName, organizationId, userId }, ctx }): Promise<void> => {
        if (ctx.shardKey !== organizationId) {
            throw new LunoraError("FORBIDDEN", "the acceptance belongs on the organization's own shard");
        }

        const name = companyName.trim();

        if (name.length < COMPANY_NAME_MIN) {
            throw new LunoraError("VALIDATION_ERROR", "the company name is missing");
        }

        const existing = await ctx.db
            .query("terms_acceptances")
            .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
            .first();

        if (existing) {
            return;
        }

        await ctx.db.insert("terms_acceptances", { acceptedAt: ctx.now, companyName: name, organizationId, termsVersion: TERMS_VERSION, userId });
    });

/** The versions the organisation has agreed to and the one it was last asked about. The dates sort as text. */
const standing = async (ctx: Pick<QueryCtx, "db">, organizationId: string) => {
    const first = await ctx.db
        .query("terms_acceptances")
        .withIndex("byOrg", (q) => q.eq("organizationId", organizationId))
        .first();
    const answers = await ctx.db
        .query("terms_answers")
        .withIndex("byOrgVersion", (q) => q.eq("organizationId", organizationId))
        .collect();
    const accepted = [...(first === null ? [] : [first.termsVersion]), ...answers.filter((row) => row.answer === "accepted").map((row) => row.termsVersion)].sort().at(-1) ?? null;

    return { accepted, current: answers.find((row) => row.termsVersion === TERMS_VERSION) ?? null };
};

/** The latest version of the terms the organisation has agreed to, or `null` when it never agreed to one. Read by what a version brought in and what must wait for the agreement (`runs.claimCrawlerVisit`). */
export const acceptedTerms = async (ctx: Pick<QueryCtx, "db">, organizationId: string): Promise<string | null> => (await standing(ctx, organizationId)).accepted;

/**
 * The version in force the organisation has not agreed to, with the last one it did (`null` for an organisation from before the record) and whether
 * the owner said no to this one: then the app does not ask again, and the billing settings keep the offer. `null` when the organisation has agreed.
 * Support acting as the owner is never asked.
 */
export const pending = rlsQuery.query(async ({ ctx }): Promise<{ accepted: string | null; declined: boolean; version: string } | null> => {
    const { organizationId } = await requireAction(ctx, "terms.accept");

    if ((await ctx.auth.getIdentity())?.impersonated === true) {
        return null;
    }

    const { accepted, current } = await standing(ctx, organizationId);

    return accepted === TERMS_VERSION ? null : { accepted, declined: current?.answer === "declined", version: TERMS_VERSION };
});

/**
 * Stores the owner's answer. `version` is the one the screen showed: a tab left open across a deploy is refused, so nobody agrees to a text they
 * did not see. An acceptance is final; a "no" can still become a "yes".
 */
export const answer = rlsMutation
    .input({ answer: v.union(v.literal("accepted"), v.literal("declined")), version: v.string().max(10) })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args, ctx }): Promise<null> => {
        const { organizationId, userId } = await requireAction(ctx, "terms.accept");

        if ((await ctx.auth.getIdentity())?.impersonated === true) {
            throw new LunoraError("FORBIDDEN", "the terms are not answered while acting as someone else");
        }

        if (args.version !== TERMS_VERSION) {
            throw new LunoraError("CONFLICT", "the terms changed since this page was loaded");
        }

        const { accepted, current } = await standing(ctx, organizationId);

        if (accepted === TERMS_VERSION || current?.answer === args.answer) {
            return null;
        }

        const given = { answer: args.answer, answeredAt: ctx.now, userId };

        await (current === null ? ctx.db.insert("terms_answers", { ...given, organizationId, termsVersion: TERMS_VERSION }) : ctx.db.patch("terms_answers", current._id, given));
        await recordActivity(ctx, { action: `terms.${args.answer}`, actorId: userId, meta: { version: TERMS_VERSION }, organizationId, subjectId: organizationId, subjectType: "organization" });

        return null;
    });
