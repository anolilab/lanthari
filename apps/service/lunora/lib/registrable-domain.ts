/**
 * The registrable domain of a host and whether an address is on another website than a site's own host, by the engine's definition of "another
 * website" (`src/lib/public-url/domain.ts`, which the engine's `other-site` answer uses): `www.` and the apex, `http` and `https`, and subdomains of
 * one registrable domain are one site. The service does not import engine code, so this is a copy; `tests/unit/registrable-domain.test.ts` runs both on
 * the same cases.
 */

const TRAILING_DOT = /\.$/;
const IPV4_LIKE = /^[\d.]+$/;

const SECOND_LEVEL = new Set(["ac", "co", "com", "edu", "gob", "gov", "gv", "ltd", "me", "mil", "ne", "net", "nic", "or", "org", "plc", "sch"]);

export const registrableDomain = (hostname: string): string => {
    const host = hostname.toLowerCase().replace(TRAILING_DOT, "");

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

/** Whether `address` is on another website than `host`. An address that is no URL is not provably on another one. */
export const isOnOtherSite = (host: string, address: string): boolean => URL.canParse(address) && registrableDomain(new URL(address).hostname) !== registrableDomain(host);
