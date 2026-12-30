import type { AccessibilityScan } from "@/lib/site-check/a11y/types";
import { INFORMATION_BASIS } from "@/lib/site-check/rules/a11y/shared";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * A01, part 2: the page or terms section that holds the accessibility information does not name a market-surveillance
 * authority (BFSG Anlage 3 Nr. 1 d). Found by a word search for "Marktüberwachung" and "market surveillance", so a
 * miss is worded as not found by text search. A page that was not read or was cut at the size limit is not tested.
 */

const a11yInfoPageAuthority: RuleDefinition<AccessibilityScan> = {
    basis: [INFORMATION_BASIS],
    evaluate: ({ information }): RuleResult[] => {
        if (information.kind === "none" || information.url === undefined) {
            return [];
        }

        if (information.authorityNamed === undefined || (!information.authorityNamed && information.truncated)) {
            return [{ state: "not-tested", values: { count: 1, reason: information.truncated ? "truncated" : "page-not-read", url: information.url } }];
        }

        return information.authorityNamed ? [] : [{ state: "not-found-by-text-search", values: { url: information.url } }];
    },
    fix: {
        change: {
            de: "Im Seitentext der Informationen zur Barrierefreiheit die zuständige Marktüberwachungsbehörde nennen. Entscheiden und freigeben muss das eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Name the responsible market-surveillance authority in the page text of the accessibility information. A lawyer decides and approves it. A draft can be written before that.",
        },
        location: "legal",
        requiresHumanReview: true,
        verify: {
            de: "Der Text der Seite enthält das Wort Marktüberwachung und den Namen der Behörde.",
            en: "The text of the page contains the word market surveillance and the name of the authority.",
        },
    },
    group: "accessibility",
    id: "a11y-info-page-authority",
    kind: "heuristic",
    messages: {
        de: {
            observation: "Auf `{url}` kommt das Wort Marktüberwachung per Textsuche nicht vor.",
            recommendation: "Die zuständige Marktüberwachungsbehörde in den Informationen zur Barrierefreiheit nennen.",
            title: "Die Informationen zur Barrierefreiheit erwähnen keine Marktüberwachung",
        },
        en: {
            observation: "By text search, the words market surveillance do not appear on `{url}`.",
            recommendation: "Name the responsible market-surveillance authority in the accessibility information.",
            title: "The accessibility information does not mention market surveillance",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "a11y-information-page",
};

export default a11yInfoPageAuthority;
