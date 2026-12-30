/** Which assistant an OAuth client belongs to, by where it receives its sign-in answer: a client chooses its own name, but not who owns that address. */

export const ASSISTANT_FAMILIES = ["claude", "chatgpt", "cursor", "grok", "local", "other"] as const;

export type AssistantFamily = (typeof ASSISTANT_FAMILIES)[number];

const HOSTS: Readonly<Record<string, AssistantFamily>> = {
    "chatgpt.com": "chatgpt",
    "claude.ai": "claude",
    "claude.com": "claude",
    "cursor.com": "cursor",
    "grok.com": "grok",
    "openai.com": "chatgpt",
    "x.ai": "grok",
};

const LOOPBACK: ReadonlySet<string> = new Set(["127.0.0.1", "[::1]", "localhost"]);

const familyOfAddress = (address: string): AssistantFamily => {
    if (!URL.canParse(address)) {
        return "other";
    }

    const { hostname, protocol } = new URL(address);

    if (protocol === "cursor:") {
        return "cursor";
    }

    if (LOOPBACK.has(hostname)) {
        return "local";
    }

    // The name itself or a subdomain of it, over https: `claude.ai.example.com` is someone else's.
    const known = Object.entries(HOSTS).find(([host]) => hostname === host || hostname.endsWith(`.${host}`));

    return protocol === "https:" && known !== undefined ? known[1] : "other";
};

/**
 * The family every address of the client agrees on; `other` when they differ or there is none. `local` is a program on the person's own
 * machine (a command line tool or an editor): its address says nothing about which one.
 */
export const assistantFamily = (redirectUris: readonly string[]): AssistantFamily => {
    const families = new Set(redirectUris.map((address) => familyOfAddress(address)));
    const [family] = families;

    return families.size === 1 && family !== undefined ? family : "other";
};
