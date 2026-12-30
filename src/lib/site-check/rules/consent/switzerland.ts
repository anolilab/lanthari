import { classifyBannerButton } from "@/lib/site-check/consent/labels";
import { isConsentToolName } from "@/lib/site-check/data/consent-tool-storage";
import { truncateQuote } from "@/lib/site-check/message";
import pageText from "@/lib/site-check/rules/consent/page-text";
import { isOtherLanguage } from "@/lib/site-check/rules/legal/shared";
import {
    cookiesOf,
    expiryOf,
    inPhase,
    isIdShaped,
    requestsOf,
    startPageText,
    storageOf,
    thirdPartyHosts,
    uniqueBy,
} from "@/lib/site-check/rules/consent/shared";
import type { CapturedCookie, ConsentCapture } from "@/lib/site-check/snapshot";
import { lookupHost } from "@/lib/site-check/vendors/registry";

/**
 * What the Swiss consent rules (`onlyIn: ["ch"]`) have in common: what counts as processing that is not needed, and what counts as an information
 * text and a way to refuse. They run on the same capture as the German rules and read what the browser measured before any click, but they do not
 * ask for prior consent: FMG Art. 45c asks that users be informed about the processing and its purpose and be told that they can refuse it
 * (`rules/legal/sources.ts`). The sources and the sentences of the texts are there too.
 *
 * "Not needed" is decided with what the code base already has and nothing more: the consent tool's own entries, the storage a framework writes for
 * the page to work, and the cookies and hosts of consent and security services (the table of known services) are left out, and so are a site's own session cookies and storage entries that hold no identifier.
 * Everything else counts, so a site is never measured against a table of "necessary" cookies that was not read for this purpose. The texts name what
 * was left out. The information text is searched for on the start page only: a notice elsewhere (the privacy policy) was not read, and the texts say so.
 */

/** A word that names what is stored or tracked, as a prefix at a word boundary. */
const SUBJECT = /(?<![\p{L}\p{N}])(?:cookie|tracking|ähnliche technologien|lokale[rn]? speicher|local storage|pixel)/giu;
/** A word that names what it is for. */
const PURPOSE = /(?<![\p{L}\p{N}])(?:zweck|statistik|analyse|reichweite|marketing|werbung|personalisier|verbessern|optimier|komfort|funktionalität)/iu;
/** A word that tells a visitor they can refuse. */
const REFUSAL = /(?<![\p{L}\p{N}])(?:ablehn|widersprech|widerspruch|opt-?out|nicht zustimmen|verweiger|deaktivier|nicht einverstanden)/iu;

const HTML_LANG = /<html[^>]*\blang\s*=\s*["']?([A-Za-z-]+)/i;

/** How far from a word about cookies the words about a purpose or a refusal are searched, in characters. */
const NEAR = 300;

/** What the browser stored or contacted before any click that is not left out: the first few names, and how many. */
interface Processing {
    count: number;
    examples: string;
}

/** A host of a consent or a security service, from the table of known services (`vendors/registry.ts`). A leading dot of a cookie domain is not part of the host. */
const isConsentOrSecurityHost = (host: string): boolean => {
    const role = lookupHost(host)?.role;

    return role === "consent" || role === "security";
};

/** A first-party cookie that ends with the visit and holds no identifier: a session cookie of the site itself, which tracks no one. */
const isOwnSessionEntry = (cookie: CapturedCookie): boolean => cookie.party === "first" && expiryOf(cookie) === "session" && !isIdShaped(cookie.value);

/** The cookies, storage entries and third-party hosts of the first load before any click, without what is left out. Empty names are none. */
const processingBeforeChoice = (capture: ConsentCapture): Processing => {
    const cookies = uniqueBy(cookiesOf(capture, "none", "first-load"), (cookie) => `${cookie.domain}|${cookie.name}`)
        .filter(
            (cookie) =>
                !cookie.belongsToConsentTool &&
                !isConsentToolName(cookie.name) &&
                !isConsentOrSecurityHost(cookie.domain.replace(/^\./, "")) &&
                !isOwnSessionEntry(cookie),
        )
        .map((cookie) => cookie.name);
    const entries = uniqueBy(storageOf(capture, "none", "first-load"), (entry) => `${entry.kind}|${entry.key}`)
        .filter((entry) => !entry.belongsToConsentTool && !isConsentToolName(entry.key) && isIdShaped(entry.value))
        .map((entry) => entry.key);
    const hosts = thirdPartyHosts(requestsOf(capture, "none", "first-load")).filter((host) => !isConsentOrSecurityHost(host));
    const all = [...cookies, ...entries, ...hosts];

    return { count: all.length, examples: truncateQuote(all.slice(0, 3).join(", ")) };
};

/** True when a text about cookies has the words of `pattern` within `NEAR` characters of it: a mention far from any cookie is not an information text. */
const hasNear = (text: string, pattern: RegExp): boolean =>
    [...text.matchAll(SUBJECT)].some((match) => pattern.test(text.slice(Math.max(0, match.index - NEAR), match.index + NEAR)));

/** The text the start page shows before any click: its visible text, its links and its buttons. */
const textBeforeChoice = (capture: ConsentCapture): { buttons: string[]; text: string } => {
    return {
        buttons: inPhase(capture, "none", "first-load").flatMap((snapshot) => snapshot.buttons.map((button) => button.text)),
        text: startPageText(capture),
    };
};

/** Whether the start page says that something is stored or tracked and what it is for, and whether it tells visitors that they can refuse. */
const informationAndRefusal = (capture: ConsentCapture): { hasInformation: boolean; hasRefusal: boolean } => {
    const { buttons, text } = textBeforeChoice(capture);

    return {
        hasInformation: hasNear(text, PURPOSE),
        hasRefusal: buttons.some((label) => classifyBannerButton(label) === "reject") || hasNear(text, REFUSAL),
    };
};

/** True when the start page is written in a language the word lists do not cover: they are German. A page that says nothing about its language is read by its words. */
const isOtherLanguageStart = (capture: ConsentCapture): boolean => {
    const html = inPhase(capture, "none", "first-load")[0]?.html ?? "";
    const lang = HTML_LANG.exec(html)?.[1];

    return isOtherLanguage(lang, pageText(html));
};

export type { Processing };
export { informationAndRefusal, isOtherLanguageStart, processingBeforeChoice };
