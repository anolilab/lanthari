import type { LegalInput } from "@/lib/site-check/legal/input";
import { ttdsgQuote } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { found, onPage } from "@/lib/site-check/rules/legal/shared";
import { TTDSG_RENAMED } from "@/lib/site-check/rules/legal/sources";
import type { RuleDefinition } from "@/lib/site-check/types";

const privacyTtdsgReferenceRule: RuleDefinition<LegalInput> = {
    basis: [TTDSG_RENAMED],
    evaluate: (input) =>
        onPage(input, "privacy", (page) => {
            const quote = ttdsgQuote(page.text);

            return quote === undefined ? undefined : found({ quote, url: page.url });
        }),
    fix: {
        change: {
            de: "In der Datenschutzerklärung TTDSG durch TDDDG ersetzen und den ausgeschriebenen Namen durch Telekommunikation-Digitale-Dienste-Datenschutz-Gesetz. Die Paragrafen bleiben stehen, § 25 hat seine Nummer behalten.",
            en: "In the privacy policy, replace TTDSG with TDDDG and the full name with Telekommunikation-Digitale-Dienste-Datenschutz-Gesetz. Leave the section numbers as they are, § 25 kept its number.",
        },
        location: "legal",
        verify: {
            de: "Die Datenschutzerklärung nennt das TTDSG nicht mehr, oder nur noch direkt neben dem neuen Namen TDDDG.",
            en: "The privacy policy no longer names the TTDSG, or only right beside the new name TDDDG.",
        },
    },
    group: "legal-pages",
    id: "legal-privacy-ttdsg-reference",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Auf `{url}` steht der alte Name TTDSG, zum Beispiel in „{quote}“. Das Gesetz heißt seit dem 14. Mai 2024 Telekommunikation-Digitale-Dienste-Datenschutz-Gesetz, kurz TDDDG. § 25 zu Cookies und ähnlichen Techniken hat seine Nummer behalten.",
            recommendation: ["Den Namen auf TDDDG umstellen.", KEYWORD_CHECK_SENTENCE.de].join(" "),
            title: "Die Datenschutzerklärung nennt noch das TTDSG",
        },
        en: {
            observation:
                "`{url}` uses the old name TTDSG, for example in “{quote}”. Since 14 May 2024 the law has been called Telekommunikation-Digitale-Dienste-Datenschutz-Gesetz, TDDDG for short. § 25 on cookies and similar techniques kept its number.",
            recommendation: ["Change the name to TDDDG.", KEYWORD_CHECK_SENTENCE.en].join(" "),
            title: "The privacy policy still names the TTDSG",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "legal-privacy",
};

export default privacyTtdsgReferenceRule;
