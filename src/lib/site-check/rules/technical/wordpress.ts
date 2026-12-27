import type { HttpScan, PageResponse } from "@/lib/site-check/http-types";
import { metaContent, parsedBody } from "@/lib/site-check/scan/html";
import { incompleteFor, notTestedResult, startPage } from "@/lib/site-check/scan/scan";
import type { RuleResult } from "@/lib/site-check/types";

/** Whether the scanned site runs WordPress. The WordPress rules run only when it does. */

const WORDPRESS_PATHS = ["/wp-content/", "/wp-includes/"];

/** True when the page's markup or headers point to WordPress. */
const isWordPressPage = (page: PageResponse): boolean => {
    const body = page.body.toLowerCase();

    if (WORDPRESS_PATHS.some((path) => body.includes(path)) || (page.headers.link ?? "").includes("wp-json")) {
        return true;
    }

    return (metaContent(parsedBody(page), "generator") ?? "").toLowerCase().startsWith("wordpress");
};

const isWordPressSite = (scan: HttpScan): boolean => {
    const start = startPage(scan);

    return start !== undefined && isWordPressPage(start);
};

/**
 * What a WordPress rule answers when it cannot run. A start page that did not load leaves WordPress unknown, so the rule
 * is not tested. A start page that loaded and shows no WordPress makes the rule not applicable. Undefined means run.
 */
const wordpressGap = (scan: HttpScan): RuleResult | undefined => {
    const missed = incompleteFor(scan, ["start"]);
    const start = startPage(scan);

    if (!start || missed.length > 0 || start.status !== 200) {
        return notTestedResult([missed[0]?.url ?? start?.finalUrl ?? scan.origin], missed[0]?.reason ?? "start-page");
    }

    if (isWordPressPage(start)) {
        return undefined;
    }

    return start.truncated === true
        ? notTestedResult([start.finalUrl], "truncated")
        : { state: "not-applicable", values: { count: 0, reason: "no-wordpress", url: "" } };
};

export { isWordPressSite, wordpressGap };
