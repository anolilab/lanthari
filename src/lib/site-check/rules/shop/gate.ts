import { readableStart, shopSiteOf } from "@/lib/site-check/shop/site";
import type { ShopAnswers, ShopScan } from "@/lib/site-check/shop/types";
import type { PageSnapshot } from "@/lib/site-check/snapshot";
import type { RuleResult } from "@/lib/site-check/types";

/**
 * The checks every shop rule makes before it looks at anything, in a fixed order, so the same site gets the same answer
 * from every rule:
 *
 * 1. the start page could not be read: `not-tested`, because nothing about the site is known;
 * 2. the owner sells to businesses only: `not-applicable`, reason `owner-answer` (the consumer rules are worded for consumers);
 * 3. the owner's answer rules this rule out: `not-applicable`, reason `owner-answer`;
 * 4. the pages do not look like a shop: `not-applicable`, reason `no-shop` (unless the owner says contracts are made online);
 * 5. the rule is about subscriptions and the owner did not confirm one: `not-applicable`, reason `no-subscription`, because
 * whether a paid continuing contract exists is the owner's to say (a mention on the pages only leads to a question);
 * 6. the rule reads a checkout and the check has no capture of one (it does not open an order process yet): `not-tested`,
 * reason `no-checkout-capture`. A capture that holds nothing usable, only bot challenges or error pages, is `no-checkout`.
 */

/** One answer that takes a rule out, as the key of `ShopAnswers` and the answer: `["physicalGoods", "no"]`. */
type Skip = { [Key in keyof ShopAnswers]: readonly [Key, ShopAnswers[Key]] }[keyof ShopAnswers];

interface GateOptions {
    /** The rule reads a checkout. */
    checkout?: boolean;
    /** The rule is worded for consumers. False for a rule whose section also reaches business customers. Default true. */
    consumersOnly?: boolean;
    /** The rule does not apply when the owner gave exactly these answers. */
    skipWhen?: ReadonlyArray<Skip>;
    /** The rule is about a paid continuing obligation. */
    subscription?: boolean;
}

const stop = (state: "not-applicable" | "not-tested", reason: string): RuleResult[] => [{ state, values: { reason } }];

/** The snapshots of a checkout a rule may read: no bot challenge page, only pages that answered. */
const usableCheckout = (input: ShopScan): PageSnapshot[] => (input.checkout ?? []).filter((snapshot) => !snapshot.challengePage && snapshot.status === 200);

const startFailure = (input: ShopScan): string => {
    const missed = input.http.incomplete?.find((entry) => entry.role === "start");

    if (missed) {
        return missed.reason;
    }

    return input.http.pages.some((page) => page.role === "start" && page.truncated === true) ? "truncated" : "start-page";
};

/** The result a rule returns instead of looking at the site, or undefined when the rule may go on. */
const gate = (input: ShopScan, options: GateOptions = {}): RuleResult[] | undefined => {
    const { checkout = false, consumersOnly = true, skipWhen = [], subscription = false } = options;
    const { answers } = input;

    if (readableStart(input.http) === undefined) {
        return stop("not-tested", startFailure(input));
    }

    if (consumersOnly && answers.audience === "businesses") {
        return stop("not-applicable", "owner-answer");
    }

    const isSkipped = skipWhen.some(([key, value]) => answers[key] === value);

    if (isSkipped || (subscription && answers.subscription === "no")) {
        return stop("not-applicable", "owner-answer");
    }

    const { detection } = shopSiteOf(input.http);

    if (!detection.isShop && answers.concludesOnline !== "yes") {
        return stop("not-applicable", "no-shop");
    }

    if (subscription && answers.subscription !== "yes") {
        return stop("not-applicable", "no-subscription");
    }

    if (checkout && input.checkout === undefined) {
        return stop("not-tested", "no-checkout-capture");
    }

    if (checkout && usableCheckout(input).length === 0) {
        return stop("not-tested", "no-checkout");
    }

    return undefined;
};

export type { GateOptions };
export { gate, usableCheckout };
