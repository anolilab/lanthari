/**
 * The visitor in a counter key (`lunora/abuse.ts`): not the address, a keyed hash of it. The free check's counters (`pub:h:`, `pub:d:`, `pub:r:`) and the
 * organisation cap's (`org:range:`) are keyed by the visitor's address (an IPv4 address, the /64 of an IPv6 one, the /24 for the cap), and a counter row
 * lives in the database and in its backups for up to 30 days. With the hash the address is not stored: HMAC-SHA-256 over the grouped address with a label
 * (`visitor:v1`) that no other signature of the Worker uses, cut to 128 bits and written in base64url (22 characters). The counting is the same as with the
 * address, because the same visitor gets the same value and another gets another; only someone who has the secret can turn a value back into a candidate
 * address (by trying them), so the value is still personal data while the secret exists.
 *
 * The secret is the Worker's `BETTER_AUTH_SECRET`, which already signs the links of the free check's results (`lib/check-snapshots.ts`) and nothing else here needs a
 * new one. Without it the hash is not made and the call throws: there is no fall back to the clear address.
 */
import { sign } from "./signing.js";

/** The label under which the visitor is signed; a signature made under it is never taken for one made for a link or a mail. */
export const VISITOR_PURPOSE = "visitor:v1";

const toBase64Url = (hex: string): string => {
    const bytes = new Uint8Array(hex.match(/../g)!.map((pair) => Number.parseInt(pair, 16)));

    return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
};

/** The value a counter key carries for this visitor (`visitorKey`, or the range of the cap): 22 characters of base64url. Throws when there is no secret. */
export const hashVisitor = async (secret: string, visitor: string): Promise<string> => {
    if (secret === "") {
        throw new Error("no secret to key a visitor with");
    }

    return toBase64Url((await sign(secret, VISITOR_PURPOSE, visitor)).slice(0, 32));
};
