import { SITE_URL } from "~/brand";

/**
 * How the check names itself to the websites it reads: the product name in the user agent, which a robots.txt group can name, and the
 * page the user agent points to. The engine sends them from `src/lib/site-check/fetch.server.ts`, a separate package, so
 * `tests/unit/checker-identity.test.ts` compares the two copies.
 */
export const CHECKER_NAME = "LanthariSiteCheck";
export const CHECKER_PAGE = `${SITE_URL}/scanning-terms`;
export const CHECKER_USER_AGENT = `${CHECKER_NAME}/1.0 (+${CHECKER_PAGE})`;
