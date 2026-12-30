/**
 * Checks on the URL a visitor submits, shared by the form and the server. Pure: the DNS check that every address of
 * the host is public runs on the server only (src/lib/script-check/scan.server.ts) and reuses `isPublicIp`.
 */

const MAX_URL_LENGTH = 2000;

type UrlError = "blocked_host" | "invalid_url" | "port";

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

const TRAILING_V4 = /(\d{1,3}(?:\.\d{1,3}){3})$/;
const HEX_GROUP = /^[\da-f]{1,4}$/;
const BRACKETS = /^\[|\]$/g;
const TRAILING_DOT = /\.$/;

/** Host names that only mean something inside a network. */
const LOCAL_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home.arpa", ".intranet", ".corp"];

const ipv4ToNumber = (ip: string): number | undefined => {
    const match = IPV4.exec(ip);

    if (!match) {
        return undefined;
    }

    const parts = match.slice(1).map(Number);

    if (parts.some((part) => part > 255)) {
        return undefined;
    }

    // eslint-disable-next-line no-bitwise -- packing four octets into one unsigned 32-bit number
    return parts.reduce((total, part) => total * 256 + part, 0) >>> 0;
};

/**
 * Non-public IPv4 ranges (RFC 6890 and friends): [network, prefix length]. These are the ranges to refuse, not
 * addresses to connect to, so the hardcoded-IP rule does not apply.
 */
/* eslint-disable sonarjs/no-hardcoded-ip -- a deny list of special-purpose ranges */
const PRIVATE_V4: [string, number][] = [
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
/* eslint-enable sonarjs/no-hardcoded-ip */

const isPublicIpv4 = (ip: string): boolean => {
    const value = ipv4ToNumber(ip);

    if (value === undefined) {
        return false;
    }

    return !PRIVATE_V4.some(([network, bits]) => {
        const size = 2 ** (32 - bits);

        return Math.floor(value / size) === Math.floor((ipv4ToNumber(network) ?? 0) / size);
    });
};

/** Expands an IPv6 address to eight 16-bit groups, or undefined when it is not one. */
const ipv6Groups = (ip: string): number[] | undefined => {
    let address = ip.toLowerCase().replaceAll(BRACKETS, "");

    // Zone ids (fe80::1%eth0) only exist on link-local addresses.
    if (address.includes("%")) {
        return undefined;
    }

    // A trailing dotted IPv4 part (::ffff:10.0.0.1) becomes two groups.
    const v4Match = TRAILING_V4.exec(address);

    if (v4Match?.[1]) {
        const value = ipv4ToNumber(v4Match[1]);

        if (value === undefined) {
            return undefined;
        }

        address = `${address.slice(0, -v4Match[1].length)}${Math.floor(value / 65_536).toString(16)}:${(value % 65_536).toString(16)}`;
    }

    const halves = address.split("::");

    if (halves.length > 2) {
        return undefined;
    }

    const head = halves[0] ? halves[0].split(":") : [];
    const tail = halves[1] ? halves[1].split(":") : [];
    const missing = 8 - head.length - tail.length;

    const isCompressed = halves.length === 2;

    if (missing < 0 || (!isCompressed && missing !== 0)) {
        return undefined;
    }

    // eslint-disable-next-line e18e/prefer-array-fill -- unicorn/no-array-from-fill forbids the .fill() form this asks for
    const groups = isCompressed ? [...head, ...Array.from({ length: missing }, () => "0"), ...tail] : head;

    if (groups.length !== 8 || groups.some((group) => !HEX_GROUP.test(group))) {
        return undefined;
    }

    return groups.map((group) => Number.parseInt(group, 16));
};

const isPublicIpv6 = (ip: string): boolean => {
    const groups = ipv6Groups(ip);

    if (!groups) {
        return false;
    }

    const [first = 0, second = 0] = groups;
    const embeddedV4 = (): string => {
        const high = groups[6] ?? 0;
        const low = groups[7] ?? 0;

        return [Math.floor(high / 256), high % 256, Math.floor(low / 256), low % 256].join(".");
    };

    // ::ffff:a.b.c.d (IPv4-mapped) and 64:ff9b::a.b.c.d (NAT64) reach an IPv4 address: judge that one.
    if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xff_ff) {
        return isPublicIpv4(embeddedV4());
    }

    if (first === 0x64 && second === 0xff_9b && groups.slice(2, 6).every((group) => group === 0)) {
        return isPublicIpv4(embeddedV4());
    }

    // Only global unicast (2000::/3) is public, minus documentation (2001:db8::/32), the IETF protocol block
    // (2001::/23, which holds Teredo) and 6to4 (2002::/16), which can tunnel to private IPv4.
    // eslint-disable-next-line no-bitwise -- testing the top three bits of the first group
    if (first >>> 13 !== 0b001) {
        return false;
    }

    // eslint-disable-next-line no-bitwise -- 2001::/23 is 2001:0000 to 2001:01ff
    if (first === 0x20_01 && (second === 0x0d_b8 || second >>> 9 === 0)) {
        return false;
    }

    return first !== 0x20_02;
};

/** True only for an address on the public internet: no private, loopback, link-local, multicast or reserved range. */
const isPublicIp = (ip: string): boolean => (IPV4.test(ip) ? isPublicIpv4(ip) : isPublicIpv6(ip));

const isIpLiteral = (hostname: string): boolean => IPV4.test(hostname) || hostname.startsWith("[") || hostname.includes(":");

/** False for IP literals outside the public internet and for names that only resolve inside a network. */
const isAllowedHostname = (name: string): boolean => {
    const hostname = name.toLowerCase().replace(TRAILING_DOT, "");

    if (isIpLiteral(hostname)) {
        return isPublicIp(hostname.replaceAll(BRACKETS, ""));
    }

    return hostname.includes(".") && hostname !== "localhost" && LOCAL_SUFFIXES.every((suffix) => !hostname.endsWith(suffix));
};

const ENTRY = /^(?<host>[^\s#/?@]+):(?<port>\d{1,5})$/u;

/** The host as a URL spells it, in lower case and without a trailing dot. */
const hostKey = (hostname: string): string => hostname.toLowerCase().replace(TRAILING_DOT, "");

/** The port a URL connects to: the one it names, else the default of its scheme (URL drops a default port). */
const effectivePort = (url: URL): string => (url.port === "" ? (url.protocol === "https:" ? "443" : "80") : url.port);

/**
 * The addresses a caller lets through although they are not public: an explicit list of `host:port` pairs, and nothing
 * else. The same host on another port is still refused, and so is a redirect to one. It is built once, by a caller that
 * runs the checks on its own machine (`addressPolicyOf`); every other caller uses `NO_ADDRESS_POLICY`, which lets nothing
 * through, so the checks behave exactly as they do without a policy. The engine's HTTP server and the service never build one.
 */
class AddressPolicy {
    readonly #hosts: ReadonlySet<string>;
    readonly #pairs: ReadonlySet<string>;

    public constructor(pairs: ReadonlySet<string>) {
        this.#pairs = pairs;
        this.#hosts = new Set([...pairs].map((pair) => pair.slice(0, pair.lastIndexOf(":"))));
    }

    /** True when this URL's host and port are one of the listed pairs. */
    public allows(url: URL): boolean {
        return this.#pairs.size > 0 && this.#pairs.has(`${hostKey(url.hostname)}:${effectivePort(url)}`);
    }

    /**
     * True when the host is listed with some port. For the socket's lookup, which sees a name and no port: the caller must use it only for a
     * connection to a URL that `allows` accepted, never for another port or scheme of the same host.
     */
    public allowsHost(hostname: string): boolean {
        return this.#hosts.size > 0 && this.#hosts.has(hostKey(hostname));
    }
}

/** Lets nothing through: what every check uses unless it is given a policy. */
const NO_ADDRESS_POLICY: AddressPolicy = new AddressPolicy(new Set());

/** A policy for exactly these `host:port` pairs (`localhost:3000`, `[::1]:8080`); throws for an entry that is not one. */
const addressPolicyOf = (entries: ReadonlyArray<string>): AddressPolicy => {
    const pairs = entries.map((entry) => {
        const { host, port } = ENTRY.exec(entry.trim())?.groups ?? {};
        const url = host === undefined ? undefined : URL.canParse(`http://${host}`) ? new URL(`http://${host}`) : undefined;

        if (host === undefined || url === undefined || url.port !== "" || url.pathname !== "/" || Number(port) < 1 || Number(port) > 65_535) {
            throw new Error(`Not a host:port pair: ${entry}`);
        }

        return `${hostKey(url.hostname)}:${Number(port)}`;
    });

    return new AddressPolicy(new Set(pairs));
};

/** Checks everything that can be checked without DNS. Returns the parsed URL, or the reason it is refused. */
const checkUrl = (input: string, policy: AddressPolicy = NO_ADDRESS_POLICY): { error: UrlError } | { url: URL } => {
    const trimmed = input.trim();

    if (trimmed.length === 0 || trimmed.length > MAX_URL_LENGTH || !URL.canParse(trimmed)) {
        return { error: "invalid_url" };
    }

    const url = new URL(trimmed);

    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username !== "" || url.password !== "") {
        return { error: "invalid_url" };
    }

    if (policy.allows(url)) {
        return { url };
    }

    // URL drops the default port, so an empty port means 80 for http and 443 for https.
    if (url.port !== "") {
        return { error: "port" };
    }

    // A name without a dot is a typo or a host on the local network; "localhost" gets the clearer blocked message.
    if (!url.hostname.includes(".") && !isIpLiteral(url.hostname) && url.hostname !== "localhost") {
        return { error: "invalid_url" };
    }

    return isAllowedHostname(url.hostname) ? { url } : { error: "blocked_host" };
};

const SCHEME = /^[a-z][\d+.a-z-]*:\/\//i;

/** Adds https:// when the visitor typed a bare domain such as example.com. */
const withScheme = (value: string): string => {
    const trimmed = value.trim();

    return trimmed === "" || SCHEME.test(trimmed) ? trimmed : `https://${trimmed}`;
};

export type { AddressPolicy, UrlError };
export { addressPolicyOf, checkUrl, isAllowedHostname, isPublicIp, MAX_URL_LENGTH, NO_ADDRESS_POLICY, withScheme };
