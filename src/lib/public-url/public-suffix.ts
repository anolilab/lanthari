import { parse } from "tldts";

/**
 * The registrable ("organisational") domain of a host by the Public Suffix List: the public suffix plus one label, so
 * `shop.example.co.uk` is `example.co.uk` and `blog.uni-x.de` is `uni-x.de`. The list comes with the `tldts` package and
 * is as old as its release: `tldts` is pinned to an exact version (`pnpm-workspace.yaml`), so it must be bumped by hand every
 * few months, or a suffix registered after the pinned release is read as an ordinary domain.
 *
 * `privateSuffixes` decides what a shared hosting suffix is. On (the default), `github.io` and `netlify.app` are suffixes
 * like `co.uk`, so `site.netlify.app` is its own domain: one site, owned by whoever holds the subdomain. Off, only the
 * suffixes that registries sell count (the ICANN section), so `site.netlify.app` is part of `netlify.app`: the domain a
 * registry knows about.
 *
 * A host without a registrable domain (an IP address, `localhost`, a single label, a bare suffix such as `co.uk`, an
 * empty string) is returned as it is, lower case, without a trailing dot or the brackets of an IPv6 literal, so the
 * function always answers and two spellings of one host compare equal. A host name in Unicode is read as its punycode form.
 *
 * Unlike `domain.ts`, which the page scan's `other-site` answer is built on and which guesses from a short fixed list of
 * second-level labels (`co`, `com`, `org`, ...) under country codes, this one follows the list. It is a separate module so
 * that an answer already given does not change.
 */

interface RegistrableDomainOptions {
    /** Whether the private section of the list (`github.io`, `netlify.app`, ...) counts as suffixes. Default: true. */
    privateSuffixes?: boolean | undefined;
}

const TRAILING_DOT = /\.$/;
const IPV6_BRACKETS = /^\[(.*)\]$/;

/** The host in the form the list is read in: lower case, no brackets, no trailing dot, punycode for a name in Unicode. */
const normaliseHost = (hostname: string): string => {
    const host = hostname.trim().toLowerCase().replace(IPV6_BRACKETS, "$1").replace(TRAILING_DOT, "");

    // eslint-disable-next-line no-control-regex -- only a name with a character outside ASCII needs the URL parser's conversion
    if (/[^\u0000-\u007F]/.test(host) && URL.canParse(`http://${host}`)) {
        return new URL(`http://${host}`).hostname;
    }

    return host;
};

const registrableDomain = (hostname: string, options: RegistrableDomainOptions = {}): string => {
    const host = normaliseHost(hostname);

    // `validateHostname: false`: by default `tldts` answers null for a label that ends in a hyphen (`x-.shop.example.co.uk`), and the whole host would then be taken for the domain.
    // The URL parser has judged the host already; the list only has to find the suffix.
    return parse(host, { allowPrivateDomains: options.privateSuffixes ?? true, validateHostname: false }).domain ?? host;
};

export type { RegistrableDomainOptions };
export { registrableDomain };
