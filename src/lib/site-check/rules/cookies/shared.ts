import { truncateQuote } from "@/lib/site-check/message";
import { isConsentToolName } from "@/lib/site-check/data/consent-tool-storage";
import { guarded, notTested, snapshotsOf, uniqueBy } from "@/lib/site-check/rules/consent/shared";
import type { CapturedCookie, ConsentCapture, PageSnapshot, StateFailure } from "@/lib/site-check/snapshot";
import type { Basis, RuleResult } from "@/lib/site-check/types";

/**
 * What the cookie attribute rules have in common: the sources they cite, the step they feed and what they read. They read the consent
 * capture, so they ask the site for nothing of their own: the cookies the browser held before any click and after accepting, and the
 * `Set-Cookie` lines of the start page. Only a cookie's name leaves the capture, never its value.
 */

const COOKIE_STEP_KEY = "technical-cookie-flags";

const READ_ON = "2026-11-27";

/** The IETF cookie specification (Internet-Draft that updates RFC 6265), read on the date above. */
const specification = (reference: string, referenceDe: string): Basis => {
    return {
        kind: "guidance",
        readOn: READ_ON,
        reference: `IETF Internet-Draft draft-ietf-httpbis-rfc6265bis, ${reference}`,
        referenceDe: `IETF, Internet-Draft draft-ietf-httpbis-rfc6265bis, ${referenceDe}`,
        url: "https://httpwg.org/http-extensions/draft-ietf-httpbis-rfc6265bis.html",
    };
};

/** MDN's cookie documentation, read on the date above. */
const mdn = (reference: string, referenceDe: string): Basis => {
    return {
        kind: "guidance",
        readOn: READ_ON,
        reference: `MDN, Using HTTP cookies, ${reference}`,
        referenceDe: `MDN, Anleitung zu HTTP-Cookies, ${referenceDe}`,
        url: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Cookies",
    };
};

/** One cookie as a `Set-Cookie` line of the start page sets it. */
interface HeaderCookie {
    httpOnly: boolean;
    name: string;
    sameSiteNone: boolean;
    secure: boolean;
}

interface CookieFacts {
    /** The site's own cookies the browser held, once per name and domain. */
    own: CapturedCookie[];
    /** The cookies the start page's response set, once per name; a line that deletes a cookie and the consent tool's own cookies are left out. */
    sentByServer: HeaderCookie[];
    /** The names of every cookie the browser held, of any party. */
    stored: ReadonlySet<string>;
}

/** The most `Set-Cookie` lines read of one response, and the most cookies one rule names: a site cannot fill the report with them. */
const MAX_LINES = 100;
const MAX_NAMED = 10;

/** A line that deletes: an empty value, `Max-Age` of zero or less, or an expiry before the response's own `Date` (without one, before 2000, as servers write 1970). */
const isDeletion = (value: string, attributes: ReadonlyMap<string, string>, sentAt: number): boolean => {
    if (value === "" || Number.parseInt(attributes.get("max-age") ?? "1", 10) <= 0) {
        return true;
    }

    return !attributes.has("max-age") && Date.parse(attributes.get("expires") ?? "") <= sentAt;
};

const headerCookieOf = (line: string, sentAt: number): HeaderCookie | undefined => {
    const [pair = "", ...rest] = line.split(";");
    const separator = pair.indexOf("=");
    const name = pair.slice(0, Math.max(0, separator)).trim();
    const attributes = new Map(
        rest.map((part) => {
            const [key = "", ...value] = part.split("=");

            return [key.trim().toLowerCase(), value.join("=").trim()] as const;
        }),
    );

    if (name === "" || isDeletion(pair.slice(separator + 1).trim(), attributes, sentAt)) {
        return undefined;
    }

    return { httpOnly: attributes.has("httponly"), name, sameSiteNone: attributes.get("samesite")?.toLowerCase() === "none", secure: attributes.has("secure") };
};

const headerCookiesOf = ({ headers, setCookie }: PageSnapshot): HeaderCookie[] => {
    const date = Date.parse(headers.date ?? "");
    const sentAt = Number.isNaN(date) ? Date.UTC(2000, 0) : date;

    return setCookie.slice(0, MAX_LINES).flatMap((line) => headerCookieOf(line, sentAt) ?? []);
};

/** What the browser held and the server set in the two states the rules read. A state that was not captured adds nothing. */
const factsOf = (capture: ConsentCapture): CookieFacts => {
    const snapshots = [...snapshotsOf(capture, "none"), ...snapshotsOf(capture, "accept")];
    const cookies = snapshots.flatMap((snapshot) => snapshot.cookies);

    return {
        own: uniqueBy(
            cookies.filter((cookie) => cookie.party === "first"),
            (cookie) => `${cookie.domain}|${cookie.name}`,
        ),
        sentByServer: uniqueBy(
            snapshots.flatMap((snapshot) => headerCookiesOf(snapshot)).filter((cookie) => !isConsentToolName(cookie.name)),
            (cookie) => cookie.name,
        ),
        stored: new Set(cookies.map((cookie) => cookie.name)),
    };
};

/** Reasons that describe the site and not this run: there is nothing to accept, so the state before any click is all there is to read. */
const NOTHING_TO_ACCEPT: ReadonlySet<StateFailure> = new Set<StateFailure>(["banner-not-recognised", "button-missing"]);

/** Why the cookies after accepting are missing, when another check could read them; undefined when they were read or there is nothing to accept. */
const acceptGap = ({ states: { accept } }: ConsentCapture): StateFailure | undefined =>
    accept.status === "not-tested" && !NOTHING_TO_ACCEPT.has(accept.reason) ? accept.reason : undefined;

/**
 * Wraps a rule that reports a problem. Without the state before any click it is not tested. When only the state after accepting is missing, it
 * reports what it found and says that it was not tested in full, so an earlier finding about a cookie set after accepting is not called fixed.
 */
const cookieProblem =
    (evaluate: (facts: CookieFacts) => RuleResult[]): ((capture: ConsentCapture) => RuleResult[]) =>
    (capture) =>
        guarded({ states: ["none"] }, () => {
            const gap = acceptGap(capture);

            return [...evaluate(factsOf(capture)), ...(gap === undefined ? [] : notTested(capture, gap))];
        })(capture);

/** True when the start page, where it ended up, came over https. */
const isHttps = (capture: ConsentCapture): boolean => snapshotsOf(capture, "none").some((snapshot) => snapshot.url.startsWith("https://"));

/** One result per cookie, for a name that stays the same between checks. */
const named = (cookies: ReadonlyArray<{ name: string }>): RuleResult[] =>
    cookies.slice(0, MAX_NAMED).map(({ name }) => {
        return { state: "found", values: { name: truncateQuote(name) } };
    });

export type { CookieFacts, HeaderCookie };
export { acceptGap, COOKIE_STEP_KEY, cookieProblem, factsOf, isHttps, mdn, named, specification };
