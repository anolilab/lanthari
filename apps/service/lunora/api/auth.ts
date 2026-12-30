/**
 * The key store behind the HTTP API (`/api/v1`): better-auth's apiKey plugin, with two configurations. A key is looked up under
 * its own configuration only, so a personal token (the MCP server's, `lunora/mcp/auth.ts`) is not an API key and an API key is not
 * a personal token, even though both sit in the one `apikey` table.
 *
 * An API key belongs to the organisation (`references: "organization"`: its `referenceId` is the organisation's id), so it outlives
 * the person who made it. Only its hash is stored; the plugin records when it was last used.
 */
import { apiKey } from "@lunora/auth/plugins/api-key";

import { personalTokenConfig } from "../mcp/auth.js";

const DAY_SECONDS = 86_400;

/** The prefix of every API key: it says what the text is, and a secret scanner can look for it. */
export const API_KEY_PREFIX = "lnth_";

/** The plugin's configuration id of the API keys. */
export const API_CONFIG_ID = "api";

export const apiKeyConfig = {
    configId: API_CONFIG_ID,
    defaultPrefix: API_KEY_PREFIX,
    enableMetadata: true,
    // No expiry unless the person asks for one (a CI secret is rotated on purpose); at most a year when it is asked for.
    keyExpiration: { defaultExpiresIn: null, maxExpiresIn: 365 * DAY_SECONDS, minExpiresIn: 1 },
    permissions: { defaultPermissions: { lanthariApi: ["read"] } },
    // The service counts requests itself, per key and per address (`lunora/http.ts`, `lunora/server.ts`).
    rateLimit: { enabled: false },
    references: "organization" as const,
};

export const apiKeyPlugin = () => apiKey([personalTokenConfig, apiKeyConfig]);
