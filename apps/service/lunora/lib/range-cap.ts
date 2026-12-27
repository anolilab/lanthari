/**
 * The cap on organisations created from one address range (plan 009, Part 13). Every organisation starts on the Free plan,
 * so a script that makes organisations to multiply the Free allowance is a script that creates many from one place. A range is
 * an IPv4 /24 or an IPv6 /64; the count is per range and day, on the counters of `lunora/abuse.ts`.
 *
 * The address is `cf-connecting-ip`, which Cloudflare sets and a client cannot forge. Without it (a direct call to the worker),
 * or with a loopback address (the local dev server sets 127.0.0.1), there is no visitor to attribute the request to, so
 * nothing is counted: otherwise every organisation made on a developer's machine would share one range.
 */
import { visitorKey } from "./public-check.js";

/** How many organisations one range may create per day. A shared office network has room for its team; a script does not. */
export const ORGANIZATIONS_PER_RANGE_PER_DAY = 10;

const DAY = 24 * 60 * 60 * 1000;

/** The better-auth path that creates an organisation. */
export const ORGANIZATION_CREATE_PATH = "/organization/create";

/** What the person sees when the range is over its cap. */
export const RANGE_LIMIT_MESSAGE = "Von diesem Netzwerk aus wurden heute schon zu viele Organisationen angelegt. Versuche es morgen noch einmal.";

/** The range an address belongs to, or `undefined` when there is none to count. IPv6 comes as its /64 (`visitorKey`), IPv4 as its /24. */
export const addressRange = (ip: string | undefined): string | undefined => {
    const visitor = visitorKey(ip);

    if (visitor === "unknown" || visitor === "v6:0000:0000:0000:0000" || visitor.startsWith("127.")) {
        return undefined;
    }

    if (visitor.startsWith("v6:")) {
        return visitor;
    }

    const octets = visitor.split(".");

    return octets.length === 4 ? `${octets.slice(0, 3).join(".")}.0/24` : visitor;
};

/**
 * Whether a request may create an organisation. Anything else than an organisation creation, and a request with no address, passes
 * uncounted. `take` is the atomic counter: `false` once the limit for the key and window is used up. The key carries the range as `hash` makes it (a keyed hash,
 * `lib/visitor-hash.ts`), never the range itself; when `hash` rejects (no secret) the call rejects, and nothing is counted under a clear address.
 */
export const mayCreateOrganization = async (
    request: { ip: string | undefined; path: string },
    take: (key: string, limit: number, windowMs: number) => Promise<boolean>,
    hash: (range: string) => Promise<string>,
): Promise<boolean> => {
    const range = request.path === ORGANIZATION_CREATE_PATH ? addressRange(request.ip) : undefined;

    return range === undefined || (await take(`org:range:${await hash(range)}`, ORGANIZATIONS_PER_RANGE_PER_DAY, DAY));
};
