/**
 * Who calls the HTTP API: an organisation's API key (`Authorization: Bearer lnth_…`) on a `/api/v1` path, mapped to an identity like a
 * web session's, so `authorizeShard` and `requireAction` decide as for anyone else.
 *
 * - Only on `/api/v1`. A key sent anywhere else is no identity at all.
 * - Only a key of the API's own configuration (`lunora/api/auth.ts`): a personal token of the MCP server does not open it, and a key
 *   of this API does not open `/mcp` (`lunora/mcp/identity.ts` looks up the default configuration only).
 * - The organisation is the key's owner. The key outlives the person who made it, so nobody's membership is read.
 * - The role is `member` and nothing more, narrowed again by the key's scopes in `requireAction`: the actions in
 *   `lib/permissions.ts` (`API_READ_ACTIONS`, `API_RUN_ACTIONS`) are all a key reaches. Never `appRole`.
 */
import type { AuthEnv } from "../auth/index.js";
import { getAuth } from "../auth/index.js";
import { apiKeyScope } from "../lib/api-key-scope.js";
import { errorCodeOf, logFailure } from "../lib/failure.js";
import { API_CONFIG_ID } from "./auth.js";

export const API_PREFIX = "/api/v1/";

export interface ApiIdentity {
    activeOrganizationId: string;
    apiClient: string;
    apiScopes: string;
    orgId: string;
    orgRole: string;
    userId: string;
    [claim: string]: unknown;
}

interface VerifiedKey {
    configId?: string | null;
    enabled?: boolean | null;
    id: string;
    permissions?: unknown;
    referenceId: string;
}

/** The plugin endpoint used here; `LunoraAuth`'s type does not carry plugin endpoints. */
interface VerifyApi {
    verifyApiKey: (input: { body: { configId: string; key: string } }) => Promise<{ key: VerifiedKey | null; valid: boolean }>;
}

/** The key sent as a bearer token, when the request carries one. */
export const bearerKey = (request: Request): string | undefined => /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];

/** The identity of an API request, or undefined for any other request or an unknown, revoked, expired or foreign key. */
export const apiIdentity = async (env: AuthEnv, request: Request): Promise<ApiIdentity | undefined> => {
    if (!new URL(request.url).pathname.startsWith(API_PREFIX)) {
        return undefined;
    }

    const key = bearerKey(request);

    if (key === undefined) {
        return undefined;
    }

    const verified = await (getAuth(env).api as unknown as VerifyApi).verifyApiKey({ body: { configId: API_CONFIG_ID, key } }).catch((error: unknown) => {
        logFailure("api.key_lookup_failed", { error: errorCodeOf(error) });

        return undefined;
    });
    const record = verified?.valid ? verified.key : null;

    // The plugin looks a key up under the configuration asked for; the check here is the second one, on what came back.
    if (!record || record.enabled === false || record.configId !== API_CONFIG_ID || record.referenceId === "") {
        return undefined;
    }

    return {
        activeOrganizationId: record.referenceId,
        apiClient: `key:${record.id}`,
        apiScopes: apiKeyScope(record) === "run" ? "read run" : "read",
        orgId: record.referenceId,
        orgRole: "member",
        userId: `apikey:${record.id}`,
    };
};
