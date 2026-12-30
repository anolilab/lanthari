import type { httpAction } from "lunorash/server";

import { errorCodeOf, errorField, isKnownRefusalCode, logFailure } from "./failure.js";
import { REFUSAL_STATUS } from "./refusal.js";

type HttpCtx = Parameters<Parameters<typeof httpAction>[0]>[0];

/** The session's active organisation, or undefined when there is no signed-in session with one. The organisation is never taken from the path. */
export const sessionOrganization = async (ctx: HttpCtx): Promise<{ organizationId: string } | undefined> => {
    const identity: Record<string, unknown> = (await ctx.auth.getIdentity()) ?? {};
    const organizationId = identity["activeOrganizationId"];

    return ctx.auth.userId && typeof organizationId === "string" ? { organizationId } : undefined;
};

/** The refusal of a shard query for an HTTP route: 402 for a plan limit, 403 for a refused caller, 404 for everything else. An unexpected failure is logged as `event`. */
export const refusalResponse = (error: unknown, headers: Record<string, string>, event: string): Response => {
    const code = errorField(error, "code");

    if (!isKnownRefusalCode(code)) {
        logFailure(event, { error: errorCodeOf(error) });
    }

    if (code === "PLAN_LIMIT") {
        return Response.json({ error: "plan_limit" }, { headers, status: REFUSAL_STATUS.PLAN_LIMIT });
    }

    const isRefused = code === "FORBIDDEN" || code === "UNAUTHORIZED";

    return Response.json({ error: isRefused ? "forbidden" : "not_found" }, { headers, status: isRefused ? 403 : 404 });
};
