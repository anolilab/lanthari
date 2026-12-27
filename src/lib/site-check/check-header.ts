import { AsyncLocalStorage } from "node:async_hooks";
import { inspect } from "node:util";

import { hostWithoutWww } from "@/lib/site-check/scan/scan";

/**
 * The secret header a verified site's owner can let through their bot protection (`X-Lanthari-Check`, one value for each site). A check of a verified domain sends it to
 * that site and to nobody else: page loads add it in `fetch.server.ts` for each request, the browser steps add it in the protocol session of the guard (`capture/guard.ts`) for
 * each request and each hop of a redirect. The same goes for the accessibility batches and for the login test of a verified site (`POST /login-test`), whose browser page opens through that
 * guard like the others. The service's proof of the domain does not send it, on purpose: it runs before a value can exist, and what it fetches is what proves the owner controls the site. Both decide from the address of that one request, against the grant below, so a redirect to another host never carries it and a return
 * to the site does.
 *
 * What the grant allows is exact: `https` only, the verified host and its `www.` twin (`hostWithoutWww` of both equal), and the port of the verified address (443 when it names none). Not the
 * check's own "same registrable domain" test: that is a two-label guess without a public-suffix list, and `alice.netlify.app` must not receive what `bob.netlify.app` was given.
 *
 * Like the stored login's password, the value is never logged, stored or put into an error, a report or a timeline: it lives in `CheckHeaderSecret`, which prints and serialises as
 * a mask, and the engine masks it once more in what it answers (`engine-server.ts`).
 */

const CHECK_HEADER_NAME = "X-Lanthari-Check";
const CHECK_HEADER_VALUE = /^[A-Za-z0-9_-]{32,64}$/;
const MASK = "[redacted]";

/** The value of the header. It reads out only through `reveal`; printing it, serialising it or spreading it shows a mask. */
class CheckHeaderSecret {
    public readonly name = CHECK_HEADER_NAME;
    readonly #value: string;

    public constructor(value: string) {
        this.#value = value;
    }

    public reveal(): string {
        return this.#value;
    }

    public toJSON(): string {
        return MASK;
    }

    public toString(): string {
        return MASK;
    }

    public [inspect.custom](): string {
        return MASK;
    }
}

/**
 * The `checkHeader` of a request, as `{ name: "X-Lanthari-Check", value }`: `undefined` when none is sent, `"invalid"` for anything else. A refused value is never repeated
 * by the caller.
 */
// eslint-disable-next-line sonarjs/function-return-type -- three answers on purpose: none sent, not its shape, or the header
const checkHeaderOf = (value: unknown): CheckHeaderSecret | undefined | "invalid" => {
    if (value === undefined) {
        return undefined;
    }

    if (typeof value !== "object" || value === null) {
        return "invalid";
    }

    const { name, value: secret } = value as { name?: unknown; value?: unknown };

    return name === CHECK_HEADER_NAME && typeof secret === "string" && CHECK_HEADER_VALUE.test(secret) ? new CheckHeaderSecret(secret) : "invalid";
};

/** The header as a request carries it. */
interface HeaderEntry {
    name: string;
    value: string;
}

/** Where the header may go: the value and the exact origins that receive it. */
class CheckHeaderGrant {
    readonly #origins: ReadonlySet<string>;
    readonly #secret: CheckHeaderSecret;

    public constructor(secret: CheckHeaderSecret, origins: ReadonlySet<string>) {
        this.#origins = origins;
        this.#secret = secret;
    }

    /** The header for a request to this address, or undefined: the address is not on an origin the grant lists. */
    public headerFor(url: string | URL): HeaderEntry | undefined {
        try {
            const { origin, protocol } = typeof url === "string" ? new URL(url) : url;

            // `blob:https://host/id` has the origin of the host and is no request to it: the address's own scheme must be the origin's.
            return origin.startsWith(`${protocol}//`) && this.#origins.has(origin) ? { name: this.#secret.name, value: this.#secret.reveal() } : undefined;
        } catch {
            return undefined;
        }
    }

    public toJSON(): string {
        return MASK;
    }

    public toString(): string {
        return MASK;
    }

    public [inspect.custom](): string {
        return MASK;
    }
}

/** The origins of a verified address that receive the header: `https` and the host with and without `www.`, on the port of the address (443 when it names none). Empty for text that is no address. */
const originsOf = (origin: string): ReadonlySet<string> => {
    if (!URL.canParse(origin)) {
        return new Set();
    }

    const { hostname, port } = new URL(origin);
    const site = hostWithoutWww(hostname);
    const origins = new Set<string>();

    for (const host of [site, `www.${site}`]) {
        const candidate = `https://${host}${port === "" ? "" : `:${port}`}`;

        // A host that has no `www.` form (an address literal) has only itself.
        if (URL.canParse(candidate)) {
            origins.add(new URL(candidate).origin);
        }
    }

    return origins;
};

/** The grant for the header of a verified check, which goes to `origin`'s site only. */
const grantFor = (secret: CheckHeaderSecret, origin: string): CheckHeaderGrant => new CheckHeaderGrant(secret, originsOf(origin));

/**
 * What a check may give its site, by the context of the async call as the host ledger and the timeline are: the page loads and the browser steps of the check read it
 * where they send, and need no parameter for it. Outside a check there is none, and nothing is sent.
 */
const store = new AsyncLocalStorage<CheckHeaderGrant | undefined>();

/** Runs a check with the header it may send, or with none (`undefined`): an enclosing check's grant never reaches into it. */
const withCheckHeader = async <T>(grant: CheckHeaderGrant | undefined, run: () => Promise<T>): Promise<T> => store.run(grant, run);

/** The grant of the check this runs in, or undefined outside one or in one that sends none. */
const checkHeaderGrant = (): CheckHeaderGrant | undefined => store.getStore();

const HEADER_KEY = CHECK_HEADER_NAME.toLowerCase();

/**
 * The header list a paused browser request goes on with, or undefined when it goes on as it is. Any copy of the header the request already carries is taken out first (a page script
 * can set one), and the grant's header is put in only when this request's own address is one it lists.
 */
const headersForRequest = (grant: CheckHeaderGrant, url: string, headers: Readonly<Record<string, string>>): HeaderEntry[] | undefined => {
    const mine = grant.headerFor(url);
    const kept = Object.entries(headers)
        .filter(([name]) => name.toLowerCase() !== HEADER_KEY)
        .map(([name, value]) => ({ name, value }));

    if (mine === undefined && kept.length === Object.keys(headers).length) {
        return undefined;
    }

    return mine === undefined ? kept : [...kept, mine];
};

export type { HeaderEntry };
export { CHECK_HEADER_NAME, checkHeaderGrant, checkHeaderOf, CheckHeaderGrant, CheckHeaderSecret, grantFor, headersForRequest, originsOf, withCheckHeader };
