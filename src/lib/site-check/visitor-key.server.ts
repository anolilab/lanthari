import { createHmac } from "node:crypto";
import { isIP } from "node:net";

import { getRequestHeader, getRequestIP } from "@tanstack/react-start/server";

import { deriveKey } from "@/lib/site-check/ticket";

/**
 * Server-only: the name under which a visitor's count is kept. The address is never stored: the name is a keyed hash of
 * it (HMAC-SHA-256 with a key derived from the ticket secret for this one purpose, cut to 64 bits), so a reader of the store
 * sees a value that cannot be turned back into an address without the secret, and a count made with one secret means nothing
 * under another. It is still a stable pseudonym for as long as the secret and the count live, and is to be treated as personal
 * data for that time.
 */

const HEX_CHARS = 16;

/** The header of the platform in front of the site that carries the client address, when `SITE_CHECK_CLIENT_IP_HEADER` does not name another. */
const DEFAULT_CLIENT_IP_HEADER = "x-nf-client-connection-ip";

/** What stands in for the address in development, where the dev server may give none. It is never used in production. */
const DEVELOPMENT_ADDRESS = "development";

const IPV6_GROUPS = 8;
/** The groups of an IPv6 address that name the network: one person can rotate through every address inside it. */
const IPV6_NETWORK_GROUPS = 4;
const BYTE = 256;
const MAPPED_IPV4_MARKER = 0xff_ff;

/** Where the client address comes from: the header the platform sets, and the address of the socket. The request itself, unless a test hands another. */
interface ClientSource {
    header: (name: string) => string | undefined;
    socket: () => string | undefined;
}

const requestClient: ClientSource = {
    header: (name) => getRequestHeader(name),
    // `x-forwarded-for` is not read: the client can send it.
    socket: () => getRequestIP(),
};

/** The 16 hex characters that stand for this address under this secret. */
const visitorKey = (secret: string, address: string): string =>
    createHmac("sha256", deriveKey(secret, "site-check-visitor")).update(address).digest("hex").slice(0, HEX_CHARS);

const parseGroups = (part: string | undefined): number[] =>
    part === undefined || part === "" ? [] : part.split(":").map((group) => Number.parseInt(group, 16));

/** The eight 16-bit groups of a valid IPv6 address, written out in full (an embedded IPv4 tail counts as two groups). */
const ipv6Groups = (address: string): number[] => {
    const [withoutZone = address] = address.split("%", 1);
    const lastColon = withoutZone.lastIndexOf(":");
    const tail = withoutZone.slice(lastColon + 1);
    let text = withoutZone;

    if (tail.includes(".")) {
        const [a = 0, b = 0, c = 0, d = 0] = tail.split(".").map(Number);

        text = `${withoutZone.slice(0, lastColon + 1)}${(a * BYTE + b).toString(16)}:${(c * BYTE + d).toString(16)}`;
    }

    const [head, rest] = text.split("::", 2);
    const first = parseGroups(head);
    const last = parseGroups(rest);

    const zeros = Array.from("0".repeat(IPV6_GROUPS - first.length - last.length), Number);

    return [...first, ...zeros, ...last];
};

/**
 * What names the visitor behind a valid address: the full address for IPv4, the /64 network for IPv6 (an IPv6 visitor is
 * given a whole /64, so keying on the full address would let one person take a new name per address). An IPv4 address written
 * as IPv6 (`::ffff:203.0.113.7`) is read as that IPv4 address, since its /64 would be the same all-zero network for everyone.
 */
const visitorNetwork = (address: string): string => {
    if (isIP(address) === 4) {
        return address;
    }

    const groups = ipv6Groups(address);

    if (groups[5] === MAPPED_IPV4_MARKER && groups.slice(0, 5).every((group) => group === 0)) {
        const high = groups[6] ?? 0;
        const low = groups[7] ?? 0;

        return [Math.floor(high / BYTE), high % BYTE, Math.floor(low / BYTE), low % BYTE].join(".");
    }

    return `${groups
        .slice(0, IPV6_NETWORK_GROUPS)
        .map((group) => group.toString(16))
        .join(":")}/64`;
};

/**
 * The client address of the current request, from one source only: the header the platform sets, named by
 * `SITE_CHECK_CLIENT_IP_HEADER` (the default is Netlify's; on Cloudflare it is `cf-connecting-ip`), else the socket address.
 * Never from two headers at once, since on any one platform the other header is whatever the client sent, and never from
 * `X-Forwarded-For`. A value that is not an IP address counts as none.
 */
const clientAddress = (client: ClientSource): string | undefined => {
    const configured = process.env.SITE_CHECK_CLIENT_IP_HEADER?.trim().toLowerCase();
    const name = configured === undefined || configured === "" ? DEFAULT_CLIENT_IP_HEADER : configured;
    const candidates = [client.header(name), client.socket()];

    return candidates.map((candidate) => candidate?.trim()).find((candidate) => candidate !== undefined && isIP(candidate) !== 0);
};

/**
 * The name of the visitor of the current request, or `undefined` when no address can be read: nobody shares a bucket under a
 * made-up address, so the caller refuses (`unavailable`). Only in development, where the dev server may give no address, a
 * fixed local name is used.
 */
const currentVisitorKey = (secret: string, client: ClientSource = requestClient): string | undefined => {
    const address = clientAddress(client);

    if (address === undefined) {
        return process.env.NODE_ENV === "development" ? visitorKey(secret, DEVELOPMENT_ADDRESS) : undefined;
    }

    return visitorKey(secret, visitorNetwork(address));
};

export type { ClientSource };
export { currentVisitorKey, requestClient };
export default visitorKey;
