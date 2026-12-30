import type { HttpScan } from "@/lib/site-check/http-types";
import { oppositePairs, signalsOf } from "@/lib/site-check/rules/ai/rights";
import { entryOf } from "@/lib/site-check/rules/ai/shared";
import { AIPREF_ATTACH, BGH_REFERRAL, CONTENT_SIGNALS, TDMREP } from "@/lib/site-check/rules/ai/sources";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * Two explicit statements about the use of the content by machines that point in opposite directions, from different mechanisms: one reads towards permission (`ai-train=yes`, `train-ai=y`,
 * `tdm-reservation: 0`) and one towards a reservation (`ai-train=no`, `train-ai=n`, `tdm-reservation: 1`). The block of a named crawler is no half of a pair: next to a signal for every crawler it is a
 * policy for different audiences. A missing signal, what a robots.txt allows by default and the group for every crawler are no statements (`rules/ai/rights.ts`). Of the TDM reservation only the statement that wins counts (the header over the file, the meta tag over
 * both). The rule says nothing of validity in law, and whether the reservation of the text and data mining exceptions and a ban on training are the same thing is itself part of the open
 * question; the text says the statements read in opposite directions and nothing more.
 */

const rightsContradiction: RuleDefinition<HttpScan> = {
    basis: [CONTENT_SIGNALS, AIPREF_ATTACH, TDMREP, BGH_REFERRAL],
    evaluate: (scan): RuleResult[] => {
        const read = entryOf(scan, "tdmrep", false);

        if (read === undefined || "gap" in read || read.entry === undefined || read.entry.outcome === "not-tested") {
            return [];
        }

        const result = signalsOf(scan);

        // The robots.txt that could not be read is said by `ai-rights-signals`.
        return result.state === "unreadable"
            ? []
            : oppositePairs(result.signals.statements).map(({ allow, deny }): RuleResult => ({
                  state: "found",
                  values: { allow: allow.label, deny: deny.label },
              }));
    },
    fix: {
        change: {
            de: "Die Angabe zur Nutzung der Inhalte durch Maschinen so festlegen, wie die Inhaberin oder der Inhaber der Rechte es will, und sie in allen Dateien gleich ausgeben: die Zeile `Content-Signal` oder `Content-Usage` in der robots.txt, die Header und Meta-Tags `tdm-reservation` und die Sperren einzelner Crawler. Ob und wie ein Vorbehalt rechtlich wirkt, entscheidet eine Anwältin oder ein Anwalt, ein Entwurf ist vorher möglich.",
            en: "Decide the statement about the use of the content by machines as the holder of the rights wants it, and output it the same everywhere: the `Content-Signal` or `Content-Usage` line in the robots.txt, the `tdm-reservation` headers and meta tags, and the blocks of single crawlers. Whether and how a reservation works in law is for a lawyer to decide. A draft can be written before that.",
        },
        examples: [
            {
                code: "User-agent: *\nContent-Signal: ai-train=no, search=yes\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /",
                language: "text",
                note: { de: "Beispiel, in dem Signal und Sperre dasselbe sagen.", en: "An example in which the signal and the block say the same." },
            },
        ],
        location: "server",
        requiresHumanReview: true,
        verify: {
            de: "Die robots.txt, die Antwort-Header der Startseite und die Datei /.well-known/tdmrep.json sagen zum KI-Training dasselbe oder nichts.",
            en: "The robots.txt, the response headers of the start page and the file /.well-known/tdmrep.json say the same about AI training, or nothing.",
        },
    },
    group: "ai",
    id: "ai-rights-contradiction",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Zwei ausdrückliche Angaben zur Nutzung der Inhalte durch Maschinen zeigen in verschiedene Richtungen. Eine geht in Richtung Erlaubnis: `{allow}`. Eine andere geht in Richtung Vorbehalt: `{deny}`. Die Prüfung sagt nicht, welche gilt, ob beide dasselbe meinen, etwa ob ein Vorbehalt für Text und Data Mining auch das Training von KI erfasst, und ob ein Vorbehalt rechtlich wirksam ist. Das hängt vom Recht des Landes ab und ist offen, der Bundesgerichtshof hat dem Gerichtshof der Europäischen Union am 17. Dezember 2026 die Frage vorgelegt, was maschinenlesbar heißt (I ZR 281/25).",
            recommendation:
                "Festlegen, was gelten soll, und die Angaben danach gleich ausgeben, damit Maschinen nicht raten müssen. Die Entscheidung über Wirkung und Wortlaut eines Vorbehalts gehört in rechtliche Beratung.",
            title: "Angaben zur Nutzung durch Maschinen widersprechen sich",
        },
        en: {
            observation:
                "Two explicit statements about the use of the content by machines point in different directions. One points towards permission: `{allow}`. Another points towards a reservation: `{deny}`. The check does not say which one counts, whether both mean the same thing, for example whether a reservation for text and data mining also covers training AI, or whether a reservation is valid in law. That depends on the law of the country and is open: on 17 December 2026 the Bundesgerichtshof asked the Court of Justice of the European Union what machine-readable means (I ZR 281/25).",
            recommendation:
                "Decide what should count and then output the statements the same way, so that machines do not have to guess. The decision on the effect and the wording of a reservation belongs in legal advice.",
            title: "Statements about use by machines contradict each other",
        },
    },
    needsLegalReview: true,
    severity: "low",
    stepKey: "ai-rights",
};

export default rightsContradiction;
