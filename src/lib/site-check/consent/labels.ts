import type { ButtonRegexClassification } from "@duckduckgo/autoconsent/heuristics";
import { classifyButtonTextRegex } from "@duckduckgo/autoconsent/heuristics";

/**
 * What a banner button does for the visitor. `other` covers links to the policy, acknowledge-only buttons ("OK") and
 * buttons that save a selection: none of them is an accept or a reject by itself.
 */
type BannerButtonKind = "accept" | "other" | "reject" | "settings";

/**
 * The maintained classifier covers English and most German labels. The rules below fix what it gets wrong for German
 * banners, in three places. Overrides run before it: a button that offers settings and rejecting at once, and buttons
 * that save a selection, which it calls a reject and an accept. Its answer is taken as it is, with an acknowledge-only
 * button reported as `other`. Fallbacks run only when it found nothing: German negations ("Nicht akzeptieren"), accept
 * phrases with a tail ("Akzeptieren und weiter"), and settings labels it does not know.
 *
 * The patterns are anchored instead of using `\b`: without the `u` flag `\b` treats an umlaut as a word edge. Labels are
 * normalised first, so a pattern sees lower case and single spaces.
 */

const PACKAGE_KINDS = {
    accept: "accept",
    acknowledge: "other",
    other: "other",
    reject: "reject",
    settings: "settings",
} satisfies Record<ButtonRegexClassification, BannerButtonKind>;

const JOINER = / (?:oder|und|or|and) |[&/]/u;
const SETTINGS_WORD =
    /einstellung|anpassen|verwalten|konfigurieren|optionen|präferenzen|settings|customi[sz]e|manage|preferences|options|configure|personali[sz]e/u;
const REJECT_WORD = /ablehn|verweiger|reject|decline|deny|refuse/u;
const SAVE_WORD = /speicher|bestätig|übernehm|save|confirm|apply/u;

/** Buttons that store or accept the visitor's current selection, which may be all off. */
const SELECTION_PATTERNS: ReadonlyArray<RegExp> = [
    /^(?:meine )?[\p{L}-]*(?:auswahl|einstellungen|präferenzen) (?:speichern|bestätigen|übernehmen)$/u,
    /^(?:ausgewählte(?: cookies)?|auswahl) (?:akzeptieren|erlauben|zulassen|annehmen)$/u,
    /^alles? auswählen$/u,
    /^(?:save|accept|confirm|apply) (?:my |the )?(?:cookie )?(?:choices|selection|selected|settings|preferences)$/u,
];

const GERMAN_REJECT_PATTERNS: ReadonlyArray<RegExp> = [
    /^nein(?:,? danke)?$/u,
    /^(?:cookies )?nicht (?:akzeptieren|zustimmen)$/u,
    /^ich stimme nicht zu$/u,
    /^keine akzeptieren$/u,
];

const GERMAN_ACCEPT_PATTERNS: ReadonlyArray<RegExp> = [
    /^ja$/u,
    /^ja, (?:ich stimme zu|alle akzeptieren|ich akzeptiere)$/u,
    /^(?:alle )?(?:cookies und dienste |cookies |dienste |tracking )?(?:akzeptieren|zustimmen)$/u,
    /^(?:alle akzeptieren|akzeptieren|zustimmen) (?:und|&) .+$/u,
];

const GERMAN_SETTINGS_PATTERNS: ReadonlyArray<RegExp> = [/einstellung/u, /^weitere optionen$/u];

const hasMatch = (patterns: ReadonlyArray<RegExp>, text: string): boolean => patterns.some((pattern) => pattern.test(text));

const WORD_CHARACTER = /[\p{L}\p{N}]/u;

const isWordCharacter = (character: string): boolean => WORD_CHARACTER.test(character);

/** Lower case, single spaces, and no decoration such as arrows, ticks or quotes around the label. */
const normalise = (text: string): string => {
    const spaced = text.normalize("NFKC").toLowerCase().replaceAll(/\s+/gu, " ");
    let start = 0;
    let end = spaced.length;

    while (start < end && !isWordCharacter(spaced.charAt(start))) {
        start += 1;
    }

    while (end > start && !isWordCharacter(spaced.charAt(end - 1))) {
        end -= 1;
    }

    return spaced.slice(start, end);
};

const isSettingsPart = (part: string): boolean => SETTINGS_WORD.test(part) && !REJECT_WORD.test(part) && !SAVE_WORD.test(part);

const isRejectPart = (part: string): boolean => REJECT_WORD.test(part) && !SETTINGS_WORD.test(part);

/**
 * A button that offers settings and rejecting at once, such as "Einstellungen oder Ablehnen", opens a layer first, so it
 * counts as settings and not as a reject.
 */
const isSettingsAndReject = (text: string): boolean => {
    const parts = text.split(JOINER).map((part) => part.trim());

    if (parts.length !== 2) {
        return false;
    }

    const [first = "", second = ""] = parts;

    return (isSettingsPart(first) && isRejectPart(second)) || (isRejectPart(first) && isSettingsPart(second));
};

const classifyBannerButton = (text: string): BannerButtonKind => {
    const normalised = normalise(text);

    if (normalised === "" || hasMatch(SELECTION_PATTERNS, normalised)) {
        return "other";
    }

    if (isSettingsAndReject(normalised)) {
        return "settings";
    }

    const packageKind = PACKAGE_KINDS[classifyButtonTextRegex(text)];

    if (packageKind !== "other") {
        return packageKind;
    }

    if (hasMatch(GERMAN_REJECT_PATTERNS, normalised)) {
        return "reject";
    }

    if (hasMatch(GERMAN_ACCEPT_PATTERNS, normalised)) {
        return "accept";
    }

    if (hasMatch(GERMAN_SETTINGS_PATTERNS, normalised)) {
        return "settings";
    }

    return "other";
};

export type { BannerButtonKind };
export { classifyBannerButton };
