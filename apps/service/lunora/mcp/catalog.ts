/**
 * What the MCP server offers, as plain data that imports nothing but other plain data (`lib/agent-limits.ts`): the server (`lunora/mcp/tools.ts`, `auth.ts`, `identity.ts`), the public pages
 * about the server and the tests all read the same names, scopes and addresses. Nothing here may import the auth plugins or the generated API,
 * because the web layer imports this file too.
 */

import { AGENT_LIMITS } from "../lib/agent-limits.js";

export const MCP_PATH = "/mcp";
/** Where a client registers itself and where it exchanges a code or a refresh token: the auth server's paths, without its `/api/auth` prefix. */
export const OAUTH_REGISTER_PATH = "/oauth2/register";
export const OAUTH_TOKEN_PATH = "/oauth2/token";

export const MCP_READ = "lanthari:read";
export const MCP_WRITE = "lanthari:write";
/** `scopes` replaces the provider's default list, so `offline_access` must be named for refresh tokens. */
export const MCP_SCOPES = ["offline_access", MCP_READ, MCP_WRITE] as const;

/**
 * The name and version the server announces to a client (`serverInfo`). The server card carries the same name and version: the card's name
 * must be in reverse-DNS form (`<reversed domain>/<name>`), and the card's draft says what a client sees after connecting must not contradict it.
 */
export const MCP_SERVER = { name: "de.lanthari/lanthari", version: "1.0.0" } as const;

export interface McpAuthEnv {
    BETTER_AUTH_URL?: string;
    MCP_ENABLED?: string;
}

const LOOPBACK = new Set(["127.0.0.1", "[::1]", "localhost"]);

/** The origin of the base URL when the provider accepts it as a resource (absolute; HTTPS unless loopback), else undefined. */
const baseOrigin = (env: McpAuthEnv): string | undefined => {
    try {
        const url = new URL(env.BETTER_AUTH_URL ?? "");

        return url.protocol === "https:" || (url.protocol === "http:" && LOOPBACK.has(url.hostname)) ? url.origin : undefined;
    } catch {
        return undefined;
    }
};

let announced = false;

/**
 * The one definition of the flag: the server is on unless `MCP_ENABLED` is `"0"`, and it needs a base URL the provider accepts as its
 * resource (`BETTER_AUTH_URL`, HTTPS outside loopback). Without one it is off, with one log line per isolate, never a startup failure.
 */
export const isMcpEnabled = (env: McpAuthEnv): boolean => {
    if (env.MCP_ENABLED === "0") {
        return false;
    }

    if (baseOrigin(env) !== undefined) {
        return true;
    }

    if (!announced) {
        announced = true;
        // eslint-disable-next-line no-console -- once per isolate: why the server is off when nobody turned it off
        console.warn("[mcp] off: BETTER_AUTH_URL is missing or not an https origin (or loopback), and the resource is derived from it. Set it, or MCP_ENABLED=0 to silence this.");
    }

    return false;
};

/** The protected resource the tokens are bound to. Only called while the server is on (`isMcpEnabled`), so the base URL is there. */
export const mcpResource = (env: McpAuthEnv): string => {
    const origin = baseOrigin(env);

    if (origin === undefined) {
        throw new Error("the MCP resource is derived from BETTER_AUTH_URL, which is missing or not an https origin");
    }

    return `${origin}${MCP_PATH}`;
};

/** The address of the endpoint when the server is on and has an origin, else `undefined`: what the public documents publish, and nothing when it is off. */
export const mcpEndpoint = (env: McpAuthEnv): string | undefined => {
    if (!isMcpEnabled(env)) {
        return undefined;
    }

    try {
        return mcpResource(env);
    } catch {
        return undefined;
    }
};

/** The origin the tokens are bound to, for the documents that link to pages and files beside the endpoint. `undefined` while the server is off. */
export const mcpOrigin = (env: McpAuthEnv): string | undefined => {
    const endpoint = mcpEndpoint(env);

    return endpoint === undefined ? undefined : new URL(endpoint).origin;
};

export interface McpToolEntry {
    /** The arguments, `?` after an optional one. */
    input: string;
    name: string;
    /** `read` is part of every token; `write` needs `lanthari:write`. */
    scope: "read" | "write";
    /** One line, in each language of the pages. */
    summary: { de: string; en: string };
}

/** The tools in the order the pages list them. `tests/unit/mcp-catalog.test.ts` holds this list equal to what `buildTools` registers. */
export const MCP_TOOLS: ReadonlyArray<McpToolEntry> = [
    {
        input: "",
        name: "whoami",
        scope: "read",
        summary: { de: "Zeigt die Organisation, deine Rolle darin und was dieser Zugang darf.", en: "Shows the organisation, your role in it and what this access may do." },
    },
    {
        input: "",
        name: "list_sites",
        scope: "read",
        summary: { de: "Listet die Websites der Organisation mit Adresse, Nachweis, Pause und Stand der letzten Prüfung.", en: "Lists the organisation's websites with address, whether ownership is proven, whether checks are paused, and the state of the last check." },
    },
    {
        input: "siteId, runId?, includeIgnored?, cursor?",
        name: "get_fix_plan",
        scope: "read",
        summary: {
            de: "Der Arbeitsauftrag für eine Website: jede Beobachtung der letzten Prüfung mit Fundstelle, Änderung, Beispiel, Kontrolle und Status.",
            en: "The work order for a website: each finding of the latest check with where it is, what to change, an example, how to verify it and its status.",
        },
    },
    {
        input: "siteId, anchor",
        name: "get_finding",
        scope: "read",
        summary: { de: "Eine Beobachtung der letzten Prüfung über ihren Anker, mit denselben Feldern wie der Arbeitsauftrag.", en: "One finding of the latest check by its anchor, with the same fields as the work order." },
    },
    {
        input: "runId",
        name: "get_check",
        scope: "read",
        summary: { de: "Stand, Zahlen und Veränderungen einer Prüfung gegenüber der vorherigen.", en: "A check's state, counts and what changed compared with the previous check." },
    },
    {
        input: "siteId, anchor, status, note?",
        name: "set_finding_status",
        scope: "write",
        summary: { de: `Setzt eine Beobachtung auf offen oder behoben, mit einer Notiz bis ${String(AGENT_LIMITS.noteLength)} Zeichen.`, en: `Marks a finding open or fixed, with a note of up to ${String(AGENT_LIMITS.noteLength)} characters.` },
    },
    {
        input: "siteId",
        name: "start_check",
        scope: "write",
        summary: { de: "Startet eine Prüfung einer Website, im Rahmen des Monatskontingents des Tarifs.", en: "Starts a check of a website, within the plan's monthly allowance." },
    },
];
