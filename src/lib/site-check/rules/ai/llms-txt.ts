import type { HttpScan } from "@/lib/site-check/http-types";
import { entryOf, ownGapOf } from "@/lib/site-check/rules/ai/shared";
import { GOOGLE_AI_FEATURES, LLMS_TXT_PROPOSAL } from "@/lib/site-check/rules/ai/sources";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * The file llms.txt at the root of the site: information. A site without one has nothing to do, as Google says that the file neither helps nor harms its search. A file that is there and
 * is a text that does not start with the heading the format asks for is a low finding. An HTML page in its place, or the page the site gives for an address that does not exist, is no file
 * (`probe/ai-files.ts`). This rule also carries the one "not tested" row of a probe that did not run at all; each rule gives the row of its own request.
 */

const llmsTxt: RuleDefinition<HttpScan> = {
    basis: [LLMS_TXT_PROPOSAL, GOOGLE_AI_FEATURES],
    evaluate: (scan): RuleResult[] => {
        const read = entryOf(scan, "llms-txt", true);

        if (read === undefined) {
            return [];
        }

        if ("gap" in read) {
            return [read.gap];
        }

        const { entry, origin } = read;
        const gap = ownGapOf(scan, "llms-txt");

        if (entry === undefined || gap !== undefined) {
            return gap === undefined ? [] : [gap];
        }

        const isBroken = entry.facts?.broken === true;

        return [
            {
                severity: isBroken ? "low" : "ok",
                state: isBroken ? "found" : "ok",
                values: { broken: isBroken ? 1 : 0, present: entry.outcome === "found" ? 1 : 0, url: `${origin}/llms.txt` },
            },
        ];
    },
    fix: {
        change: {
            de: "Eine vorhandene Datei llms.txt so aufbauen, wie der Vorschlag es beschreibt: Sie beginnt mit einer Überschrift der Ebene 1 (`# Name der Website`), danach folgen eine kurze Zusammenfassung als Zitat und Abschnitte mit Überschriften der Ebene 2, die Listen mit Links enthalten. Wer die Datei nicht braucht, entfernt sie oder lässt sie als Textdatei ohne Seitenaufbau stehen.",
            en: "Build an existing llms.txt as the proposal describes: it starts with a level 1 heading (`# Name of the site`), followed by a short summary as a blockquote and sections with level 2 headings that hold lists of links. If the file is not needed, remove it.",
        },
        examples: [
            {
                code: "# Beispiel GmbH\n\n> Kurze Beschreibung der Website.\n\n## Seiten\n\n- [Leistungen](https://example.com/leistungen): Was wir anbieten",
                language: "markdown",
            },
        ],
        location: "content",
        verify: {
            de: "Der Aufruf von /llms.txt im Browser zeigt Text, dessen erste Zeile mit `# ` beginnt.",
            en: "Requesting /llms.txt in the browser shows text whose first line starts with `# `.",
        },
    },
    group: "ai",
    id: "ai-llms-txt",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Unter `{url}` {present:liegt eine Datei llms.txt.|liegt keine Datei llms.txt.}{broken: Die Datei beginnt nicht mit der Überschrift der Ebene 1, die das Format verlangt, und zeigt Merkmale des Formats.|} Ein Fehlen ist keine Lücke. Google schreibt, dass die Datei der Suche weder nützt noch schadet, weil die Suche sie ignoriert.",
            recommendation: "Nichts zu tun. Wer die Datei für andere Dienste pflegt, lässt sie mit einer Überschrift der Ebene 1 beginnen.",
            title: "Die Datei llms.txt",
        },
        en: {
            observation:
                "At `{url}` there {present:is an llms.txt file.|is no llms.txt file.}{broken: It does not start with the level 1 heading the format asks for, and shows signs of the format.|} A missing file is no gap. Google writes that the file neither helps nor harms its search, which ignores it.",
            recommendation: "Nothing to do. Anyone who keeps the file for other services lets it start with a level 1 heading.",
            title: "The llms.txt file",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "ai-readable",
};

export default llmsTxt;
