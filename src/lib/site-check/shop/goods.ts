import { truncateQuote } from "@/lib/site-check/message";
import type { PageView, ShopSite } from "@/lib/site-check/shop/site";
import { isProductView } from "@/lib/site-check/shop/site";
import { fold } from "@/lib/site-check/shop/text";

/**
 * Which goods a shop offers, from the first heading of its product pages. Heuristics and nothing more: the
 * words below name a kind of device or a kind of product, and a title that names an accessory next to it is left out
 * (a phone case, a laptop bag). A device word must end a word, so `Handyhülle` is not a `Handy`. The text is folded, so
 * the words have no umlauts.
 */

const NON_WORD = /[^a-z\d-]+/;
const FIRST_H1 = /<h1\b[^>]{0,300}>([^<]{0,200})/i;

/** Kinds of electrical and electronic devices that private shops sell. The list is not complete and does not claim to be. */
const DEVICES = [
    "akkuschrauber",
    "backofen",
    "bohrmaschine",
    "drohne",
    "drucker",
    "e-bike",
    "e-scooter",
    "elektrowerkzeug",
    "elektrozahnburste",
    "fernseher",
    "fritteuse",
    "gefrierschrank",
    "geschirrspuler",
    "haartrockner",
    "handmixer",
    "handy",
    "heizlufter",
    "kaffeemaschine",
    "kaffeevollautomat",
    "kamera",
    "kopfhorer",
    "kuhlschrank",
    "ladegerat",
    "laptop",
    "lautsprecher",
    "luftreiniger",
    "mikrowelle",
    "monitor",
    "netzteil",
    "powerbank",
    "elektrorasierer",
    "rasierapparat",
    "router",
    "ruhrgerat",
    "saugroboter",
    "smartphone",
    "smartwatch",
    "soundbar",
    "staubsauger",
    "standmixer",
    "stichsage",
    "tablet",
    "toaster",
    "waschetrockner",
    "ventilator",
    "waschmaschine",
    "wasserkocher",
    "winkelschleifer",
];

/** Endings a device word takes in the plural or the genitive. */
const ENDINGS = ["", "e", "en", "n", "s"];

/** Words of an accessory or a part: a title with one of them names no device. */
const ACCESSORIES = [
    "adapter",
    "aufkleber",
    "beutel",
    "bezug",
    "case",
    "cover",
    "etui",
    "filter",
    "folie",
    "gehause",
    "glas",
    "halter",
    "hulle",
    "kabel",
    "kissen",
    "reiniger",
    "schutz",
    "sticker",
    "stander",
    "stift",
    "tasche",
    "tuch",
    "zubehor",
    "ersatz",
];

/** Tobacco and nicotine products, including liquids for e-cigarettes. `liquid` alone is not enough: it is also a colour and a texture. */
const NICOTINE = ["e-liquid", "e-shisha", "e-zigarette", "kautabak", "nikotin", "shisha", "snus", "tabak", "vape", "zigarett", "zigarillo", "zigarr"];

/** What does not make a product of these: a paper, a filter, a lighter, a case. */
const NICOTINE_ACCESSORIES = ["anzunder", "aschenbecher", "etui", "feuerzeug", "filter", "hulsen", "papier", "stopfer"];

/** The words of a heading: letters, digits and hyphens, so `e-bike` is one word and `kopfhorer-kissen` is one word that ends in an accessory. */
const wordsOf = (folded: string): string[] => folded.split(NON_WORD).filter((word) => word !== "");

/** True when a word is a device word, alone or at the end of a compound, in the singular or the plural. */
const isDeviceWord = (word: string): boolean => DEVICES.some((device) => ENDINGS.some((ending) => word.endsWith(`${device}${ending}`)));

const isDevice = (folded: string): boolean =>
    wordsOf(folded).some((word) => isDeviceWord(word)) && ACCESSORIES.every((accessory) => !folded.includes(accessory));

const isNicotine = (folded: string): boolean => NICOTINE.some((word) => folded.includes(word)) && NICOTINE_ACCESSORIES.every((word) => !folded.includes(word));

interface GoodsMatch {
    /** The number of product pages that matched. */
    count: number;
    /** The product's heading, cut for a message. */
    product: string;
    /** The first matching page in the order of the addresses. */
    url: string;
}

/**
 * The first heading of a product page, folded, and as it reads. The page title is used only when there is no heading: it
 * often carries the name of the shop, such as "Shop für Kaffeemaschinen", which says nothing about the product.
 */
const headingOf = (view: PageView): { folded: string; shown: string } => {
    const heading = FIRST_H1.exec(view.page.body)?.[1]?.trim() ?? "";
    const text = heading === "" ? (view.parsed.title ?? "") : heading;

    return { folded: fold(text), shown: truncateQuote(text) };
};

/** The matching pages in the order of their addresses, so that the example does not change with the order the pages were read in. */
const productsWhere = (site: ShopSite, isMatch: (folded: string) => boolean): GoodsMatch | undefined => {
    const found = site.views
        .filter((view) => isProductView(view) && isMatch(headingOf(view).folded))
        // eslint-disable-next-line unicorn/no-array-sort -- the TypeScript lib target (ES2022) has no toSorted; `filter` made a new array
        .sort((left, right) => (left.page.finalUrl < right.page.finalUrl ? -1 : Number(left.page.finalUrl > right.page.finalUrl)));
    const [first] = found;

    return first === undefined ? undefined : { count: found.length, product: headingOf(first).shown, url: first.page.finalUrl };
};

/** The first product page, by address, of an electrical or electronic device, and how many there are. */
const deviceProducts = (site: ShopSite): GoodsMatch | undefined => productsWhere(site, isDevice);

/** The first product page, by address, of a tobacco or nicotine product, and how many there are. */
const nicotineProducts = (site: ShopSite): GoodsMatch | undefined => productsWhere(site, isNicotine);

export type { GoodsMatch };
export { ACCESSORIES, deviceProducts, isDeviceWord, nicotineProducts, wordsOf };
