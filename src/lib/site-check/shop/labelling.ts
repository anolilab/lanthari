import { truncateQuote } from "@/lib/site-check/message";
import { collapse, decodeEntities } from "@/lib/site-check/scan/html";
import type { StructuredNode } from "@/lib/site-check/scan/structured-data";
import { isArticlePage } from "@/lib/site-check/shop/article";
import { ACCESSORIES, isDeviceWord, wordsOf } from "@/lib/site-check/shop/goods";
import { ADD_TO_CART, PRICE } from "@/lib/site-check/shop/patterns";
import type { PageView, ShopSite } from "@/lib/site-check/shop/site";
import { isProductView } from "@/lib/site-check/shop/site";
import { fold } from "@/lib/site-check/shop/text";

/**
 * Which product pages show a reason for a labelling question: energy labels, textile fibre composition, batteries. A page counts only on what names the
 * product: its first heading, the name of the structured data `Product` that the page is about, and, when neither exists, the page title (cut before the
 * shop's name) and the last part of the address. Never on running text, because a sentence such as "passt zu jedem Fernseher" or a menu of categories
 * names no product of the page. The words are a small fixed list, folded (no umlauts), German and English. A word is matched as a whole word, or at the end
 * of a German compound for a noun that is a safe head (`Einbaukühlschrank`), and never inside another word, so `Haartrockner`, `Klebstoff`,
 * `Gymnastikreifen` and `Babymonitor` do not count. What a name says after `für` or `passend` (`Halter für Fernseher`) names what the product is for and is
 * not read. Each kind of product has its own list of words that name something else (a mount, a cable, a garden hose).
 *
 * A page is a product page when it is not an article (a guide or blog post that names a television is no offer), is not a listing (several add-to-cart
 * controls with a price each, or several products in the structured data and none that the page is about), and has a price and an add-to-cart control in its main text, or
 * structured data of the product with an `Offer`.
 *
 * The lists are a lower bound on purpose, and still not a proof: an accessory whose name the lists do not know, a guide with a price that the checks for
 * an article do not recognise, or a category page with a single tile can bring a question that a person reading the page would not ask. The question
 * names the page and its name so that it can be dismissed at a glance.
 */

interface WordGroup {
    /** Nouns that may end a German compound, with an optional plural ending. */
    heads?: readonly string[];
    /** Whole words, with an optional plural ending. */
    exact?: readonly string[];
    /** Patterns for English phrases and sizes, tried on the folded name. */
    patterns?: readonly RegExp[];
    /** Pairs of patterns that both have to match, each on its own, for a word that needs a companion. */
    together?: ReadonlyArray<readonly [RegExp, RegExp]>;
}

/** What names something else than a product of the kind, though it shares a word with it. */
interface Exclusions {
    /** The end of a word: `Flexfolie`, `Schneeketten`, `Handtuchhalter`. */
    ends: readonly string[];
    /** A part of any word: `Wandhalterung`. Only for words that cannot sit inside the name of a product. */
    parts: readonly string[];
    /** A whole word: `Arm`, `Garden`. */
    words: readonly string[];
}

/** Endings a noun takes in the plural or the genitive. */
const ENDINGS = ["", "e", "en", "er", "n", "s"];

/**
 * Words of a text: whole tokens and, for a hyphenated token, its last part, which is the head of the compound (`Smart-TV` is a `TV`, `TV-Möbel` is a piece
 * of furniture and `Akku-Bohrschrauber` a drill). Digits and hyphens stay in a token.
 */
const tokensOf = (folded: string): string[] => {
    const words = wordsOf(folded);

    return [...new Set([...words, ...words.map((word) => word.split("-").at(-1) ?? word)])].filter((word) => word !== "");
};

const hasWord = (tokens: readonly string[], group: WordGroup, folded: string): boolean =>
    tokens.some((token) => (group.heads ?? []).some((head) => ENDINGS.some((ending) => token.endsWith(`${head}${ending}`)))) ||
    tokens.some((token) => (group.exact ?? []).some((word) => ENDINGS.some((ending) => token === `${word}${ending}`))) ||
    (group.patterns ?? []).some((pattern) => pattern.test(folded)) ||
    (group.together ?? []).some(([first, second]) => first.test(folded) && second.test(folded));

/** A word that says a monitor is a computer display: a size in inches or centimetres, or a feature of one. Folded. */
const DISPLAY_COMPANION = /\b(?:[1-9]\d(?:[.,]\d)? ?(?:zoll|inch|cm)|gaming|curved|ips|led|uhd|4k|qhd|fhd|hdmi|lcd|oled)\b/;

/**
 * The product groups of the energy label, each with the delegated act that covers it (read on 2026-12-21): electronic displays and televisions
 * (2019/2013), washing machines and washer-dryers (2019/2014), light sources (2019/2015), refrigerating appliances (2019/2016), dishwashers
 * (2019/2017), tumble dryers (2023/2534), smartphones and tablets (2023/1669), ovens and cooker hoods (65/2014) and car tyres (Regulation 2020/740).
 * Vacuum cleaners are left out: the act (665/2013) is not in force. Air conditioners and water and space heaters are left out for now. A bare `Handy` is
 * left out too: Regulation 2023/1669 covers smartphones and slate tablets, and the word names pendants and cases as well. `Tablet` is taken in the
 * singular only, because `Tablets` are also pills. `Monitor` needs a word that makes it a display (a size, `Gaming`), because it is also a baby monitor, a
 * studio monitor and a CO2 monitor. A motorcycle tyre is no tyre of Regulation 2020/740 (classes C1 to C3), so a size with `ZR` does not count.
 */
const ENERGY_GROUPS: readonly WordGroup[] = [
    {
        exact: ["television"],
        heads: ["fernseher", "fernsehgerat"],
        patterns: [/\b(?:smart|led|oled|qled|uhd)[ -]tv\b/],
        together: [[/\bmonitors?\b/, DISPLAY_COMPANION]],
    },
    { heads: ["waschmaschine", "waschtrockner"], patterns: [/\bwashing machines?\b/] },
    {
        exact: ["leuchtmittel", "led-lampe", "led-leuchtmittel", "led-birne"],
        heads: ["gluhbirne", "gluhlampe", "halogenlampe", "energiesparlampe"],
        patterns: [/\b(?:light|led) (?:bulb|lamp)s?\b/],
    },
    { exact: ["fridge", "freezer", "refrigerator"], heads: ["kuhlschrank", "gefrierschrank", "gefriertruhe", "kuhltruhe", "kuhlgefrierkombination"] },
    { exact: ["dishwasher"], heads: ["geschirrspuler", "geschirrspulmaschine", "spulmaschine"] },
    { heads: ["waschetrockner", "kondenstrockner", "warmepumpentrockner", "ablufttrockner"], patterns: [/\btumble dryers?\b/] },
    { heads: ["smartphone"], patterns: [/\btablet(?:-pc)?\b/] },
    { heads: ["backofen", "dunstabzugshaube"] },
    {
        exact: ["autoreifen", "ganzjahresreifen", "kfz-reifen", "allwetterreifen", "pkw-reifen", "sommerreifen", "winterreifen"],
        // A tyre size such as 205/55 R16; a bicycle tyre is given as 700x25c or 40-622.
        patterns: [/\b\d{3}\/\d{2} ?r ?\d{2}\b/, /\b(?:summer|winter|all-season|car) (?:tyre|tire)s?\b/],
    },
];

/** Clothing and household textiles, a small list: the compound head is the textile (`Jeanshose`), never a part of the word (`Kunststoff`). */
const TEXTILE_GROUP: WordGroup = {
    exact: ["jeans", "leggings", "pyjama", "schlafanzug", "stoff", "meterware", "textil", "badetuch", "pulli"],
    heads: ["hose", "shirt", "hemd", "bluse", "kleid", "pullover", "jacke", "socken", "bettwasche", "handtuch", "kissenbezug", "tischdecke", "unterwasche"],
    patterns: [/\b(?:t-shirt|sweater|trousers|pants|dress|jacket|hoodie|socks|fabric)s?\b/],
};

/** The sizes and chemistries a battery is sold by: a `Batterie` without one of them may be a tap or fireworks. Folded. */
const BATTERY_SIZE = String.raw`aa|aaa|9 ?v|cr ?\d{3,4}|lr ?\d{2,3}|\d{1,2} ?v|\d+ ?m?ah|lithium|alkali|alkaline|zink|zinc|mignon|micro`;

/** Batteries by their own name: a title that names a device with a battery (`Akkuschrauber`, `Akku Staubsauger`) is left out, one that says a battery is for a device (`Akku für Bohrmaschine`) is not. */
const BATTERY_GROUP: WordGroup = {
    // `Mischbatterie` is a tap and `Feuerwerksbatterie` fireworks, so `Batterie` is no head of its own: these are the compounds that are batteries.
    heads: ["akku", "alkalibatterie", "autobatterie", "knopfbatterie", "knopfzelle", "lithiumbatterie", "motorradbatterie", "solarbatterie", "starterbatterie"],
    together: [[/\bbatter(?:ie|ien|y|ies)\b/, new RegExp(String.raw`\b(?:${BATTERY_SIZE})\b`)]],
};

interface Kind {
    /** A title that names a device (a drill, a vacuum cleaner) names no battery unless it says the battery is a replacement. */
    isDeviceExcluded?: boolean;
    exclusions: Exclusions;
    groups: readonly WordGroup[];
}

/** The words that make an energy label product something else: care products and parts for the appliances, other measuring devices, pills. The list of devices' accessories is read as parts of words. */
const ENERGY: Kind = {
    exclusions: {
        ends: [
            "felge",
            "felgen",
            "gimbal",
            "gurt",
            "halter",
            "kabel",
            "kette",
            "ketten",
            "klarspuler",
            "organizer",
            "salz",
            "stativ",
            "tabs",
            "thermometer",
            "ventil",
        ],
        parts: [...ACCESSORIES, "motorrad"],
        words: ["arm", "baby", "blutdruck", "co2", "ear", "herzfrequenz", "studio", "tablets", "vitamin"],
    },
    groups: ENERGY_GROUPS,
};

/** Care products, hoses and wire are no textiles, leather and fur are no fibres (Regulation 1007/2011 Art. 3(1)(a): a textile product holds only fibres). Children's clothing stays. */
const TEXTILE: Kind = {
    exclusions: {
        ends: ["bugel", "draht", "entferner", "folie", "halter", "kleber", "nahmaschine", "organizer", "reiniger", "schlauch", "spray", "waschmittel"],
        parts: ["leder", "pelz"],
        words: ["garden", "garten", "pool", "water", "wasser", "wire", "wires"],
    },
    groups: [TEXTILE_GROUP],
};

/** Cables, chargers and cases for batteries, fireworks, and devices that run on one are no battery sold by its own name. */
const BATTERY: Kind = {
    exclusions: {
        ends: ["box", "etui", "feuerwerk", "gehause", "halter", "kabel", "ladegerat", "schuss", "tasche", "tester"],
        parts: [],
        words: [],
    },
    groups: [BATTERY_GROUP],
    isDeviceExcluded: true,
};

/** Words that say a battery is a replacement for a device rather than the device: `Ersatzakku Staubsauger`. */
const REPLACEMENT = /ersatz|replacement/;

/** What follows these words names what the product is for: `Halter für Fernseher`, `Akku für Bohrmaschine`, `Alufelge für 205/55 R16`. */
const FOR_WORD = /\b(?:fur|for|passend|kompatibel|compatible|geeignet)\b/;

/** Heads of devices that run on a battery and that the list of devices does not have, for a title such as `Akku-Bohrschrauber`. */
const BATTERY_DEVICE_HEADS = [
    "bohrer",
    "fahrrad",
    "lampe",
    "leuchte",
    "rasenmaher",
    "rasierer",
    "roller",
    "sage",
    "sauger",
    "schere",
    "schrauber",
    "trimmer",
    "werkzeug",
    "zahnburste",
];

/** The longest name read, in characters, so a page cannot make the matching expensive with a title or a structured name that never ends. */
const MAX_NAME = 300;

/** The opening tag of a heading. The attributes stop at the next `<`, so a body of repeated `<h1` costs a few characters per start and not a few hundred. */
const H1_OPEN = /<h1\b[^<>]{0,300}>/gi;
const H1_CLOSE = /<\/h1>/i;
/** The longest heading read, in characters of markup. */
const MAX_HEADING = 400;
/** How many `<h1` are tried for one that closes within `MAX_HEADING`: a logo or an icon in an earlier one is longer than that. */
const MAX_OPENINGS = 5;
const TAG = /<[^<>]*>/g;
/** The shop's name after the product in a page title: `Kaffee 500 g | Hosen & Handy Outlet`. */
const TITLE_SEPARATOR = / [|–—-] /;

const decodeSafely = (text: string): string => {
    try {
        return decodeURIComponent(text);
    } catch {
        return text;
    }
};

/** The text of the first heading that closes within `MAX_HEADING` characters, tags inside it removed, or an empty text when none of the first `MAX_OPENINGS` does. */
const headingIn = (body: string): string => {
    let tried = 0;

    for (const open of body.matchAll(H1_OPEN)) {
        tried += 1;

        const from = open.index + open[0].length;
        const inner = body.slice(from, from + MAX_HEADING + "</h1>".length);
        const close = inner.search(H1_CLOSE);

        if (close !== -1 && close <= MAX_HEADING) {
            return collapse(decodeEntities(inner.slice(0, close).replaceAll(TAG, " ")));
        }

        if (tried >= MAX_OPENINGS) {
            break;
        }
    }

    return "";
};

const stringAt = (node: StructuredNode, property: string): string =>
    node.properties.get(property)?.find((value): value is string => typeof value === "string") ?? "";

/** The path of an address, without a trailing slash, or an empty text. */
const pathOf = (address: string, base: string): string => (URL.canParse(address, base) ? new URL(address, base).pathname.replace(/\/$/, "") : "");

interface PrimaryProduct {
    /** The product the page is about, or undefined when there is none or the page lists several and names none of them. */
    node: StructuredNode | undefined;
    /** True when the product has an offer: of its own, on a variant it names (`hasVariant`), or on a variant entry of its own (`isVariantOf`). */
    hasOffer: boolean;
    /** Several `Product` or `ProductGroup` entries and none that the page is about: a listing. */
    isAmbiguous: boolean;
}

/** How deep a `ProductGroup`'s variants are followed for an offer. */
const MAX_VARIANT_DEPTH = 3;

/** Whether a product has an offer: of its own, or, for a `ProductGroup`, on one of its variants (`hasVariant`). */
const hasOffers = (node: StructuredNode | undefined, depth = 0): boolean =>
    node !== undefined &&
    (node.properties.has("offers") ||
        (depth < MAX_VARIANT_DEPTH &&
            (node.properties.get("hasVariant") ?? []).some((variant) => typeof variant !== "string" && hasOffers(variant, depth + 1))));

/**
 * The `Product` or `ProductGroup` of the structured data that the page is about. With one, that is it. With several (related products, a carousel in Microdata), it is the one whose
 * `url` is the page's address or whose name the heading holds (or the other way round); with none of these the page lists products and is about none of them. When a group is
 * there, the variants that name it with `isVariantOf` are its own and are not counted as other products.
 */
const primaryProductOf = (view: PageView, heading: string): PrimaryProduct => {
    const entries = view.parsed.structuredData.nodes.filter((node) => node.types.includes("Product") || node.types.includes("ProductGroup"));
    const hasGroup = entries.some((node) => node.types.includes("ProductGroup"));
    const products = hasGroup ? entries.filter((node) => !node.properties.has("isVariantOf")) : entries;
    // The variants of a group that sit beside it in a `@graph` (a reference by `@id` has no properties of its own) carry the group's offers.
    const hasVariantOffer = hasGroup && entries.some((node) => node.properties.has("isVariantOf") && hasOffers(node));
    const offered = (node: StructuredNode | undefined): boolean => hasOffers(node) || (hasVariantOffer && node?.types.includes("ProductGroup") === true);
    const [first] = products;

    if (first === undefined || products.length === 1) {
        return { hasOffer: offered(first), isAmbiguous: false, node: first };
    }

    const path = pathOf(view.page.finalUrl, view.page.finalUrl);
    const foldedHeading = fold(heading);
    const node =
        products.find((product) => stringAt(product, "url") !== "" && pathOf(stringAt(product, "url"), view.page.finalUrl) === path) ??
        products.find((product) => {
            const name = fold(stringAt(product, "name"));

            return foldedHeading !== "" && name !== "" && (name.includes(foldedHeading) || foldedHeading.includes(name));
        });

    return { hasOffer: offered(node), isAmbiguous: node === undefined, node };
};

interface Subject {
    /** The text of the page's first heading. */
    heading: string;
    primary: PrimaryProduct;
}

const subjects = new WeakMap<PageView, Subject>();

/** What the page is about: its heading and its primary product, read once per view, because every rule and every step of `productViews` asks for them. */
const subjectOf = (view: PageView): Subject => {
    let subject = subjects.get(view);

    if (subject === undefined) {
        const heading = headingIn(view.page.body);

        subject = { heading, primary: primaryProductOf(view, heading) };
        subjects.set(view, subject);
    }

    return subject;
};

/** The last part of the address, read as words: umlauts are spelled `ae`, `oe` and `ue` there, and a hyphen separates words. */
const addressWordsOf = (view: PageView): string => {
    const segments = URL.canParse(view.page.finalUrl) ? new URL(view.page.finalUrl).pathname.split("/").filter((segment) => segment !== "") : [];

    return fold(decodeSafely(segments.at(-1) ?? ""))
        .replaceAll(/ae|oe|ue/g, (pair) => pair.slice(0, 1))
        .replaceAll(/[-_.]+/g, " ")
        .slice(0, MAX_NAME);
};

interface Named {
    /** The name as it reads, cut for a message. */
    shown: string;
    view: PageView;
}

/**
 * What names the product of a page. `folded` is what the words are matched against: the heading and the name in the structured data (both, when they differ),
 * and only without both the title and the address. `shown` is one name, the first that the page gives.
 */
const nameOf = (view: PageView): { folded: string; shown: string } => {
    const { heading, primary } = subjectOf(view);
    const product = primary.node;
    const structured = product === undefined ? "" : stringAt(product, "name");
    const parts = [heading, structured].filter((part, index, all) => part !== "" && all.findIndex((other) => fold(other) === fold(part)) === index);
    const title = parts.length === 0 ? ((view.parsed.title ?? "").split(TITLE_SEPARATOR)[0] ?? "") : "";
    const shown = (parts[0] ?? title).trim().slice(0, MAX_NAME);
    const folded = [...parts, title].map((part) => fold(part.slice(0, MAX_NAME))).join(" ");

    return { folded: parts.length === 0 ? `${folded} ${addressWordsOf(view)}` : folded, shown: truncateQuote(shown === "" ? addressWordsOf(view) : shown) };
};

const isNamed = (name: string, { exclusions, groups, isDeviceExcluded = false }: Kind): boolean => {
    const cut = FOR_WORD.exec(name);
    // What follows `für` names what the product is for, so it is not read: `Halter für Fernseher` names a mount.
    const subject = cut !== null && cut.index > 0 ? name.slice(0, cut.index) : name;
    const tokens = tokensOf(subject);
    const isDevice =
        isDeviceExcluded &&
        tokens.some((token) => isDeviceWord(token) || BATTERY_DEVICE_HEADS.some((head) => token.endsWith(head))) &&
        !REPLACEMENT.test(subject);
    const isExcluded =
        exclusions.parts.some((part) => subject.includes(part)) ||
        tokens.some((token) => exclusions.words.includes(token) || exclusions.ends.some((end) => token.endsWith(end)));

    return !isDevice && !isExcluded && groups.some((group) => hasWord(tokens, group, subject));
};

/** A product page that names a product of a kind, with the name as it reads, in the order of the addresses so that the example does not change with the order the pages were read in. */
const named = (views: readonly PageView[], kind: Kind): Named[] =>
    views
        .flatMap((view) => {
            const { folded, shown } = nameOf(view);

            return isNamed(folded, kind) ? [{ shown, view }] : [];
        })
        // eslint-disable-next-line unicorn/no-array-sort -- the TypeScript lib target (ES2022) has no toSorted; `flatMap` made a new array
        .sort((left, right) => (left.view.page.finalUrl < right.view.page.finalUrl ? -1 : Number(left.view.page.finalUrl > right.view.page.finalUrl)));

/** A German shop calls its items `Artikel`, so a path with that segment is no mark of a blog post. */
const ITEM_SEGMENTS = ["artikel"];

/** A page with this many add-to-cart controls that each come with a price of their own lists products: a category page, a search result, a carousel of tiles. */
const LISTING_CONTROLS = 3;

const CART_CONTROLS = new RegExp(ADD_TO_CART.source, "g");

/**
 * A tile has a price of its own, right before its button, so a listing has a price in the text before each of several buttons. A product page may show its button more than
 * once (the main one, an express checkout, a sticky bar) and several prices (the old price, the unit price, the shipping threshold), but its prices sit before the first button
 * and a repeated button follows the last one at once: counting the buttons, or the prices, alone would take it for a listing.
 */
const isListing = (text: string): boolean => {
    // The last piece is what follows the last control, so it belongs to no control.
    const before = text.split(CART_CONTROLS).slice(0, -1);

    return before.filter((piece) => PRICE.test(piece)).length >= LISTING_CONTROLS;
};

/**
 * Whether the page is about one product that is offered: structured data of that product with an `Offer`, or a price and an add-to-cart control in the main
 * text of a page that does not list products. Structured data that lists several products and none that the page is about is a listing too.
 */
const isOffer = (view: PageView): boolean => {
    const { hasOffer, isAmbiguous } = subjectOf(view).primary;

    if (isAmbiguous) {
        return false;
    }

    if (hasOffer) {
        return true;
    }

    return ADD_TO_CART.test(view.main) && PRICE.test(view.main) && !isListing(view.main);
};

/** An article: by its address or by structured data of an article type. A page's `og:type` does not count when the page is a product with an offer. */
const isArticle = (view: PageView): boolean => {
    const { hasOffer } = subjectOf(view).primary;

    return isArticlePage(view.page, { ignoredSegments: ITEM_SEGMENTS, isOgTypeIgnored: hasOffer });
};

/**
 * The product pages that were read: not the start page, which is a listing at best, not an article and not a listing, and about one product that has an offer.
 * `isProductView` of the shop site is looser (it reads the whole text, menu included), and other rules depend on it, so a guide with a "Jetzt kaufen" link in
 * its header is no product page here.
 */
const productViews = (site: ShopSite): PageView[] => site.views.filter((view) => view.page.role !== "start" && !isArticle(view) && isOffer(view));

/**
 * True when a page that looks like an offer to the shop site (`isProductView`) was read and `productViews` left it out. Such a shop has pages that were read and
 * judged, so a rule that found no product page says nothing about pages it could not read.
 */
const hasLeftOutOffer = (site: ShopSite): boolean => site.views.some((view) => view.page.role !== "start" && isProductView(view));

const energyProducts = (views: readonly PageView[]): Named[] => named(views, ENERGY);

const textileProducts = (views: readonly PageView[]): Named[] => named(views, TEXTILE);

const batteryProducts = (views: readonly PageView[]): Named[] => named(views, BATTERY);

/** Words for the energy label, the product information sheet, a tyre label or the scale of classes (`A bis G`), in German and English. Folded text. */
const ENERGY_WORDS =
    /energieeffizienzklasse|energieklasse|energielabel|energieetikett|energieverbrauchskennzeichnung|produktdatenblatt|\beprel\b|reifenlabel|reifenkennzeichnung|nasshaftung|kraftstoffeffizienz|energy label|energy efficiency class|energy class|efficiency class|product information sheet|tyre label|tire label|wet grip|\b[a-g] ?(?:-|–|bis|to) ?g\b/;

/** The fibre names of Annex I of Regulation (EU) 1007/2011 that shops use, in German and English. Folded text. */
const FIBRE =
    "(?:baumwolle|cotton|polyester|wolle|wool|viskose|viscose|elasthan|elastan|elastane|leinen|linen|seide|silk|polyamid|polyamide|nylon|acryl|kaschmir|cashmere|modal|lyocell)";

/** A number with a fibre word: `95 % Baumwolle`, `Baumwolle 95 %`. The pattern takes no other percentage, so `19 % MwSt.` does not count. */
const FIBRE_SHARE = new RegExp(String.raw`\d{1,3}(?:[.,]\d+)?\s?%\s?[a-z-]{0,15}?${FIBRE}|${FIBRE}\s?:?\s?\d{1,3}(?:[.,]\d+)?\s?%`);

/** Words for the composition of a textile product. Folded text. */
const COMPOSITION_WORDS = /materialzusammensetzung|faserzusammensetzung|zusammensetzung|faseranteil|materialangabe|fib(?:re|er) content|composition/;

/** Words that give the information on waste batteries, on any page that was read, the footer included. Folded text. */
const BATTERY_INFO =
    /altbatterie|batterieverordnung|batteriegesetz|battdg|2023\/1542|(?:batterien|akkus|akkumulatoren)[^.]{0,80}(?:hausmull|restmull)|(?:hausmull|restmull)[^.]{0,80}(?:batterien|akkus|akkumulatoren)|(?:ruckgabe|rucknahme)[^.]{0,60}(?:batterie|akku)|waste batter|spent batter|battery regulation/;

export type { Named };
export { BATTERY_INFO, batteryProducts, COMPOSITION_WORDS, ENERGY_WORDS, energyProducts, FIBRE_SHARE, hasLeftOutOffer, productViews, textileProducts };
