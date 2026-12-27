import type { LegalInput } from "@/lib/site-check/legal/input";
import { affiliateLink, hasAdvertisingLabel } from "@/lib/site-check/legal/keywords";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { DDG_6 } from "@/lib/site-check/rules/legal/sources";
import { checkPages, hostWithoutWwwOfUrl, startPage } from "@/lib/site-check/scan/scan";
import type { RuleDefinition } from "@/lib/site-check/types";

const affiliateLabelMissingRule: RuleDefinition<LegalInput> = {
    basis: [DDG_6],
    evaluate: (input) => {
        const site = hostWithoutWwwOfUrl(startPage(input.http)?.finalUrl ?? input.http.origin);

        return checkPages(input.http, (page, parsed) => {
            const quote = affiliateLink(parsed, site);

            return quote !== undefined && !hasAdvertisingLabel(parsed.text) ? { quote, url: page.finalUrl } : undefined;
        });
    },
    fix: {
        change: {
            de: "Auf der Seite mit den Partnerlinks einen sichtbaren Hinweis auf Werbung ergänzen, zum Beispiel „Werbung“ oder „Affiliate-Link“, nahe an den Links oder am Seitenanfang. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "On the page with the partner links, add a visible notice of advertising, for example “Advertisement” or “Affiliate link”, near the links or at the top of the page. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "content",
        requiresHumanReview: true,
        verify: {
            de: "Der sichtbare Text der Seite enthält ein Wort wie Werbung, Anzeige oder Affiliate bei den Partnerlinks.",
            en: "The visible text of the page contains a word such as advertisement, advertising or affiliate at the partner links.",
        },
    },
    group: "legal-pages",
    id: "legal-affiliate-label-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf `{url}` steht ein Link zu einer anderen Seite mit einer Partnerkennung, zum Beispiel `{quote}`, aber kein Wort wie Anzeige, Werbung oder Affiliate auf der Seite. DDG § 6 Abs. 1 Nr. 1 verlangt, dass kommerzielle Kommunikation klar als solche zu erkennen ist.",
            recommendation: [
                "Prüfen, ob es sich um Werbung handelt, und sie dann sichtbar kennzeichnen. Die Prüfung erkennt Partnerlinks nur an Parametern in der Adresse.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Links mit Partnerkennung ohne Hinweis auf Werbung",
        },
        en: {
            observation:
                "`{url}` has a link to another site with a partner identifier, for example `{quote}`, but no word such as advertisement, advertising or affiliate on the page. DDG § 6(1) no. 1 asks that commercial communication is clearly recognisable as such.",
            recommendation: [
                "Check whether it is advertising and label it visibly if so. The check recognises partner links by parameters in the address only.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "Links with a partner identifier and no notice of advertising",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "legal-advertising",
};

export default affiliateLabelMissingRule;
