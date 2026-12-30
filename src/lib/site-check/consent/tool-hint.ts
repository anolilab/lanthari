import type { CapturedRequest } from "@/lib/site-check/snapshot";

/**
 * Whether the page loaded a script or style sheet of a consent tool. It decides only how long the capture waits for a banner
 * that has not shown yet: a banner that a consent tool's script puts on the page can come seconds after the page, and a page
 * with no such script gets no longer wait. It says nothing about the page, so a tool that is missing from the list only
 * costs the longer wait. The words are the names the tools use in their own addresses and plugin folders.
 */

const TOOL_ADDRESS =
    /axeptio|borlabs|c15t|ccm19|cmplz|complianz|cookie-law-info|cookie-notice|cookiebot|cookieconsent|cookiefirst|cookiehub|cookieyes|cookielaw|consentmanager|didomi|iubenda|klaro|onetrust|osano|privacy-center|real-cookie-banner|termly|trustarc|usercentrics/i;

const ASSET_TYPES: ReadonlySet<string> = new Set(["script", "stylesheet"]);

const isConsentToolLoading = (requests: ReadonlyArray<CapturedRequest>): boolean =>
    requests.some((request) => !request.aborted && ASSET_TYPES.has(request.resourceType) && TOOL_ADDRESS.test(request.url));

export { isConsentToolLoading };
