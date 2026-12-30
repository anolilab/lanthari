/**
 * Who calls the MCP server (plan 012, step 9, decision 8): an access token from the OAuth sign-in or a personal token,
 * mapped to an identity like a web session's, so `authorizeShard` and `requireAction` decide as for anyone else.
 *
 * - Only on the `/mcp` route. A token sent anywhere else is no identity at all, so the functions a token reaches are the
 *   ones the tools call, and `requireAction` narrows them again to the actions an MCP client may run.
 * - The organisation comes from the credential (the access token's `org` claim, the personal token's organisation), and
 *   the membership and role are read again on every request: a person who leaves loses access at once.
 * - Never `appRole`: a token cannot reach the admin view, even if its person is a platform admin.
 * - A personal token stops working when its person may no longer make tokens (`mcp.tokens`).
 */
import type { JSONWebKeySet, JWTPayload } from "jose";
import { createLocalJWKSet, jwtVerify } from "jose";

import type { AuthEnv } from "../auth/index.js";
import { getAuth } from "../auth/index.js";
import { errorCodeOf, logFailure } from "../lib/failure.js";
import { can, isClientRole } from "../lib/permissions.js";
import { tokenOrganization } from "../lib/token-metadata.js";
import { PERSONAL_CONFIG_ID } from "./auth.js";
import { isMcpEnabled, MCP_PATH, MCP_READ, MCP_WRITE, mcpResource } from "./catalog.js";

export interface McpIdentity {
    activeOrganizationId: string;
    mcpClient: string;
    mcpScopes: string;
    orgId: string;
    orgRole: string;
    userId: string;
    [claim: string]: unknown;
}

interface VerifiedKey {
    configId?: string | null;
    enabled?: boolean | null;
    id: string;
    metadata?: unknown;
    permissions?: Record<string, string[]> | null;
    referenceId: string;
}

/** The plugin endpoint used here; `LunoraAuth`'s type does not carry plugin endpoints. */
interface VerifyApi {
    verifyApiKey: (input: { body: { configId: string; key: string } }) => Promise<{ key: VerifiedKey | null; valid: boolean }>;
}

/** The person's role in the organisation, or undefined when they are not a member or are suspended (a platform ban). */
const roleIn = async (env: AuthEnv, userId: string, organizationId: string): Promise<string | undefined> => {
    const { adapter } = await getAuth(env).$context;
    const [member, user] = await Promise.all([
        adapter.findOne<{ role: string }>({ model: "member", where: [{ field: "userId", value: userId }, { field: "organizationId", value: organizationId }] }),
        adapter.findOne<{ banExpires?: Date | number | string | null; banned?: boolean | null }>({ model: "user", where: [{ field: "id", value: userId }] }),
    ]);
    const banned = user?.banned === true && (user.banExpires === null || user.banExpires === undefined || new Date(user.banExpires).getTime() > Date.now());

    // A client of an agency has no MCP access: not by a grant and not by a token (`lib/permissions.ts`).
    return user === null || banned || isClientRole(member?.role) ? undefined : member?.role;
};

/** A stored scope list: an array from the adapter, or the JSON or space-separated text it may hand back from D1. */
const scopeList = (stored: string[] | string | null | undefined): string[] => {
    if (Array.isArray(stored)) {
        return stored;
    }

    const text = String(stored ?? "").trim();

    if (text.startsWith("[")) {
        try {
            const parsed: unknown = JSON.parse(text);

            return Array.isArray(parsed) ? parsed.filter((scope): scope is string => typeof scope === "string") : [];
        } catch {
            return [];
        }
    }

    return text.split(" ");
};

/**
 * The scopes of the person's current consent for this client and organisation, or undefined when there is none: revoking
 * it in Settings ends the access at once, and narrowing it narrows tokens issued under the wider one.
 */
const consentedScopes = async (env: AuthEnv, userId: string, clientId: string, organizationId: string): Promise<ReadonlySet<string> | undefined> => {
    const { adapter } = await getAuth(env).$context;
    const consent = await adapter.findOne<{ scopes?: string[] | string | null }>({
        model: "oauthConsent",
        where: [
            { field: "userId", value: userId },
            { field: "clientId", value: clientId },
            { field: "referenceId", value: organizationId },
        ],
    });

    if (consent === null) {
        return undefined;
    }

    return new Set(scopeList(consent.scopes));
};

/** The jwt plugin's key-set endpoint, called on the server (no HTTP); `LunoraAuth`'s type does not carry plugin endpoints. */
interface JwksApi {
    getJwks: () => Promise<JSONWebKeySet>;
}

/**
 * The claims of a valid access token for this resource, or undefined: the signature against the provider's own key set,
 * the issuer (this deployment's auth server), the audience (the `/mcp` resource) and the expiry.
 */
const accessTokenClaims = async (env: AuthEnv, request: Request): Promise<JWTPayload | undefined> => {
    const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];

    if (token === undefined) {
        return undefined;
    }

    try {
        const resource = mcpResource(env);
        const keys = createLocalJWKSet(await (getAuth(env).api as unknown as JwksApi).getJwks());
        // An access token of the provider only: not a session JWT or an ID token signed with the same key.
        const { payload } = await jwtVerify(token, keys, {
            algorithms: ["EdDSA"],
            audience: resource,
            issuer: `${new URL(resource).origin}/api/auth`,
            requiredClaims: ["azp", "sub"],
            typ: "at+jwt",
        });

        return payload;
    } catch {
        return undefined;
    }
};

const fromAccessToken = async (env: AuthEnv, request: Request): Promise<McpIdentity | undefined> => {
    const claims = await accessTokenClaims(env, request);
    const userId = typeof claims?.sub === "string" ? claims.sub : undefined;
    const organizationId = typeof claims?.["org"] === "string" ? claims["org"] : undefined;

    if (userId === undefined || organizationId === undefined) {
        return undefined;
    }

    const clientId = String(claims?.["azp"] ?? "");
    const [role, granted] = await Promise.all([roleIn(env, userId, organizationId), consentedScopes(env, userId, clientId, organizationId)]);
    const scopes = String(claims?.["scope"] ?? "")
        .split(" ")
        .filter((scope) => (scope === MCP_READ || scope === MCP_WRITE) && granted?.has(scope) === true);

    return role === undefined || granted === undefined
        ? undefined
        : { activeOrganizationId: organizationId, mcpClient: `oauth:${clientId}`, mcpScopes: scopes.join(" "), orgId: organizationId, orgRole: role, userId };
};

const fromPersonalToken = async (env: AuthEnv, key: string): Promise<McpIdentity | undefined> => {
    const verified = await (getAuth(env).api as unknown as VerifyApi).verifyApiKey({ body: { configId: PERSONAL_CONFIG_ID, key } }).catch((error: unknown) => {
        logFailure("mcp.key_lookup_failed", { error: errorCodeOf(error) });

        return undefined;
    });
    const record = verified?.valid ? verified.key : null;

    // A personal token is the plugin's default configuration (a key stored before there were two has none): an organisation's API key is not one.
    if (!record || record.enabled === false || (record.configId ?? PERSONAL_CONFIG_ID) !== PERSONAL_CONFIG_ID) {
        return undefined;
    }

    const organizationId = tokenOrganization(record);
    const role = organizationId === undefined ? undefined : await roleIn(env, record.referenceId, organizationId);

    if (organizationId === undefined || role === undefined || !can(role, "mcp.tokens")) {
        return undefined;
    }

    const lanthari = record.permissions?.["lanthari"] ?? [];
    const scopes = [MCP_READ, ...(lanthari.includes("write") ? [MCP_WRITE] : [])];

    return { activeOrganizationId: organizationId, mcpClient: `token:${record.id}`, mcpScopes: scopes.join(" "), orgId: organizationId, orgRole: role, userId: record.referenceId };
};

/** The identity of an MCP request, or undefined for any other request (the resolver chain goes on as before). */
export const mcpIdentity = async (env: AuthEnv, request: Request): Promise<McpIdentity | undefined> => {
    if (!isMcpEnabled(env) || new URL(request.url).pathname !== MCP_PATH) {
        return undefined;
    }

    const key = request.headers.get("x-api-key");

    if (key) {
        return fromPersonalToken(env, key);
    }

    return /^Bearer\s+\S+/i.test(request.headers.get("authorization") ?? "") ? fromAccessToken(env, request) : undefined;
};
