/**
 * Turns what a person types into the one origin a site is stored under, or says why not.
 *
 * Stored form: `https://host` (lowercase, punycode, no path, query, port or credentials).
 * This is the entry guard for the add-site form. The engine's public-URL guard
 * (DNS and redirect checks) still runs on every request the engine makes.
 */

export type AddressProblem = "empty" | "invalid" | "credentials" | "port" | "ip" | "internal" | "scheme";

export type AddressResult = { ok: true; host: string; origin: string } | { ok: false; problem: AddressProblem };

const INTERNAL_SUFFIXES = [".local", ".localhost", ".internal", ".test", ".invalid", ".example", ".lan", ".home", ".corp", ".intranet"];

const isIpLiteral = (host: string): boolean => host.startsWith("[") || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host);

export const normalizeSiteAddress = (input: string): AddressResult => {
    const text = input.trim();

    if (text === "") {
        return { ok: false, problem: "empty" };
    }

    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
    let url: URL;

    try {
        url = new URL(withScheme);
    } catch {
        return { ok: false, problem: "invalid" };
    }

    if (url.protocol !== "https:" && url.protocol !== "http:") {
        return { ok: false, problem: "scheme" };
    }

    if (url.username !== "" || url.password !== "") {
        return { ok: false, problem: "credentials" };
    }

    if (url.port !== "") {
        return { ok: false, problem: "port" };
    }

    const host = url.hostname.toLowerCase().replace(/\.$/, "");

    if (isIpLiteral(host)) {
        return { ok: false, problem: "ip" };
    }

    if (!host.includes(".") || INTERNAL_SUFFIXES.some((suffix) => host.endsWith(suffix)) || host === "localhost") {
        return { ok: false, problem: "internal" };
    }

    return { host, ok: true, origin: `https://${host}` };
};

/**
 * The key the one-trial-per-host and the referral host rules compare hosts by: lowercase, and without a leading `www.` when a
 * dotted host remains. It is not the registrable domain, because shared hosting suffixes would then join unrelated customers.
 * The site keeps its own stored host; this is only for the rules.
 */
export const ruleHost = (host: string): string => {
    const lower = host.trim().toLowerCase().replace(/\.$/, "");

    return lower.startsWith("www.") && lower.slice(4).includes(".") ? lower.slice(4) : lower;
};

/** A pinned page is a URL on the site's own host; returns its path with query, or undefined. */
export const sameOriginPath = (origin: string, input: string): string | undefined => {
    const text = input.trim();

    if (text === "") {
        return undefined;
    }

    let url: URL;

    try {
        url = new URL(text, `${origin}/`);
    } catch {
        return undefined;
    }

    if (url.origin !== origin) {
        return undefined;
    }

    const path = `${url.pathname}${url.search}`;

    return path.length > 512 ? undefined : path;
};
