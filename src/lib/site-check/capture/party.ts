import registrableDomain from "@/lib/public-url/domain";
import type { Party } from "@/lib/site-check/snapshot";

/** First or third party, by registrable domain: `cdn.example.test` is first party to `www.example.test`, `tracker.test` is not. */

/** A cookie's domain may start with a dot; the host it belongs to does not. */
const LEADING_DOT = /^\./;

const hostOf = (value: string): string | undefined => (URL.canParse(value) ? new URL(value).hostname : undefined);

/** The site a capture is about: the registrable domain of the address that was asked for. */
const registrableSiteOf = (origin: string): string => registrableDomain(hostOf(origin) ?? origin);

/** True when the address is on another site than the one the page loader reached. A browser may be sent somewhere else than the loader was, and the report is named after the site the loader reached. */
const isOnOtherSite = (url: string, landedUrl: string): boolean => registrableSiteOf(url) !== registrableSiteOf(landedUrl);

const partyOfHost = (host: string, site: string): Party => (registrableDomain(host.replace(LEADING_DOT, "")) === site ? "first" : "third");

export { hostOf, isOnOtherSite, partyOfHost, registrableSiteOf };
