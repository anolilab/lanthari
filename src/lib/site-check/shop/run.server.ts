import type { FetchOptions } from "@/lib/site-check/fetch.server";
import type { HttpScan } from "@/lib/site-check/http-types";
import type { AreaContext } from "@/lib/site-check/legal-area";
import { areaContext } from "@/lib/site-check/legal-area";
import type { LoggedInScan } from "@/lib/site-check/login/types";
import { ruleRunsIn } from "@/lib/site-check/rules/area-decisions";
import { runRules } from "@/lib/site-check/rules/run-rules";
import shopRules from "@/lib/site-check/rules/shop/registry";
import loadShopPages from "@/lib/site-check/shop/fetch-pages";
import { readableStart, shopSiteOf } from "@/lib/site-check/shop/site";
import type { ShopAnswers, ShopScan } from "@/lib/site-check/shop/types";
import type { Finding } from "@/lib/site-check/types";

/**
 * Runs the shop rules on a scan. The extra pages they need are read through the guarded fetcher inside one budget; a
 * request the budget cut off is recorded in the scan, so the rules that needed that page report `not-tested`, never a
 * clean result. This module reaches the network, so only server code imports it. What it returns is the rules' own
 * results: no page content leaves it beyond what a rule put into its values.
 */

/** The time all extra pages together may take, in milliseconds. */
const SHOP_BUDGET_MS = 15_000;

type ShopRunOptions = Pick<FetchOptions, "policy" | "resolve" | "transport"> & {
    /** The site's legal area, country rules and EU statement: a shop rule outside it is reported as not applicable (`runRules`). Without it the site is German. */
    context?: AreaContext | undefined;
    /** A shorter budget for a test. A longer one than `SHOP_BUDGET_MS` is cut to it. */
    budgetMs?: number;
    /** The test of the site's robots.txt, for a check that follows it: a shop page it closes is not read, and is recorded as not read. Without it every page the rules name is read. */
    isPathAllowed?: ((pathWithQuery: string) => boolean) | undefined;
    /** The pages read behind a login, when the site has one stored: the rules that say "an area behind a login is not read" read them too. */
    login?: LoggedInScan | undefined;
};

/** False when every rule would stop before it reads a page: no readable start page, or no sign of a shop. Business-only shops still load: some rules are not worded for consumers. */
const isWorthLoading = (scan: HttpScan, answers: ShopAnswers): boolean =>
    readableStart(scan) !== undefined && (shopSiteOf(scan).detection.isShop || answers.concludesOnline === "yes");

const runShopChecks = async (scan: HttpScan, answers: ShopAnswers, options: ShopRunOptions = {}): Promise<Finding[]> => {
    const { budgetMs = SHOP_BUDGET_MS, context = areaContext(), isPathAllowed, login, ...fetchOptions } = options;
    // No page is read for rules that are not applied in the area: they are not evaluated.
    const loaded =
        isWorthLoading(scan, answers) && shopRules.some((rule) => ruleRunsIn(rule, context))
            ? await loadShopPages(scan, { ...fetchOptions, deadlineMs: Math.min(budgetMs, SHOP_BUDGET_MS) }, isPathAllowed)
            : scan;
    const shopScan: ShopScan = { answers, http: loaded, ...(login !== undefined && { login }) };

    return runRules(shopRules, shopScan, context);
};

export type { ShopRunOptions };
export { runShopChecks, SHOP_BUDGET_MS };
