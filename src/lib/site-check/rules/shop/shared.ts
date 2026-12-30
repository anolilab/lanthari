import type { HttpScan, PageResponse } from "@/lib/site-check/http-types";
import { urlKey } from "@/lib/site-check/scan/scan";
import { HEADED_INFORMATION, PRIVACY_PATH, WITHDRAWAL_MENTION, WITHDRAWAL_WORD } from "@/lib/site-check/shop/patterns";
import type { PageView, ShopSite } from "@/lib/site-check/shop/site";
import { shopSiteOf } from "@/lib/site-check/shop/site";
import { fold } from "@/lib/site-check/shop/text";
import type { ShopScan } from "@/lib/site-check/shop/types";
import type { Basis, MessageValues, RuleResult } from "@/lib/site-check/types";

/** What the shop rules have in common: the sources they cite, the step keys, the result shapes and the withdrawal texts. */

/** The date the sources below were read (plan 006 and the research note on imprint and consumer law). */
const READ_ON = "2026-11-27";

/** The day the sources of the goods rules (ElektroG, VerpackDG, JuSchG) were read. */
const READ_ON_GOODS = "2026-12-05";

/** The day the Regulation on general product safety was read (EUR-Lex). */
const READ_ON_PRODUCT_SAFETY = "2026-12-20";

/** The day the sources of the labelling rules (energy label, textile labelling, batteries) were read (EUR-Lex, gesetze-im-internet.de). */
const READ_ON_LABELLING = "2026-12-21";

const STEP = {
    batteryInformation: "shop-battery-information",
    cancellation: "shop-cancellation-button",
    energyLabel: "shop-energy-label",
    goods: "shop-goods-duties",
    information: "shop-order-information",
    order: "shop-order-process",
    prices: "shop-price-information",
    productSafety: "shop-product-safety",
    textileLabelling: "shop-textile-labelling",
    withdrawalFunction: "shop-withdrawal-function",
    withdrawalInformation: "shop-withdrawal-information",
} as const;

const LAW_URL = "https://www.gesetze-im-internet.de";

const statute = (reference: string, path: string): Basis => {
    return { kind: "statute", readOn: READ_ON, reference, url: `${LAW_URL}/${path}` };
};

/** A section of the BGB, for example `bgb("312j", "§ 312j Abs. 3")`. */
const bgb = (section: string, reference: string): Basis => statute(`BGB ${reference}`, `bgb/__${section}.html`);

const goodsStatute = (reference: string, path: string): Basis => {
    return { kind: "statute", readOn: READ_ON_GOODS, reference, url: `${LAW_URL}/${path}` };
};

/** A section of the ElektroG, for example `elektrog("6", "§ 6 Abs. 3")`. */
const elektrog = (section: string, reference: string): Basis => goodsStatute(`ElektroG ${reference}`, `elektrog_2015/__${section}.html`);

/** A section of the VerpackDG, which replaced the VerpackG on 12 August 2026. */
const verpackdg = (section: string, reference: string): Basis => goodsStatute(`VerpackDG ${reference}`, `verpackdg/__${section}.html`);

/** A section of the JuSchG. */
const juschg = (section: string, reference: string): Basis => goodsStatute(`JuSchG ${reference}`, `juschg/__${section}.html`);

/**
 * Regulation (EU) 2023/988 (General Product Safety Regulation) Art. 19, the duties for offers online or by other distance sales, verbatim as far
 * as quoted: "Stellt ein Wirtschaftsakteur Produkte online oder über eine andere Form des Fernabsatzes auf dem Markt bereit, so muss das Angebot dieser
 * Produkte mindestens die folgenden eindeutigen und gut sichtbaren Angaben enthalten: a) den Namen, den eingetragenen Handelsnamen oder die eingetragene
 * Handelsmarke des Herstellers sowie die Postanschrift und die E-Mail-Adresse, unter denen er kontaktiert werden kann, b) falls der Hersteller nicht in der
 * Union niedergelassen ist: den Namen, die Postanschrift und die E-Mail-Adresse der verantwortlichen Person ..., c) Angaben, die die Identifizierung des
 * Produkts ermöglichen, einschließlich einer Abbildung des Produkts, seiner Art und sonstiger Produktidentifikatoren, und d) etwaige Warnhinweise oder
 * Sicherheitsinformationen, die gemäß dieser Verordnung oder den anwendbaren Harmonisierungsrechtsvorschriften der Union ... auf dem Produkt oder auf der
 * Verpackung anzubringen oder in einer Begleitunterlage beizufügen sind." Art. 52: "Sie gilt ab dem 13. Dezember 2024."
 */
const gpsr19: Basis = {
    kind: "statute",
    readOn: READ_ON_PRODUCT_SAFETY,
    reference: "Verordnung (EU) 2023/988 Art. 19",
    referenceEn: "Regulation (EU) 2023/988 (General Product Safety Regulation) Art. 19",
    url: "https://eur-lex.europa.eu/legal-content/DE/TXT/HTML/?uri=CELEX:32023R0988",
};

const eurLex = (celex: string): string => `https://eur-lex.europa.eu/legal-content/DE/TXT/HTML/?uri=CELEX:${celex}`;

/**
 * Regulation (EU) 2017/1369 Art. 5 Abs. 1, verbatim: "Die Händler stellen a) das von dem Lieferanten ... bereitgestellte Etikett für Einheiten eines vom
 * einschlägigen delegierten Rechtsakt erfassten Produkts — einschließlich im Fall des Online-Fernabsatzes — sichtbar aus, sowie b) den Kunden das
 * Produktdatenblatt ... zur Verfügung."
 */
const energyLabel5: Basis = {
    kind: "statute",
    readOn: READ_ON_LABELLING,
    reference: "Verordnung (EU) 2017/1369 Art. 5 Abs. 1",
    referenceEn: "Regulation (EU) 2017/1369 Art. 5(1)",
    url: eurLex("32017R1369"),
};

/**
 * Regulation (EU) 2020/740 Art. 6 Abs. 7, verbatim: "Beim Verkauf von Reifen, die im Internet zum Kauf angeboten oder verkauft werden, stellen die
 * Händler sicher, dass die Reifenkennzeichnung in der Nähe der Preisangabe angezeigt wird und das Produktdatenblatt abgerufen werden kann." Applies since 1 May 2021.
 */
const tyreLabel6: Basis = {
    kind: "statute",
    readOn: READ_ON_LABELLING,
    reference: "Verordnung (EU) 2020/740 Art. 6 Abs. 7",
    referenceEn: "Regulation (EU) 2020/740 Art. 6(7)",
    url: eurLex("32020R0740"),
};

/**
 * Regulation (EU) 1007/2011 Art. 16 Abs. 1, verbatim as far as quoted: "Wird ein Textilerzeugnis auf dem Markt bereitgestellt, so werden die ...
 * Beschreibungen der Textilfaserzusammensetzung in Katalogen, in Prospekten, auf Verpackungen, Etiketten und Kennzeichnungen in einer Weise angegeben, dass
 * sie leicht lesbar, sichtbar und deutlich erkennbar sind ... Diese Informationen müssen für Verbraucher vor dem Kauf deutlich sichtbar sein; dies gilt
 * auch für Fälle, in denen der Kauf auf elektronischem Wege erfolgt." Art. 15 Abs. 3 has the dealer see that the product carries the labelling.
 */
const textile16: Basis = {
    kind: "statute",
    readOn: READ_ON_LABELLING,
    reference: "Verordnung (EU) 1007/2011 Art. 16 Abs. 1",
    referenceEn: "Regulation (EU) 1007/2011 Art. 16(1)",
    url: eurLex("32011R1007"),
};

/**
 * Regulation (EU) 2023/1542 Art. 74 Abs. 4, verbatim as far as quoted: "Die Händler, die Batterien für Endnutzer bereitstellen, stellen in ihren
 * Verkaufsräumen ... die in den Absätzen 1 und 2 genannten Informationen ... zur Verfügung ... Die Händler stellen die in den Absätzen 1 und 2 genannten
 * Informationen auch zur Verfügung, wenn sie ihre Produkte über Online-Plattformen verkaufen, die Verbrauchern den Abschluss von Fernabsatzverträgen mit
 * Unternehmern ermöglichen." The duty for a dealer's own website is in BattDG § 24 Abs. 3 (`battdg24`), which refers to Art. 74 Abs. 4 and 5. Chapter VIII,
 * with Art. 74, applies since 18 August 2025 (Art. 96 Abs. 2 Buchstabe c).
 */
const battery74: Basis = {
    kind: "statute",
    readOn: READ_ON_LABELLING,
    reference: "Verordnung (EU) 2023/1542 Art. 74 Abs. 4",
    referenceEn: "Regulation (EU) 2023/1542 Art. 74(4)",
    url: eurLex("32023R1542"),
};

/**
 * BattDG § 24 Abs. 3 (in force since 7 October 2025), verbatim: "Händler, die Batterien im Wege von Fernabsatzverträgen an Endnutzer abgeben, haben die
 * Informationen nach Artikel 74 Absatz 4 und 5 in Verbindung mit Artikel 74 Absatz 1 und 2 der Verordnung (EU) 2023/1542 ... und die Hinweise nach den
 * Absätzen 1 und 2 gut sichtbar durch schriftliche und bildliche Hinweise in den von ihnen verwendeten Darstellungsmedien sowie leicht auffindbar auf der
 * Internetseite zu geben oder der Warensendung schriftlich beizufügen."
 */
const battdg24: Basis = {
    kind: "statute",
    readOn: READ_ON_LABELLING,
    reference: "BattDG § 24 Abs. 3",
    url: `${LAW_URL}/battdg/__24.html`,
};

/** A section of the PAngV (2022). */
const pangv = (section: string, reference: string): Basis => statute(`PAngV ${reference}`, `pangv_2022/__${section}.html`);

/** EGBGB Art. 246a § 1. */
const egbgb = (reference: string): Basis => statute(`EGBGB Art. 246a § 1 ${reference}`, "bgbeg/art_246a__1.html");

/** The Anlagen 1 and 2 of the EGBGB have no page of their own, so the full-law page is the source. */
const egbgbAnlage = (reference: string): Basis => statute(`EGBGB ${reference}`, "bgbeg/BJNR006049896.html");

const missing = (values: MessageValues): RuleResult => {
    return { state: "not-found-by-text-search", values };
};

const question = (values: MessageValues): RuleResult => {
    return { state: "owner-question", values };
};

const seen = (values: MessageValues): RuleResult => {
    return { state: "found", values };
};

/**
 * The result for something that was searched for and not found. When some pages could not be read completely (a request
 * that did not finish, a body cut at the size limit) the absence proves nothing, so the result is `not-tested`.
 */
const absent = (site: ShopSite, values: MessageValues): RuleResult[] =>
    site.coverage.untested.length > 0 ? [{ state: "not-tested", values: { reason: site.coverage.reason } }] : [missing(values)];

/**
 * Results about single pages, with a `not-tested` result added when some pages could not be read completely, so a short
 * list never hides a gap. A result about a page that was read stays valid whatever happened to the others.
 */
const withGaps = (site: ShopSite, results: RuleResult[]): RuleResult[] =>
    site.coverage.untested.length > 0 ? [...results, { state: "not-tested", values: { reason: site.coverage.reason } }] : results;

/** The result of a rule about prices when no page with a price was read. */
const noPricedPage = (): RuleResult[] => [{ state: "not-tested", values: { reason: "no-product-page" } }];

/** The reason a page that was linked could not be read: the loader's record of the request, else that it was not found. */
const unreadReason = (scan: HttpScan, url: string): string => scan.incomplete?.find((entry) => urlKey(entry.url) === urlKey(url))?.reason ?? "no-legal-page";

const SHIPPING_WORDS = /versand|lieferung|lieferzeit/;

/** True when the shop ships goods: the owner says so, the pages have a shipping page, or a page that was read speaks of shipping or delivery. */
const shipsGoods = (input: ShopScan, site: ShopSite): boolean =>
    input.answers.physicalGoods === "yes" || site.legal.has("shipping") || site.views.some((view) => SHIPPING_WORDS.test(view.folded));

const matchCount = (text: string, pattern: RegExp): number => text.split(pattern).length - 1;

interface WithdrawalSources {
    /** The address of a withdrawal page that was linked and could not be read. */
    unreadUrl?: string | undefined;
    /** The pages whose text is the withdrawal information: the withdrawal page, the terms page, and a page that has it in running text. */
    views: PageView[];
}

/**
 * Where the withdrawal information can be: the withdrawal page, the terms page when it mentions withdrawal at all (one link
 * such as "AGB und Widerruf" gets one kind only, so the other page is searched too), and any page that mentions it in
 * running text, not only in a link.
 */
const withdrawalSources = (scan: HttpScan): WithdrawalSources => {
    const site = shopSiteOf(scan);
    const withdrawal = site.legal.get("withdrawal");
    const viewOfPage = (page: PageResponse | undefined): PageView | undefined => [...site.views, ...site.legalViews].find((view) => view.page === page);
    const terms = viewOfPage(site.legal.get("terms")?.page);
    const linked = [
        viewOfPage(withdrawal?.page),
        terms !== undefined && (site.views.includes(terms) ? WITHDRAWAL_WORD : HEADED_INFORMATION).test(terms.folded) ? terms : undefined,
    ].filter((view) => view !== undefined);
    // The right to withdraw consent is named on privacy and imprint pages; it is not the withdrawal information of a contract.
    // An imprint that holds the terms too can hold the withdrawal information, under its own heading.
    const isPrivacyPage = (view: PageView): boolean =>
        !HEADED_INFORMATION.test(view.folded) &&
        ([site.legal.get("imprint")?.page, site.legal.get("privacy")?.page].includes(view.page) ||
            PRIVACY_PATH.test(new URL(view.page.finalUrl).pathname.toLowerCase()));
    const hasProse = (view: PageView): boolean =>
        matchCount(view.folded, WITHDRAWAL_MENTION) > view.controls.filter((label) => WITHDRAWAL_MENTION.test(fold(label))).length;

    return {
        unreadUrl: withdrawal && viewOfPage(withdrawal.page) === undefined ? withdrawal.url : undefined,
        views: [...new Set([...linked, ...[...site.views, ...site.legalViews].filter((view) => !isPrivacyPage(view) && hasProse(view))])],
    };
};

export type { WithdrawalSources };
export {
    absent,
    battdg24,
    battery74,
    bgb,
    egbgb,
    egbgbAnlage,
    elektrog,
    energyLabel5,
    gpsr19,
    juschg,
    missing,
    noPricedPage,
    pangv,
    question,
    seen,
    shipsGoods,
    STEP,
    textile16,
    tyreLabel6,
    unreadReason,
    verpackdg,
    withdrawalSources,
    withGaps,
};
