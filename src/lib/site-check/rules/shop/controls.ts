import { OUTCOME_REASON, SKIP_REASON } from "@/lib/site-check/rules/login/logged-in-not-checked";
import { usableCheckout } from "@/lib/site-check/rules/shop/gate";
import {
    CANCELLATION_BUTTON_WORDS,
    CANCELLATION_CONFIRM_WORDS,
    CANCELLATION_WORD,
    CONSENT_WORDS,
    NOT_ORDER,
    ORDER_LIKE,
    VAGUE_ORDER_LABELS,
    WITHDRAWAL_CONFIRM_WORDS,
    WITHDRAWAL_FUNCTION_WORDS,
    WITHDRAWAL_INFO_LABEL,
    WITHDRAWAL_WORD,
} from "@/lib/site-check/shop/patterns";
import { shopSiteOf } from "@/lib/site-check/shop/site";
import { fold, labelKey } from "@/lib/site-check/shop/text";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { PageSnapshot } from "@/lib/site-check/snapshot";
import type { MessageValues } from "@/lib/site-check/types";

/**
 * Rules about a function (the withdrawal function, the cancellation button, the order button) read the labels of links
 * and buttons, never running text: a sentence such as "… diesen Vertrag widerrufen, …" in the withdrawal information
 * is not a control. Only the statute's own words count as an exact match; everything else is a question for the owner.
 */

type Match = "exact" | "info" | "other";

interface Labelled {
    label: string;
    match: Match;
    url: string;
}

/** The labels of the links and buttons of the pages read behind a login, when a login was made and succeeded. Never of a login that failed. */
const loggedInControlsOf = (input: ShopScan): { label: string; url: string }[] =>
    input.login?.outcome === "ok" && input.login.skipped === undefined
        ? input.login.pages.flatMap((entry) => (entry.page.state === "scanned" ? entry.controls.map((label) => ({ label, url: entry.page.url })) : []))
        : [];

/** The labels of the links and buttons of the pages that were read, and of the checkout snapshots, with the page they are on. */
const controlsOf = (input: ShopScan): { label: string; url: string }[] => [
    ...loggedInControlsOf(input),
    ...shopSiteOf(input.http).views.flatMap((view) =>
        view.controls.map((label) => {
            return { label, url: view.page.finalUrl };
        }),
    ),
    ...usableCheckout(input).flatMap((snapshot) =>
        [...snapshot.buttons.map((button) => button.text), ...snapshot.links.map((link) => link.text)].map((label) => {
            return { label, url: snapshot.url };
        }),
    ),
];

const classify = (label: string, exact: string, word: RegExp, confirm: string): Match | undefined => {
    const key = labelKey(label);

    if (key === exact) {
        return "exact";
    }

    // The button of the second step ("Widerruf bestätigen") is about the same subject but is not the function itself, and
    // a label about withdrawing consent ("Cookie-Einwilligung widerrufen") is about no contract.
    if (key === confirm || !word.test(key) || CONSENT_WORDS.test(key)) {
        return undefined;
    }

    return WITHDRAWAL_INFO_LABEL.test(key) ? "info" : "other";
};

const labelled = (input: ShopScan, exact: string, word: RegExp, confirm: string): Labelled[] =>
    controlsOf(input).flatMap(({ label, url }) => {
        const match = classify(label, exact, word, confirm);

        return match === undefined ? [] : [{ label, match, url }];
    });

/** The controls about withdrawal: `exact` is the label `Vertrag widerrufen`, `info` a link to the information, `other` a different label. */
const withdrawalControls = (input: ShopScan): Labelled[] => labelled(input, WITHDRAWAL_FUNCTION_WORDS, WITHDRAWAL_WORD, WITHDRAWAL_CONFIRM_WORDS);

/** The controls about cancelling a contract, in the same three classes, for the label `Verträge hier kündigen`. */
const cancellationControls = (input: ShopScan): Labelled[] => labelled(input, CANCELLATION_BUTTON_WORDS, CANCELLATION_WORD, CANCELLATION_CONFIRM_WORDS);

/** What a rule that says "an area behind a login is not read" knows of a stored login: there is none, it was not read this time, or this many pages were. */
type LoginScope = { state: "none" } | { count: number; state: "read" } | { reason: string; state: "unread" };

const loginScope = (input: ShopScan): LoginScope => {
    const { login } = input;

    if (login === undefined) {
        return { state: "none" };
    }

    if (login.skipped !== undefined) {
        return { reason: SKIP_REASON[login.skipped], state: "unread" };
    }

    if (login.outcome !== "ok") {
        return { reason: OUTCOME_REASON[login.outcome], state: "unread" };
    }

    const count = login.pages.filter((entry) => entry.page.state === "scanned").length;

    return count === 0 ? { reason: "login-unavailable", state: "unread" } : { count, state: "read" };
};

/** The sentence about the area behind a login that the rules' messages end with: what was and was not read. */
const scopeValues = (scope: LoginScope): MessageValues =>
    scope.state === "read"
        ? {
              scopeDe: `Zusätzlich wurden ${String(scope.count)} ${scope.count === 1 ? "Seite" : "Seiten"} hinter dem Login gelesen, mehr nicht.`,
              scopeEn: `In addition, ${String(scope.count)} ${scope.count === 1 ? "page" : "pages"} behind the login ${scope.count === 1 ? "was" : "were"} read, and nothing more.`,
          }
        : { scopeDe: "Ein Bereich hinter einem Login wird nicht gelesen.", scopeEn: "An area behind a login is not read." };

/** The distinct labels, each once, at most `limit` of them. */
const firstLabels = (controls: Labelled[], match: Match, limit = 3): Labelled[] => {
    const seen = new Set<string>();

    return controls
        .filter((control) => control.match === match)
        .filter((control) => {
            const key = labelKey(control.label);

            if (seen.has(key)) {
                return false;
            }

            seen.add(key);

            return true;
        })
        .slice(0, limit);
};

/** A button label that may be the last order step. A button such as "Weiter einkaufen" is not one. */
const isOrderLabel = (label: string): boolean => ORDER_LIKE.test(labelKey(label)) && !NOT_ORDER.test(labelKey(label));

/** True when the snapshot shows a step of a function, found by its address or a heading, not by a link in the footer. */
const isStep = (snapshot: PageSnapshot, word: RegExp): boolean => {
    const path = URL.canParse(snapshot.url) ? new URL(snapshot.url).pathname : snapshot.url;
    const text = fold(`${path} ${snapshot.headings.map((heading) => heading.text).join(" ")}`);

    // A page with an order button is a step of the order, whatever its headings say.
    return word.test(text) && !WITHDRAWAL_INFO_LABEL.test(text) && snapshot.buttons.every((button) => !isOrderLabel(button.text));
};

/** The snapshots that show a step of a function. */
const stepSnapshots = (input: ShopScan, word: RegExp): PageSnapshot[] => usableCheckout(input).filter((snapshot) => isStep(snapshot, word));

/** The snapshots of the order process itself, in the order of the flow: the withdrawal and cancellation steps are another flow. */
const flowSnapshots = (input: ShopScan): PageSnapshot[] =>
    usableCheckout(input).filter((snapshot) => !isStep(snapshot, WITHDRAWAL_WORD) && !isStep(snapshot, CANCELLATION_WORD));

interface OrderButtons {
    labels: string[];
    url: string;
}

/**
 * The buttons of the last snapshot of the flow that may be the last order step. The snapshots are in the order of the
 * flow, so the last one is the last step before the order; a button such as "Weiter einkaufen" is not one.
 */
const orderButtons = (input: ShopScan): OrderButtons | undefined => {
    const last = flowSnapshots(input).at(-1);

    if (last === undefined) {
        return undefined;
    }

    const labels = last.buttons.map((button) => button.text).filter((text) => isOrderLabel(text));

    return labels.length === 0 ? undefined : { labels, url: last.url };
};

const isVagueOrderLabel = (label: string): boolean => VAGUE_ORDER_LABELS.has(labelKey(label));

/** The first snapshots of the order process, where it starts: the cart and the first step. */
const checkoutStart = (input: ShopScan): PageSnapshot[] => flowSnapshots(input).slice(0, 2);

export type { Labelled, OrderButtons };
export {
    cancellationControls,
    checkoutStart,
    controlsOf,
    firstLabels,
    isVagueOrderLabel,
    loginScope,
    orderButtons,
    scopeValues,
    stepSnapshots,
    withdrawalControls,
};
