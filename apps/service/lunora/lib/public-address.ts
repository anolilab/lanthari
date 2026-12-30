/**
 * Whether an IP address is on the public internet, for the Worker-side check of an alert destination (`lib/channel-send.ts`).
 * The engine has its own copy for the sockets it opens (`src/lib/public-url/url.ts`); a Worker cannot import from there.
 *
 * Refused: this network, private, shared (CGNAT), loopback, link-local (the metadata address among them), the documentation and
 * benchmark ranges, multicast and reserved IPv4; and for IPv6 everything but global unicast, minus documentation, the protocol
 * block, 6to4, and the IPv4-mapped and NAT64 forms, which are judged by the IPv4 address inside.
 */

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const HEX_GROUP = /^[\da-f]{1,4}$/;

/** [network, prefix length] of every IPv4 range that is not public. */
const NOT_PUBLIC_V4: readonly [string, number][] = [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.0.2.0", 24],
    ["192.88.99.0", 24],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["198.51.100.0", 24],
    ["203.0.113.0", 24],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4],
];

const v4Number = (address: string): number | undefined => {
    const match = IPV4.exec(address);

    if (match === null) {
        return undefined;
    }

    const parts = match.slice(1).map(Number);

    return parts.some((part) => part > 255) ? undefined : parts.reduce((total, part) => total * 256 + part, 0);
};

const isPublicV4 = (address: string): boolean => {
    const value = v4Number(address);

    if (value === undefined) {
        return false;
    }

    return !NOT_PUBLIC_V4.some(([network, bits]) => {
        const size = 2 ** (32 - bits);

        return Math.floor(value / size) === Math.floor((v4Number(network) ?? 0) / size);
    });
};

/** Eight 16-bit groups of an IPv6 address, or undefined when it is not one. */
const v6Groups = (input: string): number[] | undefined => {
    let address = input.toLowerCase().replaceAll(/^\[|\]$/g, "");

    if (address.includes("%")) {
        return undefined;
    }

    const trailing = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(address)?.[1];

    if (trailing !== undefined) {
        const value = v4Number(trailing);

        if (value === undefined) {
            return undefined;
        }

        address = `${address.slice(0, -trailing.length)}${Math.floor(value / 65_536).toString(16)}:${(value % 65_536).toString(16)}`;
    }

    const halves = address.split("::");

    if (halves.length > 2) {
        return undefined;
    }

    const head = halves[0] ? halves[0].split(":") : [];
    const tail = halves[1] ? halves[1].split(":") : [];
    const missing = 8 - head.length - tail.length;
    const compressed = halves.length === 2;

    if (missing < 0 || (!compressed && missing !== 0)) {
        return undefined;
    }

    const groups = compressed ? [...head, ...Array.from({ length: missing }, () => "0"), ...tail] : head;

    return groups.length === 8 && groups.every((group) => HEX_GROUP.test(group)) ? groups.map((group) => Number.parseInt(group, 16)) : undefined;
};

const isPublicV6 = (address: string): boolean => {
    const groups = v6Groups(address);

    if (groups === undefined) {
        return false;
    }

    const [first = 0, second = 0] = groups;
    const embedded = (): string => {
        const high = groups[6] ?? 0;
        const low = groups[7] ?? 0;

        return [Math.floor(high / 256), high % 256, Math.floor(low / 256), low % 256].join(".");
    };

    // ::ffff:a.b.c.d (IPv4-mapped) and 64:ff9b::a.b.c.d (NAT64) reach an IPv4 address: judge that one.
    if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xff_ff) {
        return isPublicV4(embedded());
    }

    if (first === 0x64 && second === 0xff_9b && groups.slice(2, 6).every((group) => group === 0)) {
        return isPublicV4(embedded());
    }

    // Only global unicast (2000::/3), minus documentation (2001:db8::/32), the protocol block (2001::/23) and 6to4 (2002::/16).
    if (Math.floor(first / 0x20_00) !== 1) {
        return false;
    }

    if (first === 0x20_01 && (second === 0x0d_b8 || Math.floor(second / 0x2_00) === 0)) {
        return false;
    }

    return first !== 0x20_02;
};

/** True only for an address on the public internet. Anything that is not an address at all is not public. */
export const isPublicAddress = (address: string): boolean => (IPV4.test(address) ? isPublicV4(address) : isPublicV6(address));

/** Whether a host name is written as an IP address: dotted, bracketed or with a colon. WHATWG `URL` has already turned the decimal and hex forms into dotted ones. */
export const isIpLiteral = (host: string): boolean => IPV4.test(host) || host.startsWith("[") || host.includes(":");
