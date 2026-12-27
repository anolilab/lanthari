import type { HttpScan } from "@/lib/site-check/http-types";
import { entryOf, ownGapOf } from "@/lib/site-check/rules/ai/shared";
import { RFC_9110_ACCEPT } from "@/lib/site-check/rules/ai/sources";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * The start page asked for with `Accept: text/markdown`: information. Markdown offered is fine and Markdown not offered is no gap. Only a request that is turned down with an error
 * status (a 4xx that is no refusal of the checker and no limit) while the normal page works is a low finding: an assistant that asks for Markdown first then gets nothing, although HTTP allows
 * a 406 (RFC 9110, 15.5.7), so the text does not call it a violation. A refusal, a rate limit, a challenge page, a server error and a redirect are "not tested" (`probe/ai-files.ts`), with a row of this rule's own.
 */

const markdownAnswer: RuleDefinition<HttpScan> = {
    basis: [RFC_9110_ACCEPT],
    evaluate: (scan): RuleResult[] => {
        const read = entryOf(scan, "markdown", false);

        if (read === undefined || "gap" in read || read.entry === undefined) {
            return [];
        }

        const gap = ownGapOf(scan, "markdown");

        if (gap !== undefined) {
            return [gap];
        }

        const { entry } = read;
        const status = entry.facts?.status;

        if (status !== undefined) {
            return [{ severity: "low", state: "found", values: { error: 1, offered: 0, status: String(status), url: entry.path } }];
        }

        return [{ severity: "ok", state: "ok", values: { error: 0, offered: entry.outcome === "found" ? 1 : 0, status: "–", url: entry.path } }];
    },
    fix: {
        change: {
            de: "Auf eine Anfrage mit `Accept: text/markdown` entweder die Markdown-Fassung der Seite mit dem Medientyp `text/markdown` liefern oder die normale HTML-Seite, aber keinen Fehlerstatus. Der Antwort den Header `Vary: Accept` geben, damit Zwischenspeicher beide Fassungen nicht vermischen.",
            en: "Answer a request with `Accept: text/markdown` either with the Markdown version of the page and the media type `text/markdown`, or with the normal HTML page, but not with an error status. Give the response the header `Vary: Accept`, so that caches do not mix the two versions.",
        },
        examples: [
            { code: "GET / HTTP/1.1\nAccept: text/markdown\n\nHTTP/1.1 200 OK\nContent-Type: text/markdown; charset=utf-8\nVary: Accept", language: "http" },
        ],
        location: "server",
        verify: {
            de: "`curl -H 'Accept: text/markdown' -I <Adresse>` meldet den Status 200 und nicht 4xx.",
            en: "`curl -H 'Accept: text/markdown' -I <address>` reports the status 200 and not 4xx.",
        },
    },
    group: "ai",
    id: "ai-markdown-answer",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Startseite `{url}` {offered:liefert auf die Anfrage mit dem Header Accept text/markdown eine Markdown-Fassung.|liefert auf die Anfrage mit dem Header Accept text/markdown keine Markdown-Fassung.}{error: Die Anfrage wurde mit einem Fehlerstatus beantwortet, obwohl die Seite im Browser abrufbar ist. HTTP erlaubt die Antwort 406, wenn keine passende Fassung vorliegt. Ein Assistent, der zuerst Markdown anfragt, bekommt dann aber nichts.|} Status der Antwort auf die Anfrage nach Markdown: {status}. Dass keine Markdown-Fassung angeboten wird, ist keine Lücke.",
            recommendation:
                "Nichts zu tun, wenn die Seite auf die Anfrage mit der normalen Seite antwortet. Antwortet sie mit einem Fehler, lieber die HTML-Seite liefern.",
            title: "Antwort auf die Anfrage nach Markdown",
        },
        en: {
            observation:
                "The start page `{url}` {offered:answers a request with the header Accept text/markdown with a Markdown version.|answers a request with the header Accept text/markdown without a Markdown version.}{error: The request was answered with an error status although the page works in the browser. HTTP allows the answer 406 when there is no suitable version. An assistant that asks for Markdown first then gets nothing.|} Status of the answer to the request for Markdown: {status}. Not offering a Markdown version is no gap.",
            recommendation: "Nothing to do if the page answers the request with the normal page. If it answers with an error, serve the HTML page instead.",
            title: "Answer to a request for Markdown",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "ai-readable",
};

export default markdownAnswer;
