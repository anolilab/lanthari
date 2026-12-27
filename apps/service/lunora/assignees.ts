/**
 * Who works on a finding. The members of an organisation are better-auth's records, which a shard cannot read, so the person
 * who is assigned is checked here, in an action, before the shard writes the assignment (`findings.applyAssignee`).
 */
import { env as workerEnv } from "cloudflare:workers";
import { LunoraError } from "@lunora/errors";
import { rateLimit } from "lunorash/ratelimit";

import { internal } from "#lunora/_generated/internal.js";
import { action, v } from "#lunora/_generated/server.js";

import type { AuthEnv } from "./auth/index.js";
import { getAuth } from "./auth/index.js";
import { requireAction, viaOf } from "./authz.js";
import { actionRateLimiter, byCaller } from "./ratelimit/index.js";

const env = workerEnv as unknown as AuthEnv;
const limits = { assign: { kind: "token bucket", period: 60_000, rate: 60 } } as const;

/** Whether `userId` is a member of the organisation, by better-auth's member record. */
const isMember = async (organizationId: string, userId: string): Promise<boolean> => {
    const { adapter } = await getAuth(env).$context;

    return (await adapter.findOne({ model: "member", where: [{ field: "organizationId", value: organizationId }, { field: "userId", value: userId }] })) !== null;
};

/** Assigns a finding of a site to a member, or clears it with `null`. Whoever may triage may assign; the status stays as it is. */
export const assign = action
    .input({ anchor: v.string().max(2048), assigneeId: v.union(v.string().max(200), v.null()), siteId: v.id("sites") })
    .use(rateLimit((ctx) => actionRateLimiter(ctx, limits), "assign", { key: byCaller }))
    .action(async ({ args, ctx }): Promise<{ assigneeId: string | null }> => {
        const { organizationId, userId } = await requireAction(ctx, "findings.triage");

        if (args.assigneeId !== null && !(await isMember(organizationId, args.assigneeId))) {
            throw new LunoraError("VALIDATION_ERROR", "the assignee is not a member of this organization");
        }

        ctx.log.info("finding.assign", { organizationId, subjectId: String(args.siteId) });

        return ctx.runMutation(internal.findings.applyAssignee, {
            anchor: args.anchor,
            assigneeId: args.assigneeId,
            organizationId,
            siteId: args.siteId,
            userId,
            via: (await viaOf(ctx)).via,
        });
    });
