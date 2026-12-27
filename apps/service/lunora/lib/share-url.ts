import { appBaseUrl, readEnv } from "./env.js";
import { makeToken } from "./share-token.js";

/**
 * The signed link to one stored run, valid for `days` from now. The caller has already decided that the organisation's plan
 * has share links and that the run is theirs (`runs.shareAllowed`); this only builds and signs the address.
 */
export const shareUrl = async (ctx: { env?: Record<string, unknown> | undefined }, organizationId: string, runId: string, days: number): Promise<{ expiresAt: number; url: string }> => {
    const expiresAt = Date.now() + days * 24 * 3_600_000;
    const secret = (await readEnv(ctx, "BETTER_AUTH_SECRET")) ?? "";

    return { expiresAt, url: `${await appBaseUrl(ctx)}/shared/${await makeToken(secret, organizationId, runId, expiresAt)}` };
};
