import type { HttpScan } from "@/lib/site-check/http-types";
import type { LoggedInScan } from "@/lib/site-check/login/types";
import type { PageSnapshot } from "@/lib/site-check/snapshot";

/**
 * What the shop rules read. Plan 006. The pre-flight answers come from the owner, the HTTP scan from the page loader,
 * and `checkout` from the browser capture of a reachable checkout (built elsewhere; the rules only read it).
 */

/** An answer to a yes-or-no question. `unknown` is what an owner who did not answer, or does not know, gets. */
type Answer = "no" | "unknown" | "yes";

/** Who the shop sells to: consumers are natural persons buying for private purposes. */
type Audience = "both" | "businesses" | "consumers" | "unknown";

interface ShopAnswers {
    audience: Audience;
    /** Is a contract concluded online (a checkout or booking form), not only by e-mail or phone? */
    concludesOnline: Answer;
    digitalContent: Answer;
    physicalGoods: Answer;
    /** Are price reductions announced? */
    reductions: Answer;
    services: Answer;
    /** Is there a paid continuing obligation, such as a subscription or a membership? */
    subscription: Answer;
    /** Are goods sold by weight, volume, length or area? */
    unitPrices: Answer;
}

interface ShopScan {
    answers: ShopAnswers;

    /**
     * Browser snapshots of a reachable checkout, in the order of the flow: the first entry is where the checkout starts
     * (cart or first step) and the last entry is the last step before the order is placed. Missing when the browser
     * capture could not reach a checkout.
     */
    checkout?: ReadonlyArray<PageSnapshot> | undefined;
    http: HttpScan;
    /**
     * What the logged-in step made of the site's stored login: the labels of links and buttons of the pages read behind it, or why none were.
     * Missing when the site has no login, which is how the rules know to say "an area behind a login is not read".
     */
    login?: LoggedInScan | undefined;
}

export type { Answer, Audience, ShopAnswers, ShopScan };
