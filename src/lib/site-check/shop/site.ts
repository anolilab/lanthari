import type { HttpScan, PageResponse } from "@/lib/site-check/http-types";
import type { LegalPage, LegalPageKind } from "@/lib/site-check/legal/pages";
import { findLegalPages } from "@/lib/site-check/legal/pages";
import type { ParsedHtml } from "@/lib/site-check/scan/html";
import { isHtml, jsonLdTypes, parsedBody } from "@/lib/site-check/scan/html";
import type { Coverage } from "@/lib/site-check/scan/scan";
import { coverage, hostWithoutWwwOfUrl, isOnSite, startPage, urlKey } from "@/lib/site-check/scan/scan";
import articleTargetTester from "@/lib/site-check/shop/article";
import {
    ADD_TO_CART,
    CART_PATH,
    CART_TEXT,
    CONSENT_WORDS,
    NEWSLETTER_CONTEXT,
    PRICE,
    SHOP_SYSTEM,
    SUBSCRIPTION,
    WITHDRAWAL_FUNCTION_WORDS,
    WITHDRAWAL_INFO_LABEL,
    WITHDRAWAL_WORD,
} from "@/lib/site-check/shop/patterns";
import { buttonTexts, fold, labelKey } from "@/lib/site-check/shop/text";

/**
 * What the shop rules know about the pages of a site: each page as a view (text, folded text, link and button labels),
 * the legal pages resolved by requested and final address, and what looks like a shop. Built once per scan.
 */

interface PageView {
    /** The labels of the links and buttons of the page. Rules that look for a function read these, never the running text. */
    controls: string[];
    /** The visible text, folded for matching; the same length as `parsed.text`. */
    folded: string;
    /** The visible text outside the `nav` and `footer` elements (a footer made of a `div` is not left out), folded for matching. A rule about what a product page says reads this, not `folded`. */
    main: string;
    page: PageResponse;
    parsed: ParsedHtml;
}

interface ShopDetection {
    /** True when the pages look like an online shop. */
    isShop: boolean;
    /** The signals that were found, by name. Strong ones are cart links, add-to-cart buttons, shop systems and product data. */
    signals: string[];
    /** Where the pages mention a subscription or a membership, and the word. Whether a paid contract exists is the owner's to say. */
    subscription?: { url: string; word: string } | undefined;
}

interface ShopSite {
    coverage: Coverage;
    detection: ShopDetection;
    legal: ReadonlyMap<LegalPageKind, LegalPage>;
    /** The legal pages that were read completely and are not among `views`: the scan loads them apart from the content pages. */
    legalViews: PageView[];
    views: PageView[];
}

/**
 * The view of a page. A link to an article is no control: an article about withdrawal is neither the withdrawal function
 * nor the information about it. Without `isArticle`, every link counts.
 */
const viewOf = (page: PageResponse, isArticle: (href: string, from: string) => boolean = () => false): PageView => {
    const parsed = parsedBody(page);
    const links = parsed.anchors.filter((anchor) => !isArticle(anchor.href, page.finalUrl)).map((anchor) => anchor.text);

    return {
        controls: [...links, ...buttonTexts(page.body)].filter((text) => text !== ""),
        folded: fold(parsed.text),
        main: fold(parsed.mainText),
        page,
        parsed,
    };
};

/** True when a link text is about withdrawal information (belehrung, right of withdrawal, return and withdrawal), not the function. */
const isWithdrawalInfoText = (text: string): boolean => {
    const key = labelKey(text);

    return key === "widerruf" || (WITHDRAWAL_WORD.test(key) && WITHDRAWAL_INFO_LABEL.test(key) && !CONSENT_WORDS.test(key));
};

/** The best link to withdrawal information that the pages show, footer links first. */
const withdrawalInfoLink = (scan: HttpScan, isArticle: (href: string, from: string) => boolean): { text: string; url: string } | undefined => {
    const site = hostWithoutWwwOfUrl(startPage(scan)?.finalUrl ?? scan.origin);
    const links = scan.pages.flatMap((page) =>
        parsedBody(page).anchors.flatMap((anchor) => {
            if (!isWithdrawalInfoText(anchor.text) || !URL.canParse(anchor.href, page.finalUrl) || isArticle(anchor.href, page.finalUrl)) {
                return [];
            }

            const url = new URL(anchor.href, page.finalUrl);

            return url.protocol.startsWith("http") && isOnSite(url.href, site)
                ? [{ isInFooter: anchor.isInFooter, text: anchor.text, url: url.href.split("#", 1)[0] ?? url.href }]
                : [];
        }),
    );

    return links.find((link) => link.isInFooter) ?? links[0];
};

/**
 * The legal pages of the scan. This module only imports `findLegalPages` and corrects two things in what it returns.
 * First, it attaches a page only when the final address matches the link, so a page behind a redirect comes back without
 * one; it is matched here by the address that was requested too. Second, it finds the withdrawal page by the word
 * "widerruf" in a link, so the new withdrawal function ("Vertrag widerrufen") can be taken for the withdrawal
 * information. A link that is not about information is replaced by the best information link, and dropped when it
 * carries the function's own label and there is none.
 */
const resolveLegalPages = (scan: HttpScan): LegalPage[] => {
    const found = findLegalPages(scan);
    const isArticle = articleTargetTester(scan);
    const withdrawal = found.find((legal) => legal.kind === "withdrawal");
    const isArticleLink = withdrawal !== undefined && isArticle(withdrawal.url, scan.origin);
    const info = withdrawal !== undefined && (isArticleLink || !isWithdrawalInfoText(withdrawal.text)) ? withdrawalInfoLink(scan, isArticle) : undefined;
    // A link that is the function itself, an article, or is about withdrawing consent, is not the withdrawal information.
    const isNotInformation =
        withdrawal !== undefined && (isArticleLink || labelKey(withdrawal.text) === WITHDRAWAL_FUNCTION_WORDS || CONSENT_WORDS.test(labelKey(withdrawal.text)));
    const corrected = found.flatMap((legal): LegalPage[] => {
        if (legal.kind !== "withdrawal") {
            return [legal];
        }

        if (info !== undefined) {
            return [{ kind: "withdrawal", page: undefined, text: info.text, url: info.url }];
        }

        return isNotInformation ? [] : [legal];
    });

    return corrected.map((legal) => {
        if (legal.page) {
            return legal;
        }

        const key = urlKey(legal.url);

        return { ...legal, page: scan.pages.find((page) => page.status === 200 && (urlKey(page.url) === key || urlKey(page.finalUrl) === key)) };
    });
};

const hasPrice = (view: PageView): boolean => PRICE.test(view.folded);

const hasAddToCart = (view: PageView): boolean => ADD_TO_CART.test(view.folded);

/** True when the page offers a product: an add-to-cart control, or structured data of a `Product` with an `Offer`. */
const isProductView = (view: PageView): boolean => {
    const types = jsonLdTypes(view.parsed);

    return hasAddToCart(view) || (types.includes("Product") && (types.includes("Offer") || types.includes("AggregateOffer")));
};

/** The first mention of a subscription or membership, not counting a newsletter, in the order of the addresses, so that it does not change with the order the pages were read in. */
const subscriptionMention = (views: PageView[]): ShopDetection["subscription"] => {
    // eslint-disable-next-line unicorn/no-array-sort -- the TypeScript lib target (ES2022) has no toSorted; the spread made a new array
    const ordered = [...views].sort((left, right) => (left.page.finalUrl < right.page.finalUrl ? -1 : Number(left.page.finalUrl > right.page.finalUrl)));

    for (const view of ordered) {
        const text = view.folded.replaceAll(NEWSLETTER_CONTEXT, " ");
        const match = SUBSCRIPTION.exec(text);

        if (match) {
            return { url: view.page.finalUrl, word: match[0] };
        }
    }

    return undefined;
};

const detect = (views: PageView[]): ShopDetection => {
    const signals = new Set<string>();

    for (const view of views) {
        const hasCartLink = view.parsed.anchors.some((anchor) => {
            const path = URL.canParse(anchor.href, view.page.finalUrl) ? new URL(anchor.href, view.page.finalUrl).pathname.toLowerCase() : "";

            return CART_PATH.test(`${path}/`) || CART_TEXT.test(fold(anchor.text).trim());
        });
        const generator = view.parsed.meta.find((meta) => meta.key === "generator")?.content ?? "";

        for (const [name, isFound] of [
            ["cart-link", hasCartLink],
            ["add-to-cart", hasAddToCart(view)],
            // Only the generator tag and the files the page loads: a sentence that names a shop system proves nothing.
            ["shop-system", SHOP_SYSTEM.test(fold([generator, ...view.parsed.resources].join(" ")))],
            ["product-data", isProductView(view) && !hasAddToCart(view)],
            ["price", hasPrice(view)],
        ] as const) {
            if (isFound) {
                signals.add(name);
            }
        }
    }

    const strong = [...signals].filter((signal) => signal !== "price").length;

    return {
        // Prices alone never make a shop: a price list of a service business has them too.
        isShop: strong >= 2 || (strong >= 1 && signals.has("price")),
        signals: [...signals],
        subscription: subscriptionMention(views),
    };
};

/** Fewer characters are a menu and a footer: the page shows its text with a script. */
const MIN_LEGAL_TEXT = 600;

const cache = new WeakMap<HttpScan, ShopSite>();

const shopSiteOf = (scan: HttpScan): ShopSite => {
    const cached = cache.get(scan);

    if (cached) {
        return cached;
    }

    const covered = coverage(scan);
    const isArticle = articleTargetTester(scan);
    const views = covered.complete.map((page) => viewOf(page, isArticle));
    const legal = new Map(resolveLegalPages(scan).map((entry) => [entry.kind, entry]));
    const seen = new Set(covered.complete);
    const legalPages = [...new Set([...legal.values()].flatMap(({ page }) => page ?? []))].filter(
        (page) =>
            !seen.has(page) &&
            page.status === 200 &&
            isHtml(page) &&
            page.truncated !== true &&
            !parsedBody(page).isCut &&
            parsedBody(page).text.length >= MIN_LEGAL_TEXT,
    );
    const site: ShopSite = {
        coverage: covered,
        detection: detect(views),
        legal,
        legalViews: legalPages.map((page) => viewOf(page, isArticle)),
        views,
    };

    cache.set(scan, site);

    return site;
};

/** The start page when it answered with a complete HTML page, else undefined. */
const readableStart = (scan: HttpScan): PageResponse | undefined => {
    const start = startPage(scan);

    return start?.status === 200 && start.truncated !== true && !parsedBody(start).isCut ? start : undefined;
};

export type { PageView, ShopDetection, ShopSite };
export { detect, hasPrice, isProductView, readableStart, resolveLegalPages, shopSiteOf, viewOf };
