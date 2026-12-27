/**
 * The registrable domain ("site") of a host, for telling first-party from third-party scripts. The repo has no
 * public-suffix list, so this is a heuristic: the last two labels, or the last three when the second-to-last label
 * is a common second-level suffix under a country code (co.uk, com.au, co.jp, ...). It gets the usual cases right;
 * a shared host such as github.io or netlify.app counts as one site, which can merge two unrelated sites.
 */

const TRAILING_DOT = /\.$/;
const IPV4_LIKE = /^[\d.]+$/;

const SECOND_LEVEL = new Set(["ac", "co", "com", "edu", "gob", "gov", "gv", "ltd", "me", "mil", "ne", "net", "nic", "or", "org", "plc", "sch"]);

const registrableDomain = (hostname: string): string => {
    const host = hostname.toLowerCase().replace(TRAILING_DOT, "");

    // IP addresses have no registrable domain; the whole address is the site.
    if (IPV4_LIKE.test(host) || host.includes(":")) {
        return host;
    }

    const labels = host.split(".");

    if (labels.length <= 2) {
        return host;
    }

    const tld = labels.at(-1) ?? "";
    const second = labels.at(-2) ?? "";
    const take = tld.length === 2 && SECOND_LEVEL.has(second) ? 3 : 2;

    return labels.slice(-take).join(".");
};

export default registrableDomain;
