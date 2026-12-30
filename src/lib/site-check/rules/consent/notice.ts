import { READ_ON_GOOGLE } from "@/lib/site-check/rules/consent/google-basis";
import type { Locale } from "@/lib/site-check/types";

/** Texts that say how far the consent results reach. Text only, so the report can show them without loading the rules. */

/** The day the guidance and the statutes of the consent rules were read. */
const READ_ON = "2026-11-27";

/** The guidance the rule set follows. Read it from `notes/law-sources/consent-privacy.md`; do not change it without re-reading. */
const GUIDANCE = "Orientierungshilfe Digitale Dienste, Version 1.2 (Stand November 2024)";

/** A source the consent rules rest on, with the day it was read. Add a source here when a consent rule gets one that is not listed. */
interface ConsentSource {
    name: Record<Locale, string>;
    readOn: string;
}

const CONSENT_SOURCES: ReadonlyArray<ConsentSource> = [
    {
        name: {
            de: `${GUIDANCE} der Datenschutzkonferenz`,
            en: `the German Data Protection Conference's ${GUIDANCE}`,
        },
        readOn: READ_ON,
    },
    {
        name: {
            de: "Googles Dokumentation zum Einwilligungsmodus",
            en: "Google's documentation on consent mode",
        },
        readOn: READ_ON_GOOGLE,
    },
];

/**
 * The header line of the rule set: the date is the newest read date of the sources, and each source is listed with its own
 * date. A rule that rests on a newer source moves the date; the header never says more than the sources were read.
 */
const consentRulesHeader = (sources: ReadonlyArray<ConsentSource>, locale: Locale): string => {
    let newest = "";

    for (const { readOn } of sources) {
        if (readOn > newest) {
            newest = readOn;
        }
    }

    const listed = sources.map((source) => `${source.name[locale]} (${locale === "de" ? "gelesen am" : "read on"} ${source.readOn})`).join("; ");

    return locale === "de" ? `Regeln mit Stand ${newest}. Grundlagen: ${listed}.` : `Rules as of ${newest}. Based on: ${listed}.`;
};

/** The header line of the rule set, shown above the consent findings. */
const CONSENT_RULES_HEADER: Record<Locale, string> = {
    de: consentRulesHeader(CONSENT_SOURCES, "de"),
    en: consentRulesHeader(CONSENT_SOURCES, "en"),
};

/** The note on the Digital Omnibus: the checks do not apply it. */
const CONSENT_RULES_NOTE: Record<Locale, string> = {
    de: "Der Digital Omnibus ist ein Vorschlag der EU und noch kein geltendes Recht. Die Regeln wenden ihn nicht an.",
    en: "The Digital Omnibus is a proposal of the EU and not yet in force. The rules do not apply it.",
};

export type { ConsentSource };
export { CONSENT_RULES_HEADER, CONSENT_RULES_NOTE, CONSENT_SOURCES, consentRulesHeader, GUIDANCE, READ_ON };
