import type { PageResponse } from "@/lib/site-check/http-types";
import type { LegalInput } from "@/lib/site-check/legal/input";
import { judgedPages, legalPageOf, scriptElements } from "@/lib/site-check/rules/legal/shared";
import type { FormControl, ParsedForm } from "@/lib/site-check/scan/forms";
import { formsOfPage } from "@/lib/site-check/scan/forms";
import { parsedBody } from "@/lib/site-check/scan/html";
import { startPage, urlKey } from "@/lib/site-check/scan/scan";
import { fold, labelKey } from "@/lib/site-check/shop/text";

/**
 * The forms of the pages that were read, sorted into the ones that collect personal data and the ones that do not, and whether a
 * note about the privacy policy stands in the form or beside it. Both form rules read this module (`form-privacy-notice-missing`,
 * `newsletter-double-opt-in-question`).
 *
 * A form collects personal data for these rules when it has an e-mail field, a field for a name or a free-text area a person can
 * fill in. A form with a password field (a login, a registration, a reset) is left out, as are a search, a checkout or payment form
 * and a reset of a password: they are another kind of form, and a registration is judged with the privacy policy, not here. A sign-in
 * is a form that has an e-mail field and nothing else a person fills in, whose button says only "Anmelden" (or names a login) and
 * that never mentions a newsletter; it is left out as well. A form that asks for more is a sign-up for something and is judged.
 *
 * A note counts when it is inside the form, or near it (`scan/forms.ts`): a link in the footer of the page does not count, unless the
 * form is in the footer itself.
 *
 * What cannot be read is not called absent: a form that a form service builds or shows in a frame, a shadow root with a form, a form or
 * a page that reached a read limit, and a page a script builds with no form on the site at all.
 */

type FormKind = "contact" | "newsletter";

type FieldKind = "email" | "name" | "textarea";

/** The hosts of services that show a sign-up for a newsletter: their form is built in the browser by their script or shown in their frame. */
const NEWSLETTER_SERVICE_HOSTS: ReadonlyArray<string> = [
    "chimpstatic.com",
    "cleverreach.com",
    "convertkit.com",
    "getresponse.com",
    "list-manage.com",
    "mailerlite.com",
    "sibforms.com",
];

/** The hosts of services whose form is built in the browser by their script or shown in their frame: the page source holds no form to read. */
const FORM_SERVICE_HOSTS: ReadonlyArray<string> = [
    ...NEWSLETTER_SERVICE_HOSTS,
    "airtable.com",
    "forms.gle",
    "forms.office.com",
    "hsforms.com",
    "hsforms.net",
    "jotform.com",
    "tally.so",
    "typeform.com",
];

const escapeHost = (host: string): string => host.replaceAll(".", String.raw`\.`);

/** A service's host in a script, with no letter, digit or hyphen on either side: `digitally.social` is not `tally.so`. */
const hostsIn = (hosts: ReadonlyArray<string>): RegExp => new RegExp(`(?<![a-z0-9-])(?:${hosts.map((host) => escapeHost(host)).join("|")})(?![a-z0-9-])`, "i");

const FORM_SERVICE_IN_SCRIPT = hostsIn(FORM_SERVICE_HOSTS);
const NEWSLETTER_SERVICE_IN_SCRIPT = hostsIn(NEWSLETTER_SERVICE_HOSTS);

/** An address in a frame that names a form by a word in its path. */
const FRAME_FORM_PATH = /formular|newsletter|anmeldung/i;

const PRIVACY_WORDS = /datenschutz|privacy|data protection|privatsphare|dsgvo|gdpr/;
/**
 * What a text beside a form must say to count as its note. The bare word is enough inside the form, but beside it it is also in
 * "Datenschutz-Einstellungen", "DSGVO-konform gehostet" and the title of an article, which are no note to this form. Beside the form a note
 * is the name of the notice (`NOTICE_NAME`), the word "Datenschutz" as a link of its own (`NOTICE_LINK_TEXT`), or a short sentence that
 * says it of the form's data (`DATA_CUE`) and is not about a cookie banner's settings (`NOT_A_NOTICE`).
 */
const NOTICE_NAME =
    /datenschutzerkl|datenschutzhinweis|datenschutzbestimmung|datenschutzinformation|datenschutzbelehrung|(?:hinweise?|informationen?|infos?) (?:zum|zur|uber den) datenschutz|privacy (?:policy|notice|statement|information)/;
const NOTICE_LINK_TEXT = /^(?:datenschutz|privacy|privacy policy)$/;
const NOT_A_NOTICE = /cookie|einstellung|konform|setting|preference/;
const DATA_CUE =
    /absend|abschick|senden|eingeb|(?:ihre|deine|ihrer|deiner) (?:daten|angaben)|einwillig|zustimm|akzeptier|gelesen|verarbeit|your (?:data|details)|submitting/;
const MAX_NOTICE_SENTENCE = 200;
const NEWSLETTER_WORDS = /newsletter|rundbrief|mailingliste|e-?mail-?liste|abonnier|subscribe/;
/** A word of its own: `jobsuche` and `besucherformular` are not a search. */
const SEARCH_WORDS = /(?<![\p{L}\p{N}])(?:search|searchform|suche|suchen|suchformular)(?![\p{L}\p{N}])/u;
const CHECKOUT_WORDS = /checkout|warenkorb|basket|\bcart\b|payment|bezahl|\bkasse|\border\b|bestell|coupon|gutschein|voucher|rabatt/;
const RESET_WORDS = /reset|forgot|lost-?password|passwort|password|recover|vergessen/;
const LOGIN_WORDS = /login|signin|sign-in|\bauth\b/;
const LOGIN_BUTTON = /^(?:anmelden|einloggen|login|log in|sign in|signin|zum konto)$/;
/** A card or a billing or shipping address: a checkout. A single address field (`postal-code`) is also in a request for an offer. */
const CARD_OR_BILLING = /(?:^|\s)(?:cc-|billing|shipping)/;
const NAME_AUTOCOMPLETE = new Set(["additional-name", "family-name", "given-name", "name", "nickname"]);
const NAME_WORD = /(?<![\p{L}\p{N}])(?:(?:first|last|full|family|given|sur|your|vor|nach)[\s_.[\]-]*)?name(?![\p{L}\p{N}])|vorname|nachname|fullname/u;
const NOT_A_PERSON_NAME = /(?:company|firma|product|produkt|domain|file|user|display|business|organi[sz]ation|shop|team|project|brand)[\s_.[\]-]*name/u;
const EMAIL_HINT = /e-?mail|(?:^|[\s_-])mail(?:$|[\s_-])/;
/** The controls of a sign-in besides the e-mail field: nothing a person types. */
const INERT_TYPES = new Set(["checkbox", "hidden", "radio"]);

const fieldKindOf = (control: FormControl): FieldKind | undefined => {
    if (control.type === "textarea") {
        return "textarea";
    }

    if (control.type === "email" || control.autocomplete === "email" || (control.type === "text" && EMAIL_HINT.test(control.hint))) {
        return "email";
    }

    if (control.type === "text" && (NAME_AUTOCOMPLETE.has(control.autocomplete) || (NAME_WORD.test(control.hint) && !NOT_A_PERSON_NAME.test(control.hint)))) {
        return "name";
    }

    return undefined;
};

const FIELD_ORDER: ReadonlyArray<FieldKind> = ["email", "name", "textarea"];

/** The kinds of field the form collects, in a fixed order. */
const fieldKinds = (form: ParsedForm): FieldKind[] => {
    const kinds = new Set(form.controls.map((control) => fieldKindOf(control)));

    return FIELD_ORDER.filter((kind) => kinds.has(kind));
};

const everyText = (form: ParsedForm): string =>
    fold([form.traits, form.action, form.text, ...form.buttons, ...form.controls.map((control) => control.hint)].join(" "));

/** A sign-in: an e-mail field and nothing else a person fills in, and a login's name or button. */
const isSignIn = (form: ParsedForm): boolean =>
    form.controls.every((control) => INERT_TYPES.has(control.type) || fieldKindOf(control) === "email") &&
    (form.buttons.some((button) =>
        LOGIN_BUTTON.test(
            fold(button)
                .replaceAll(/[^\p{L}\p{N} ]+/gu, "")
                .trim(),
        ),
    ) ||
        LOGIN_WORDS.test(fold(form.traits)));

/** The kind of a form that collects personal data, or undefined for a form that is none of the rules' business. */
const kindOf = (form: ParsedForm): FormKind | undefined => {
    const kinds = fieldKinds(form);
    const traits = fold(form.traits);

    if (kinds.length === 0 || form.controls.some((control) => control.type === "password")) {
        return undefined;
    }

    if (form.controls.some((control) => control.type === "search") || SEARCH_WORDS.test(traits)) {
        return undefined;
    }

    if (CHECKOUT_WORDS.test(traits) || form.controls.some((control) => CARD_OR_BILLING.test(control.autocomplete)) || RESET_WORDS.test(traits)) {
        return undefined;
    }

    const isNewsletter = !kinds.includes("textarea") && kinds.includes("email") && NEWSLETTER_WORDS.test(everyText(form));

    if (!isNewsletter && isSignIn(form)) {
        return undefined;
    }

    return isNewsletter ? "newsletter" : "contact";
};

/** The keys of the site's privacy page, to recognise a link to it whatever its text says. */
const privacyKeys = (input: LegalInput): Set<string> => {
    const legal = legalPageOf(input.http, "privacy");

    return new Set(
        [legal === undefined ? undefined : urlKey(legal.url), legal?.page === undefined ? undefined : urlKey(legal.page.finalUrl)].filter(
            (key): key is string => key !== undefined,
        ),
    );
};

const decodeURIComponentSafe = (value: string): string => {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
};

/** An address that is no page: a fragment, a script, or nothing. A button that opens the settings of a banner has one. */
const isNoAddress = (href: string): boolean => href === "" || href.startsWith("#") || href.toLowerCase().startsWith("javascript:");

/** Whether an address is the site's privacy page, or has the word of one in its path or query. */
const isPrivacyAddress = (href: string, page: PageResponse, keys: ReadonlySet<string>): boolean => {
    if (isNoAddress(href)) {
        return false;
    }

    const key = URL.canParse(href, page.finalUrl) ? urlKey(new URL(href, page.finalUrl).href) : undefined;

    return PRIVACY_WORDS.test(fold(decodeURIComponentSafe(href))) || (key !== undefined && keys.has(key));
};

/** Whether a text beside a form names the privacy notice, or says in a short sentence that the form's data is meant by it. */
const isNoticeText = (text: string): boolean => {
    const folded = fold(text);

    return (
        NOTICE_NAME.test(folded) ||
        folded
            .split(/[.!?\n]+/)
            .some(
                (sentence) =>
                    sentence.length <= MAX_NOTICE_SENTENCE && sentence.includes("datenschutz") && DATA_CUE.test(sentence) && !NOT_A_NOTICE.test(sentence),
            )
    );
};

/**
 * Whether the form has a note about the privacy policy. In the form the words count, and so does a link with them in its text or
 * address. Beside the form a note is a link to the privacy page, a link or a text that names the notice, or a short sentence that says
 * "Datenschutz" of the form's data (`isNoticeText`); a link that goes nowhere and has another text is not.
 */
const hasNotice = (form: ParsedForm, page: PageResponse, keys: ReadonlySet<string>): boolean =>
    PRIVACY_WORDS.test(fold(form.text)) ||
    form.anchors.some((anchor) => PRIVACY_WORDS.test(fold(anchor.text)) || isPrivacyAddress(anchor.href, page, keys)) ||
    isNoticeText(form.near.text) ||
    form.near.anchors.some((anchor) => isPrivacyAddress(anchor.href, page, keys) || isNoticeText(anchor.text) || NOTICE_LINK_TEXT.test(labelKey(anchor.text)));

const withoutTrailingSlash = (path: string): string => (path === "/" ? "/" : path.replace(/\/+$/, ""));

/**
 * The path of the form's `action` on its own site, or the whole address for another site; empty for a form with no address, one that is
 * only a fragment or a query (it posts to the page it is on) or one that is no address. The same form has the same name on every page.
 */
const actionOf = (form: ParsedForm, page: PageResponse): string => {
    if (form.action === "" || form.action.startsWith("#") || form.action.startsWith("?") || !URL.canParse(form.action, page.finalUrl)) {
        return "";
    }

    const target = new URL(form.action, page.finalUrl);
    const path = withoutTrailingSlash(target.pathname);

    return target.hostname === new URL(page.finalUrl).hostname ? path : `${target.hostname}${path}`;
};

interface FoundForm {
    fields: FieldKind[];
    hasNotice: boolean;
    /** True when a limit stopped the read of the form or of what is near it. */
    isCut: boolean;
    kind: FormKind;
    /** The form's action on its own site, or `<form>` for a form without an address or one that posts to its own page. Language-neutral: it is a code span of the observation, which names the finding (`report/anchor.ts`). */
    label: string;
    /** The page, as `finalUrl`. */
    page: string;
    /** What the form collects, in HTML terms, for the second code span of the observation: two forms with one address stay two findings. */
    signature: string;
}

/** What the pages that were read hold of forms, and what they do not show. */
interface SiteForms {
    forms: FoundForm[];
    /** The pages with a form or a form list that a read limit cut: what is missing from them is no proof of absence. */
    limited: string[];
    reason: string;
    /** The pages a script probably builds, when the site has no form of these in its source. */
    shells: string[];
    /** The pages that load, build or frame a form that the page source does not hold. */
    unseen: string[];
    /** The pages that do so for a newsletter's sign-up. */
    unseenNewsletter: string[];
    untested: string[];
}

const hostOf = (address: string, base: string): string | undefined => (URL.canParse(address, base) ? new URL(address, base).hostname.toLowerCase() : undefined);

const isService = (host: string, hosts: ReadonlyArray<string>): boolean => hosts.some((service) => host === service || host.endsWith(`.${service}`));

const isFormFrame = (address: string, base: string, hosts: ReadonlyArray<string>, path: RegExp): boolean => {
    const host = hostOf(address, base);

    if (host === undefined) {
        return false;
    }

    const { pathname } = new URL(address, base);

    return isService(host, hosts) || (hosts === FORM_SERVICE_HOSTS && host === "docs.google.com" && pathname.startsWith("/forms")) || path.test(pathname);
};

const isLdJson = (script: string): boolean => script.slice(0, 200).toLowerCase().includes("ld+json");

/** Whether the page loads a form from one of the services, builds one in an inline script or shows one in a frame, or in a shadow root: a form it may hold that the page source does not. */
const hasUnseenForm = (page: PageResponse, kind: "any" | "newsletter"): boolean => {
    const { frames, hasShadowForm } = formsOfPage(page);
    const hosts = kind === "any" ? FORM_SERVICE_HOSTS : NEWSLETTER_SERVICE_HOSTS;
    const inScript = kind === "any" ? FORM_SERVICE_IN_SCRIPT : NEWSLETTER_SERVICE_IN_SCRIPT;
    const framePath = kind === "any" ? FRAME_FORM_PATH : /newsletter/i;

    return (
        (kind === "any" && hasShadowForm) ||
        frames.some((frame) => isFormFrame(frame, page.finalUrl, hosts, framePath)) ||
        parsedBody(page).subresources.some((resource) => resource.kind === "script" && isService(hostOf(resource.url, page.finalUrl) ?? "", hosts)) ||
        scriptElements(page.body).some((script) => !isLdJson(script) && inScript.test(script))
    );
};

/** Every form that collects personal data on a page that was read in full, and what the pages do not show. */
const formsOf = (input: LegalInput): SiteForms => {
    const { pages, reason, untested } = judgedPages(input.http);
    const keys = privacyKeys(input);
    const forms: FoundForm[] = [];
    const limited: string[] = [];
    let isReadable = false;

    for (const page of pages) {
        const read = formsOfPage(page);

        limited.push(...(read.isCut ? [page.finalUrl] : []));

        for (const form of read.forms) {
            const kind = kindOf(form);

            if (kind === undefined) {
                // A form that a limit cut may hold the fields that would make it one of these.
                limited.push(...(form.isCut ? [page.finalUrl] : []));

                continue;
            }

            const fields = fieldKinds(form);

            isReadable = true;
            forms.push({
                fields,
                hasNotice: hasNotice(form, page, keys),
                isCut: form.isCut,
                kind,
                label: actionOf(form, page) || "<form>",
                page: page.finalUrl,
                signature: `${kind === "newsletter" ? "newsletter: " : ""}${fields.join(", ")}`,
            });
        }
    }

    const start = startPage(input.http)?.finalUrl ?? input.http.origin;
    const hosts = input.hosts ?? [];
    // A form service's host that the browser met on the start page counts for the start page, when its source shows no form of it.
    const unseen = [
        ...pages.filter((page) => hasUnseenForm(page, "any")).map((page) => page.finalUrl),
        ...(hosts.some((host) => isService(host, FORM_SERVICE_HOSTS)) ? [start] : []),
    ];
    const unseenNewsletter = [
        ...pages.filter((page) => hasUnseenForm(page, "newsletter")).map((page) => page.finalUrl),
        ...(hosts.some((host) => isService(host, NEWSLETTER_SERVICE_HOSTS)) ? [start] : []),
    ];
    // A page a script builds is told only when no form was read on the whole site: a form of a kind these rules judge.
    const shells = isReadable ? [] : pages.filter((page) => formsOfPage(page).isAppShell).map((page) => page.finalUrl);

    return { forms, limited, reason, shells, unseen, unseenNewsletter, untested };
};

export type { FieldKind, FormKind, FoundForm, SiteForms };
export { formsOf };
