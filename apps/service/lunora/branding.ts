/**
 * The agency's name and logo on its reports (Agency plan, `limits.whiteLabel`).
 *
 * Stored on the organisation's `org_settings` row: the name as text, the logo as a data URL the server builds from checked
 * bytes (`lib/logo.ts`). The plan is checked when it is written and again when it is read, so a downgrade hides the
 * branding without deleting it.
 */
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import type { MutationCtx, QueryCtx } from "#lunora/_generated/server.js";
import { v } from "#lunora/_generated/server.js";

import { requireAction, viaOf } from "./authz.js";
import type { Branding } from "./lib/logo.js";
import { cleanReportName, isLogoSrc, MAX_LOGO_BASE64, MAX_REPORT_NAME, readLogo } from "./lib/logo.js";
import { orgPlan } from "./lib/org-plan.js";
import { byCaller, dbLimiter } from "./ratelimit/index.js";
import { recordActivity } from "./saas/index.js";
import { planLimitError } from "./lib/refusal.js";
import { rlsMutation, rlsQuery } from "./policies/index.js";

const limits = { write: { kind: "token bucket", period: 60_000, rate: 30 } } as const;

const limiter = dbLimiter(limits);

/**
 * What an organisation's reports carry in their header, or `null` when the plan has no white label or nothing is set. A stored
 * logo that is not the data URL the server writes is dropped here too: what reaches an `<img>` is always checked.
 */
export const brandingFor = async (ctx: QueryCtx | MutationCtx, organizationId: string): Promise<Branding | null> => {
    const { plan, row } = await orgPlan(ctx, organizationId);

    if (!row || !plan.limits.whiteLabel) {
        return null;
    }

    const name = row.reportName ?? null;
    const logo = isLogoSrc(row.logo) ? row.logo : null;

    return name === null && logo === null ? null : { logo, name };
};

/** The branding to edit, and whether the plan allows it. Any role that reads reports may see it. */
export const get = rlsQuery.query(async ({ ctx }): Promise<{ allowed: boolean; branding: Branding | null }> => {
    const { organizationId } = await requireAction(ctx, "runs.read");
    const { plan, row } = await orgPlan(ctx, organizationId);

    return { allowed: row !== null && plan.limits.whiteLabel, branding: await brandingFor(ctx, organizationId) };
});

export type LogoProblem = "empty" | "not_an_image" | "too_large" | "unsafe_svg";

const LOGO_MESSAGE: Record<LogoProblem, string> = {
    empty: "the logo is empty",
    not_an_image: "the logo must be a PNG, JPEG, WebP or SVG image",
    too_large: "the logo is larger than 64 KB",
    unsafe_svg: "the SVG contains a script or an external reference",
};

/**
 * Sets the report name and/or the logo. A field left out stays as it is; `null` clears it. The logo arrives as base64 of the
 * file's bytes: its type comes from the bytes, never from what the client says.
 */
export const set = rlsMutation
    .input({ logoBase64: v.optional(v.union(v.string().max(MAX_LOGO_BASE64 * 2), v.null())), reportName: v.optional(v.union(v.string().max(MAX_REPORT_NAME * 4), v.null())) })
    .use(rateLimit(limiter, "write", { key: byCaller }))
    .mutation(async ({ args, ctx }): Promise<null> => {
        const { organizationId, userId } = await requireAction(ctx, "report.branding");
        const { plan, row } = await orgPlan(ctx, organizationId);

        if (!row || !plan.limits.whiteLabel) {
            throw planLimitError("your own name and logo on reports are part of the Agency plan");
        }

        const patch: { logo?: string | null; reportName?: string | null } = {};
        const fields: string[] = [];

        if (args.reportName !== undefined) {
            const name = args.reportName === null ? "" : cleanReportName(args.reportName);

            if (name === undefined) {
                throw new LunoraError("VALIDATION_ERROR", `the name is longer than ${MAX_REPORT_NAME} characters`);
            }

            patch.reportName = name === "" ? null : name;
            fields.push("name");
        }

        if (args.logoBase64 !== undefined) {
            if (args.logoBase64 === null) {
                patch.logo = null;
            } else {
                const logo = readLogo(args.logoBase64);

                if (!logo.ok) {
                    throw new LunoraError("VALIDATION_ERROR", LOGO_MESSAGE[logo.problem]);
                }

                patch.logo = logo.dataUrl;
            }

            fields.push("logo");
        }

        if (fields.length === 0) {
            return null;
        }

        await ctx.db.patch("org_settings", row._id, patch);
        // Which fields changed, never the logo itself: the feed holds ids, counts and codes.
        await recordActivity(ctx, {
            action: "report.branding_changed",
            actorId: userId,
            meta: { fields, ...(await viaOf(ctx)) },
            organizationId,
            subjectType: "organization",
        });
        ctx.log.info("report.branding_changed", { fields, organizationId });

        return null;
    });
