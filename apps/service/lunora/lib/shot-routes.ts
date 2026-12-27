/**
 * The two routes that serve a picture of a finding (`lib/shots.ts`), as functions of the request context, the secret and the bucket, so a test can
 * call them without the Worker. `http.ts` registers them. In both, the caller is checked and the key is named by a query on the organisation's
 * shard (`runs.shotAccess`, `runs.sharedShotAccess`) before the bucket is touched.
 */
import type { httpAction } from "lunorash/server";

import { api } from "../_generated/api.js";
import { readToken } from "./share-token.js";
import type { ShotsBucket } from "./shots.js";
import { shotResponse } from "./shots.js";

type HttpCtx = Parameters<Parameters<typeof httpAction>[0]>[0];

const NO_STORE = { "cache-control": "no-store" };

const gone = (): Response => Response.json({ error: "not_found" }, { headers: NO_STORE, status: 404 });

/**
 * `/report-shots/:runId/:id`: a picture for a signed-in member who may read runs. The organisation is the session's own, never the path's. 401 without
 * a session, 403 for a caller the action refuses, 404 for anything else (another organisation's run, an id that is not ours, a missing object).
 */
export const reportShot = async (ctx: HttpCtx, request: Request, bucketOf: () => Promise<ShotsBucket | undefined>): Promise<Response> => {
    const identity: Record<string, unknown> = (await ctx.auth.getIdentity()) ?? {};
    const organizationId = identity["activeOrganizationId"];
    const [, , runId = "", id = ""] = new URL(request.url).pathname.split("/");

    if (!ctx.auth.userId || typeof organizationId !== "string") {
        return Response.json({ error: "unauthorized" }, { headers: NO_STORE, status: 401 });
    }

    try {
        const key = await ctx.forShard(organizationId).runQuery(api.runs.shotAccess, { id, runId: runId as never });

        return await shotResponse(await bucketOf(), key);
    } catch (error) {
        const code = (error as { code?: unknown }).code;
        const isRefused = code === "FORBIDDEN" || code === "UNAUTHORIZED";

        return Response.json({ error: isRefused ? "forbidden" : "not_found" }, { headers: NO_STORE, status: isRefused ? 403 : 404 });
    }
};

/**
 * `/shared-report/:token/shots/:id`: a picture of a shared report. The token in the path is the whole authorisation; its signature and expiry are read
 * before any query or bucket access, and `runs.sharedShotAccess` limits it to the run the token names. Every refusal is the same 404.
 */
export const sharedShot = async (ctx: HttpCtx, request: Request, options: { bucketOf: () => Promise<ShotsBucket | undefined>; now: number; secret: string }): Promise<Response> => {
    const [, , token = "", , id = ""] = new URL(request.url).pathname.split("/");
    const claims = await readToken(options.secret, token, options.now);

    if (claims === undefined) {
        return gone();
    }

    try {
        const key = await ctx.forShard(claims.organizationId).runQuery(api.runs.sharedShotAccess, { id });

        return key === null ? gone() : await shotResponse(await options.bucketOf(), key);
    } catch {
        return gone();
    }
};
