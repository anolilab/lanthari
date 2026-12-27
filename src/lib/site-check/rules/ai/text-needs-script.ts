import type { HttpScan } from "@/lib/site-check/http-types";
import { APPLEBOT, GOOGLE_JAVASCRIPT, VERCEL_MERJ } from "@/lib/site-check/rules/ai/sources";
import { isHtml, parsedBody } from "@/lib/site-check/scan/html";
import { formsOfPage } from "@/lib/site-check/scan/forms";
import { notTestedResult, startPage } from "@/lib/site-check/scan/scan";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * The start page shows much text in the browser and almost none in the HTML the server sends: its text is built by a script. Heuristic: it is the same detection as `page-built-by-script` (an empty
 * mount point such as `#root` and a script with a source, `formsOfPage(page).isAppShell`) together with the length of the text the browser saw (`browserText`, from the capture of the first load) and
 * the length of the text in the HTML (`parsedBody(page).text`, as `scan/refusal.ts` reads it). Without a usable browser result the rule says "not tested" and is never silent.
 *
 * What is known of the AI crawlers: no operator of OpenAI, Anthropic, Perplexity, Meta or Common Crawl says in its documentation (read on 2026-12-23) whether its crawlers run scripts, while Google and
 * Apple say theirs render pages. A measurement of December 2024 (Vercel and MERJ) saw none of the major AI crawlers it looked at run JavaScript, except Googlebot's for Gemini and Applebot. That is
 * a measurement of that time and no promise, so the text says so.
 */

/** The text in the HTML is below this many characters and the browser's text is at least this many more and at least five times as long. */
const HTML_MAX = 200;
const MIN_GAP = 500;
const FACTOR = 5;

const textNeedsScript: RuleDefinition<HttpScan> = {
    basis: [GOOGLE_JAVASCRIPT, APPLEBOT, VERCEL_MERJ],
    evaluate: (scan): RuleResult[] => {
        const start = startPage(scan);

        if (scan.aiFiles === undefined) {
            return [];
        }

        if (start === undefined || start.status !== 200 || !isHtml(start) || start.truncated === true) {
            return [notTestedResult([start?.finalUrl ?? scan.origin], "start-page")];
        }

        const browser = scan.browserText;

        if (browser === undefined) {
            return [notTestedResult([start.finalUrl], "browser-unavailable")];
        }

        if ("reason" in browser) {
            return [notTestedResult([start.finalUrl], browser.reason)];
        }

        const parsed = parsedBody(start);
        const htmlLength = parsed.text.length;
        const isBuilt =
            formsOfPage(start).isAppShell && htmlLength < HTML_MAX && browser.textLength - htmlLength >= MIN_GAP && browser.textLength >= htmlLength * FACTOR;

        return isBuilt ? [{ page: start.finalUrl, state: "found", values: { browserLength: browser.textLength, htmlLength, url: start.finalUrl } }] : [];
    },
    fix: {
        change: {
            de: "Den Text der Seite auf dem Server in das HTML schreiben (Rendern auf dem Server oder beim Bauen der Seite), statt ihn erst im Browser durch ein Skript zu erzeugen. Skripte dürfen die Seite danach ergänzen.",
            en: "Write the text of the page into the HTML on the server (rendering on the server or when the page is built) instead of creating it in the browser with a script. Scripts may enhance the page afterwards.",
        },
        examples: [{ code: '<div id="root">\n  <h1>Willkommen</h1>\n  <p>Der Text steht schon im ausgelieferten HTML.</p>\n</div>', language: "html" }],
        location: "html",
        verify: {
            de: "`curl <Adresse>` zeigt den Text der Seite im HTML, ohne dass ein Skript laufen muss.",
            en: "`curl <address>` shows the text of the page in the HTML, without any script having to run.",
        },
    },
    group: "ai",
    id: "ai-text-needs-script",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Die Startseite `{url}` zeigt im Browser rund {browserLength} Zeichen Text, im HTML, das der Server ausliefert, stehen rund {htmlLength}. Der Text entsteht also erst, wenn ein Skript läuft. Ob die Crawler von KI-Assistenten Skripte ausführen, dokumentieren ihre Betreiber nicht: OpenAI, Anthropic, Perplexity, Meta und Common Crawl sagen dazu in ihrer Dokumentation nichts, Google und Apple beschreiben dagegen, dass ihre Crawler Seiten rendern. Eine Messung von Vercel und MERJ vom Dezember 2024 sah bei den großen KI-Crawlern außer denen für Gemini und Applebot keine Ausführung von JavaScript. Das ist eine Messung aus dieser Zeit und keine Zusage. Der Befund ist ein Hinweis und kein Beleg.",
            recommendation: "Den Text der Startseite in das ausgelieferte HTML schreiben, damit auch ein Crawler ihn liest, der keine Skripte ausführt.",
            title: "Der Text der Startseite entsteht erst durch ein Skript",
        },
        en: {
            observation:
                "The start page `{url}` shows around {browserLength} characters of text in the browser, while the HTML the server sends holds around {htmlLength}. So the text only appears once a script runs. Whether the crawlers of AI assistants run scripts is not documented by their operators: OpenAI, Anthropic, Perplexity, Meta and Common Crawl say nothing about it in their documentation, while Google and Apple describe that their crawlers render pages. A measurement by Vercel and MERJ of December 2024 saw no JavaScript run by the major AI crawlers, except those for Gemini and Applebot. That is a measurement of that time and no promise. The finding is a hint and no proof.",
            recommendation: "Write the text of the start page into the HTML that is sent, so that a crawler that does not run scripts reads it too.",
            title: "The text of the start page only appears through a script",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "ai-readable",
};

export default textNeedsScript;
