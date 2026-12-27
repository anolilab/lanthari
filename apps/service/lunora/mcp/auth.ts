/**
 * The OAuth side of the MCP server (plan 012, step 8): the better-auth plugins that let a coding agent's MCP client sign a
 * person in, pick one organisation, ask for consent, and get an access token for that organisation only. Personal tokens
 * (API keys) cover headless use. On unless `MCP_ENABLED=0` (and it needs `BETTER_AUTH_URL`); off, no discovery document and no `/oauth2` route exists.
 */
import { jwt } from "@lunora/auth/plugins";
import { mcp } from "@lunora/auth/plugins/mcp";

import { MCP_SCOPES, mcpResource } from "./catalog.js";
import type { McpAuthEnv } from "./catalog.js";

/** Whether the person belongs to the organisation: the picker's choice is checked, never trusted. */
export type IsMember = (userId: string, organizationId: string) => Promise<boolean>;

const DAY_SECONDS = 86_400;
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["127.0.0.1", "[::1]", "localhost"]);

export const mcpPlugins = (env: McpAuthEnv, isMember: IsMember) => [
    // The session JWT header and `/token` are not used: tokens for MCP come from the OAuth provider only.
    jwt({ disableSettingJwtHeader: true }),
    mcp({
        allowDynamicClientRegistration: true,
        // An MCP client on the person's machine listens on a loopback port (RFC 8252); some do not register as `native`.
        allowInsecureRedirectUri: (url) => LOOPBACK_HOSTS.has(url.hostname),
        allowUnauthenticatedClientRegistration: true,
        // Creating, changing or deleting a client by hand is for platform admins; registration stays open for MCP clients.
        clientPrivileges: ({ user }) => user?.["role"] === "admin",
        consentPage: "/auth/consent",
        // The organisation of the grant becomes a claim of the access token (decision 7: one organisation per grant).
        customAccessTokenClaims: ({ referenceId }) => (referenceId ? { org: referenceId } : {}),
        // Only what an MCP client does: sign a person in and refresh. No machine-to-machine tokens.
        grantTypes: ["authorization_code", "refresh_token"],
        loginPage: "/auth/sign-in",
        postLogin: {
            // Consent is kept per organisation, so a client approved for one organisation asks again for another.
            consentReferenceId: ({ session }) => (typeof session["activeOrganizationId"] === "string" ? session["activeOrganizationId"] : undefined),
            page: "/auth/mcp-organisation",
            // Always the picker first; back from it, the active organisation must be one the person belongs to.
            shouldRedirect: async ({ isContinuation, session, user }) => {
                const organizationId = session["activeOrganizationId"];

                return !(isContinuation && typeof organizationId === "string" && (await isMember(user.id, organizationId)));
            },
        },
        resource: mcpResource(env),
        scopes: [...MCP_SCOPES],
    }),
];

/**
 * The plugin's configuration id of the personal tokens: the one its calls use when none is named.
 *
 * A personal token's key configuration (the plugin's default one): one person's key for one organisation, for the MCP server and
 * CI. The API keys of an organisation are another configuration (`lunora/api/auth.ts`), so the two are never mistaken for each other:
 * a key is looked up under its own configuration only.
 */
export const PERSONAL_CONFIG_ID = "default";

export const personalTokenConfig = {
    configId: PERSONAL_CONFIG_ID,
    enableMetadata: true,
    keyExpiration: { defaultExpiresIn: 90 * DAY_SECONDS, maxExpiresIn: 365 * DAY_SECONDS, minExpiresIn: 1 },
    permissions: { defaultPermissions: { lanthari: ["read"] } },
    // The store's own limit (10 a day by default) would stop any real use, and a key it refuses reads as "no valid key": a 401. The requests
    // are counted per person in `lunora/http.ts` (`AGENT_LIMITS.tokenRequestsPerMinute`), which answers 429 with `retry-after`.
    rateLimit: { enabled: false },
};
