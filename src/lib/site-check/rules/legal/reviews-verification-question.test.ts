import { describe, expect, it } from "vitest";

import { formatMessage } from "@/lib/site-check/message";
import { anchorOf } from "@/lib/site-check/report/anchor";
import { areaContext } from "@/lib/site-check/legal-area";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { FILLER, FOOTER, site } from "@/lib/site-check/rules/legal/fixtures";
import reviewsVerificationQuestionRule from "@/lib/site-check/rules/legal/reviews-verification-question";
import { pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import { runRules } from "@/lib/site-check/rules/run-rules";

/** Pages are invented. The widget addresses are the ones the services' own documentation or repositories name. */

const start = (extra: string): string =>
    `<html><body><header><nav><a href="/ueber">Über uns</a></nav></header><main><h1>Willkommen</h1><p>${FILLER}</p>${extra}</main>${FOOTER}</body></html>`;

const ld = (json: string): string => start(`<script type="application/ld+json">${json}</script>`);

const run = (input: ReturnType<typeof site>, context?: ReturnType<typeof areaContext>) => runRules([reviewsVerificationQuestionRule], input, context);

const PRODUCT_WITH_RATING =
    '{"@context":"https://schema.org","@type":"Product","name":"Kaffee","aggregateRating":{"@type":"AggregateRating","ratingValue":"4.7","reviewCount":"31"}}';

describe("legal-reviews-verification-question", () => {
    it("asks when a page has structured data with an aggregate rating, and names the type and the page", () => {
        expect(run(site({ start: ld(PRODUCT_WITH_RATING) }))).toMatchObject([
            {
                kind: "owner-question",
                needsLegalReview: true,
                severity: "low",
                state: "owner-question",
                values: { source: "AggregateRating", url: "https://example.test/" },
            },
        ]);
    });

    it("asks when a page lists reviews of a product, two or more", () => {
        const review = (author: string): string => `{"@type":"Review","author":"${author}","reviewRating":{"@type":"Rating","ratingValue":"5"}}`;
        const reviews = `{"@context":"https://schema.org","@type":"Product","name":"Kaffee","review":[${review("A")},${review("B")}]}`;

        expect(run(site({ start: ld(reviews) }))).toMatchObject([{ values: { source: "Review" } }]);
    });

    it("does not ask for a single review: an editorial text about a product reads the same as a customer's", () => {
        const editorial =
            '{"@context":"https://schema.org","@type":"Review","reviewBody":"Ein Test der Redaktion.","author":{"@type":"Person","name":"A"},"itemReviewed":{"@type":"Product","name":"Kaffee"},"reviewRating":{"@type":"Rating","ratingValue":"4"}}';
        const nested = '{"@context":"https://schema.org","@type":"Product","name":"Kaffee","review":{"@type":"Review","author":"A","reviewBody":"Gut."}}';

        expect(run(site({ start: ld(editorial) }))).toStrictEqual([]);
        expect(run(site({ start: ld(nested) }))).toStrictEqual([]);
    });

    it("does not ask for the rating of a creative work, a recipe or an article: readers rate those, not customers", () => {
        const recipe =
            '{"@context":"https://schema.org","@type":"Recipe","name":"Brot","aggregateRating":{"@type":"AggregateRating","ratingValue":"4.8","ratingCount":"120"}}';
        const article =
            '{"@context":"https://schema.org","@type":"Article","headline":"Test","review":[{"@type":"Review","author":"A"},{"@type":"Review","author":"B"}],"aggregateRating":{"@type":"AggregateRating","ratingValue":"4"}}';

        expect(run(site({ start: ld(recipe) }))).toStrictEqual([]);
        expect(run(site({ start: ld(article) }))).toStrictEqual([]);
    });

    it("asks for the rating of a service, a business and an organisation", () => {
        for (const type of ["Service", "LocalBusiness", "Organization", "Offer"]) {
            const rated = `{"@context":"https://schema.org","@type":"${type}","name":"Beispiel","aggregateRating":{"@type":"AggregateRating","ratingValue":"4.5","reviewCount":"12"}}`;

            expect(run(site({ start: ld(rated) })), type).toMatchObject([{ values: { source: "AggregateRating" } }]);
        }
    });

    it("reads Microdata too", () => {
        const microdata = start(
            '<div itemscope itemtype="https://schema.org/Product"><span itemprop="name">Kaffee</span><div itemprop="aggregateRating" itemscope itemtype="https://schema.org/AggregateRating"><span itemprop="ratingValue">4.5</span></div></div>',
        );

        expect(run(site({ start: microdata }))).toMatchObject([{ values: { source: "AggregateRating" } }]);
    });

    it("finds a rating on another page that was read, and names that page", () => {
        const input = site({ extraPages: [pageAt("/produkt/kaffee", ld(PRODUCT_WITH_RATING), { role: "sample" })] });

        expect(run(input)).toMatchObject([{ values: { url: "https://example.test/produkt/kaffee" } }]);
    });

    it("asks once for a site, with every kind of evidence it found", () => {
        const widget = start('<script src="https://widget.trustpilot.com/bootstrap/v5/tp.widget.bootstrap.min.js" async></script>');
        const input = site({ extraPages: [pageAt("/a", ld(PRODUCT_WITH_RATING), { role: "sample" }), pageAt("/b", widget, { role: "sample" })] });
        const findings = run(input);

        expect(findings).toHaveLength(1);
        expect(findings[0]?.values.source).toBe("AggregateRating, Trustpilot");
    });

    it.each([
        ["Trustpilot", '<script src="https://widget.trustpilot.com/bootstrap/v5/tp.widget.bootstrap.min.js" async></script>'],
        [
            "Trusted Shops",
            '<script async defer src="https://integrations.etrusted.com/applications/widget.js/v2"></script><etrusted-widget data-etrusted-widget-id="wdg-1"></etrusted-widget>',
        ],
        ["Trusted Shops", '<script charset="UTF-8" src="//widgets.trustedshops.com/js/X0123456789.js"></script>'],
        ["Yotpo", '<script src="https://cdn-widgetsrepository.yotpo.com/v1/loader/abc123" async></script>'],
        ["Judge.me", '<script src="https://cdn.judge.me/widget_preloader.js" async></script>'],
    ])("finds the widget of %s by the address it loads", (vendor, script) => {
        expect(run(site({ start: start(script) }))).toMatchObject([{ values: { source: vendor, url: "https://example.test/" } }]);
    });

    it("finds a loader that builds the address in an inline script, and a widget in a frame", () => {
        const loader = '<script>var s=document.createElement("script");s.src="https://cdn.judge.me/widget_preloader.js";document.head.appendChild(s)</script>';

        expect(run(site({ start: start(loader) }))).toMatchObject([{ values: { source: "Judge.me" } }]);
        expect(run(site({ start: start('<iframe src="https://widget.trustpilot.com/trustboxes/x"></iframe>') }))).toMatchObject([
            { values: { source: "Trustpilot" } },
        ]);
    });

    it.each([
        ["held back by Cookiebot", '<script type="text/plain" data-cookieconsent="marketing" src="//widgets.trustedshops.com/js/X0123456789.js"></script>'],
        [
            "held back by Usercentrics",
            '<script type="text/plain" data-usercentrics="Trusted Shops" src="//widgets.trustedshops.com/js/X0123456789.js"></script>',
        ],
        ["loaded later by Cloudflare Rocket Loader", '<script type="0a1b2c3d4e-text/javascript" src="//widgets.trustedshops.com/js/X0123456789.js"></script>'],
        ["loaded later by WP Rocket", '<script type="rocketlazyloadscript" data-rocket-src="//widgets.trustedshops.com/js/X0123456789.js"></script>'],
        ["loaded later by LiteSpeed", '<script type="litespeed/javascript" data-src="//widgets.trustedshops.com/js/X0123456789.js"></script>'],
        ["run by Partytown", '<script type="text/partytown" src="//widgets.trustedshops.com/js/X0123456789.js"></script>'],
    ])("still finds the widget of Trusted Shops %s: the site uses it", (_how, script) => {
        expect(run(site({ start: start(script) }))).toMatchObject([{ values: { source: "Trusted Shops", url: "https://example.test/" } }]);
    });

    it("does not take an address that a data block only names for a widget", () => {
        const named = [
            '<script id="__NEXT_DATA__" type="application/json">{"article":"Wir haben https://cdn.judge.me/widget_preloader.js getestet"}</script>',
            '<script type="application/ld+json">{"@type":"Article","articleBody":"cdn.judge.me"}</script>',
        ].join("");

        expect(run(site({ start: start(named) }))).toStrictEqual([]);
    });

    it("names the host in an inline script as a whole host: not the end or the start of a longer one", () => {
        const longer = '<script>var a="https://evil-cdn.judge.me/x.js";var b="https://cdn.judge.me.example.test/x.js";</script>';
        const quoted = "<script>var a='cdn.judge.me';</script>";

        expect(run(site({ start: start(longer) }))).toStrictEqual([]);
        expect(run(site({ start: start(quoted) }))).toMatchObject([{ values: { source: "Judge.me" } }]);
    });

    it("finds a widget the browser saw before any click, when the page source does not show it", () => {
        expect(run(site({ hosts: ["cdn.judge.me"] }))).toMatchObject([{ values: { source: "Judge.me", url: "https://example.test/" } }]);
    });

    it("does not apply to a site without ratings: a product with an offer only, a mention of a service in the text, a link to it, a look-alike host", () => {
        const offerOnly = ld(
            '{"@context":"https://schema.org","@type":"Product","name":"Kaffee","offers":{"@type":"Offer","price":"9.90","priceCurrency":"EUR"}}',
        );
        const mention = start('<p>Wir sind bei Trustpilot und Yotpo.</p><a href="https://widget.trustpilot.com/docs">Mehr</a>');

        expect(run(site())).toStrictEqual([]);
        expect(run(site({ start: offerOnly }))).toStrictEqual([]);
        expect(run(site({ start: mention }))).toStrictEqual([]);
        expect(run(site({ hosts: ["evil-cdn.judge.me.example.test", "www.googletagmanager.com"] }))).toStrictEqual([]);
    });

    it("does not count a rating on a page that was not read: an error page, or a page that is no HTML", () => {
        const input = site({
            extraPages: [
                pageAt("/gone", ld(PRODUCT_WITH_RATING), { role: "sample", status: 404 }),
                pageAt("/daten", PRODUCT_WITH_RATING, { headers: { "content-type": "application/json" }, role: "sample" }),
            ],
        });

        expect(run(input)).toStrictEqual([]);
    });

    it("is not tested, not clean, when nothing was found and the start page could not be read", () => {
        const [finding] = run({ http: scan([pageAt("/", "", { status: 500 })]) });

        expect(finding).toMatchObject({ state: "not-tested", values: { reason: "start-page" } });
    });

    it("names both statutes and no verdict, and does not claim that the reviews are fake or that the owner shows them", () => {
        const [finding] = run(site({ start: ld(PRODUCT_WITH_RATING) }));
        const text = [reviewsVerificationQuestionRule.messages.de.observation, reviewsVerificationQuestionRule.messages.en.observation].join(" ");

        expect(finding?.basis.map((entry) => entry.reference)).toStrictEqual(["UWG § 5b Abs. 3", "UWG (Österreich) § 2 Abs. 6b"]);
        expect(reviewsVerificationQuestionRule.messages.de.observation).toContain("in Deutschland");
        expect(reviewsVerificationQuestionRule.messages.de.observation).toContain("in Österreich");
        expect(reviewsVerificationQuestionRule.messages.de.observation).toContain("Sagt die Seite, ob und wie");
        expect(reviewsVerificationQuestionRule.messages.de.observation).toContain("enthält die Seite strukturierte Daten zu Bewertungen oder lädt");
        expect(text).toContain("whether they are genuine");
        expect(text).toContain("reviews by consumers of goods or services");
    });

    it("runs for an Austrian site and for a German one", () => {
        const input = site({ start: ld(PRODUCT_WITH_RATING) });

        for (const area of ["at", "de"] as const) {
            expect(run(input, areaContext({ area })), area).toMatchObject([{ state: "owner-question" }]);
        }
    });

    it("is not run for a Swiss site, also when the owner says the site is offered in the EU: the EU target switches on the GDPR rules only", () => {
        const input = site({ start: ld(PRODUCT_WITH_RATING) });

        for (const context of [areaContext({ area: "ch" }), areaContext({ area: "ch", areaRules: ["ch"], euTarget: true })]) {
            expect(run(input, context)).toMatchObject([{ state: "not-applicable", values: { area: "ch", reason: "law-elsewhere" } }]);
        }
    });

    it("keeps the anchor the rule's id when another page with ratings is read first, and picks the example by address", () => {
        const rated = (path: string) => pageAt(path, ld(PRODUCT_WITH_RATING), { role: "sample" });
        const anchorOfFirst = (findings: ReturnType<typeof run>): string => {
            const observation = formatMessage(reviewsVerificationQuestionRule.messages.de.observation, findings[0]?.values ?? {})
                .map((segment) => (segment.kind === "code" ? `\`${segment.value}\`` : segment.value))
                .join("");

            return anchorOf("legal-reviews-verification-question", observation);
        };
        const before = run(site({ start: start(""), extraPages: [rated("/produkt/a")] }));
        const after = run(site({ start: start(""), extraPages: [rated("/produkt/0"), rated("/produkt/a")] }));
        const reversed = run(site({ start: start(""), extraPages: [rated("/produkt/a"), rated("/produkt/0")] }));

        expect(anchorOfFirst(before)).toBe("legal-reviews-verification-question");
        expect(anchorOfFirst(after)).toBe(anchorOfFirst(before));
        expect(anchorOfFirst(reversed)).toBe(anchorOfFirst(before));
        expect(before[0]?.page).toBe("https://example.test/produkt/a");
        expect(after[0]?.page).toBe("https://example.test/produkt/0");
        expect(reversed[0]?.page).toBe("https://example.test/produkt/0");
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(reviewsVerificationQuestionRule, [{ source: "AggregateRating", url: "https://example.test/" }])).toStrictEqual([]);
    });
});
