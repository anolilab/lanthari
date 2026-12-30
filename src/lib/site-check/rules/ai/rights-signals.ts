import type { HttpScan } from "@/lib/site-check/http-types";
import { signalsOf } from "@/lib/site-check/rules/ai/rights";
import { entryOf, ownGapOf } from "@/lib/site-check/rules/ai/shared";
import { AIPREF_ATTACH, BGH_REFERRAL, CONTENT_SIGNALS, TDMREP } from "@/lib/site-check/rules/ai/sources";
import { notTestedResult } from "@/lib/site-check/scan/scan";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * Information: which explicit signals about the use of the site's content for AI training exist (`rules/ai/rights.ts`): the Content-Signal and Content-Usage lines of the robots.txt, the
 * Content-Usage and tdm-reservation headers of the start page, the tdm-reservation meta tag and the file tdmrep.json, and the training crawlers a robots.txt closes by name. A missing signal is
 * no statement and no finding. The rule says nothing about whether a reservation is valid in law: that depends on the country and is open (the Bundesgerichtshof asked the Court of Justice on
 * 17 December 2026 what machine-readable means). The row "not tested" of the reservation file is this rule's; `ai-rights-contradiction` is silent then.
 */

const NONE = "–";

const rightsSignals: RuleDefinition<HttpScan> = {
    basis: [CONTENT_SIGNALS, AIPREF_ATTACH, TDMREP, BGH_REFERRAL],
    evaluate: (scan): RuleResult[] => {
        const read = entryOf(scan, "tdmrep", false);

        // No probe or a probe that did not run: the row of `ai-llms-txt` says it. A reservation file that could not be judged gets a row here, and nothing is judged on half the facts.
        if (read === undefined || "gap" in read || read.entry === undefined) {
            return [];
        }

        const gap = ownGapOf(scan, "tdmrep");

        if (gap !== undefined) {
            return [gap];
        }

        const result = signalsOf(scan);

        if (result.state === "unreadable") {
            return [notTestedResult([result.page], result.reason)];
        }

        const { blocked, found } = result.signals;

        return [
            {
                severity: "ok",
                state: "ok",
                values: { blocked: blocked.length === 0 ? NONE : blocked.join(", "), signals: found.length === 0 ? NONE : [...new Set(found)].join(", ") },
            },
        ];
    },
    group: "ai",
    id: "ai-rights-signals",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Ausdrücklich gefunden wurden diese Angaben zur Nutzung der Inhalte für das Training von KI: {signals}. Training-Crawler, die die robots.txt namentlich sperrt: {blocked}. Ein Strich heißt, dass es nichts davon gibt. Eine fehlende Angabe ist keine Aussage, und dass die robots.txt Crawler nicht sperrt, ist auch keine. Ob ein Vorbehalt rechtlich wirksam ist, sagt die Prüfung nicht. Das hängt vom Recht des Landes ab und ist offen, der Bundesgerichtshof hat dem Gerichtshof der Europäischen Union am 17. Dezember 2026 die Frage vorgelegt, was maschinenlesbar heißt (I ZR 281/25).",
            recommendation:
                "Nichts zu tun. Wer die Nutzung seiner Inhalte für KI-Training vorbehalten oder erlauben will, entscheidet das selbst, am besten mit rechtlicher Beratung, und gibt es an einer Stelle an, die Maschinen lesen, und nicht an mehreren, die sich widersprechen.",
            title: "Angaben zur Nutzung der Inhalte für KI-Training",
        },
        en: {
            observation:
                "These explicit statements about the use of the content for training AI were found: {signals}. Training crawlers that the robots.txt closes by name: {blocked}. A dash means there is none of it. A missing statement says nothing, and neither does a robots.txt that does not block crawlers. Whether a reservation is valid in law is not something this check says. It depends on the law of the country and is open: on 17 December 2026 the Bundesgerichtshof asked the Court of Justice of the European Union what machine-readable means (I ZR 281/25).",
            recommendation:
                "Nothing to do. Whether to reserve or allow the use of the content for AI training is the owner's decision, best taken with legal advice, and it is stated in one place that machines read and not in several that contradict each other.",
            title: "Statements about the use of the content for AI training",
        },
    },
    needsLegalReview: true,
    severity: "ok",
    stepKey: "ai-rights",
};

export default rightsSignals;
