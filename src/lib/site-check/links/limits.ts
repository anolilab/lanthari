/**
 * The limits of the link check, in one place so the check, its plan and the pages that tell site owners about it read the same numbers
 * (`facts.test.ts` holds the pages to them).
 */

/**
 * Addresses on the site, other addresses, and the requests to one other host: its robots.txt is one of them, so at most three of its
 * links are asked.
 */
const LINK_BUDGET = { external: 100, externalPerHost: 4, internal: 200 } as const;

/** One request, in milliseconds. */
const LINK_TIMEOUT_MS = 5000;

/** The most the whole link check takes, in milliseconds, whatever time the run has left. */
const LINK_DEADLINE_MS = 30_000;

/** What the link check reads of a robots.txt, in bytes (RFC 9309 asks for at least 500 KiB). */
const LINK_ROBOTS_BYTES = 512 * 1024;

/** The most targets, in all, that a check tells the service the pages it read link to. */
const LINK_MAX_FOUND = 3000;

export { LINK_BUDGET, LINK_DEADLINE_MS, LINK_MAX_FOUND, LINK_ROBOTS_BYTES, LINK_TIMEOUT_MS };
