import type { HttpScan, MixedContentKind, PageResponse } from "@/lib/site-check/http-types";
import { truncateQuote } from "@/lib/site-check/message";
import { judgedPages, notRun } from "@/lib/site-check/rules/legal/shared";
import { parsedBody } from "@/lib/site-check/scan/html";
import { urlKey } from "@/lib/site-check/scan/scan";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * A page served over `https` loads something over `http`: a script, a frame, a stylesheet, an object, an embed or an image from an `srcset`
 * (high: browsers block them, so the page breaks or loses a function or an image) or an image with a plain `src` or a media file (low:
 * browsers upgrade them to HTTPS, which works when the host offers it). An address the browser reports as blocked counts as high, too. Two sources are merged, one finding for each page: the markup the server
 * sent (`src`, `data` and `srcset`), and what the browser saw on the start page, which also holds what a script added at run time.
 * The ones only the browser saw are marked. The elements are named in plain text, not as code spans, so the finding keeps its anchor
 * when the list changes.
 */

const MAX_NAMED = 3;
const BLOCKED: ReadonlySet<MixedContentKind> = new Set(["embed", "iframe", "object", "script", "stylesheet"]);
const INSECURE = /^\s*http:\/\//i;

interface Found {
    /** Browsers block it rather than upgrade it: a script, a frame, a stylesheet, an object, an embed, an image from an `srcset`, or what the browser said it blocked. */
    isBlockable: boolean;
    isBrowserOnly: boolean;
    kind: MixedContentKind;
    url: string;
}

const insecure = <T extends { url: string }>(entries: ReadonlyArray<T>): T[] => entries.filter((entry) => INSECURE.test(entry.url));

/** What a page loads over HTTP: the markup's, then the browser's, each address once, by its key. An address both saw is blockable when either says so. */
const foundOn = (scan: HttpScan, page: PageResponse): Found[] => {
    const found = new Map<string, Found>();

    for (const entry of insecure(parsedBody(page).subresources)) {
        const key = urlKey(entry.url) ?? entry.url;

        found.set(key, {
            isBlockable: BLOCKED.has(entry.kind) || entry.isSrcset === true || found.get(key)?.isBlockable === true,
            isBrowserOnly: false,
            kind: entry.kind,
            url: entry.url.trim(),
        });
    }

    const seen = scan.browserMixedContent?.page === page.finalUrl ? insecure(scan.browserMixedContent.items) : [];

    for (const entry of seen) {
        const key = urlKey(entry.url) ?? entry.url;
        const held = found.get(key);

        found.set(
            key,
            held === undefined
                ? { isBlockable: BLOCKED.has(entry.kind) || entry.isBlocked === true, isBrowserOnly: true, kind: entry.kind, url: entry.url.trim() }
                : { ...held, isBlockable: held.isBlockable || entry.isBlocked === true },
        );
    }

    // eslint-disable-next-line unicorn/prefer-iterator-to-array -- the lib target has no Iterator#toArray
    return [...found.values()];
};

const mixedContent: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            readOn: "2026-12-05",
            reference: "W3C Mixed Content (Candidate Recommendation Draft, 23 February 2023)",
            referenceDe: "W3C Mixed Content (Candidate Recommendation Draft, 23. Februar 2023)",
            url: "https://www.w3.org/TR/mixed-content/",
        },
    ],
    evaluate: (scan) => {
        const { pages, reason, untested } = judgedPages(scan);
        const results = pages
            .filter((page) => page.finalUrl.startsWith("https:"))
            .flatMap((page): RuleResult[] => {
                const found = foundOn(scan, page);

                if (found.length === 0) {
                    return [];
                }

                const blocked = found.filter((entry) => entry.isBlockable);
                const ordered = [...blocked, ...found.filter((entry) => !entry.isBlockable)];
                const named = ordered.slice(0, MAX_NAMED).map((entry) => `${entry.kind} ${entry.url}${entry.isBrowserOnly ? " (browser)" : ""}`);

                return [
                    {
                        page: page.finalUrl,
                        severity: blocked.length > 0 ? "high" : "low",
                        state: "found",
                        values: {
                            blocked: blocked.length,
                            browser: found.filter((entry) => entry.isBrowserOnly).length,
                            count: found.length,
                            items: truncateQuote(`${named.join(", ")}${found.length > MAX_NAMED ? " …" : ""}`, 400),
                            url: page.finalUrl,
                        },
                    },
                ];
            });

        return untested.length > 0 ? [...results, notRun("not-tested", reason, untested[0])] : results;
    },
    fix: {
        change: {
            de: "Jede genannte Adresse im Quelltext auf `https://` umstellen. Gibt es die Datei dort nicht, sie auf den eigenen Server legen oder die Einbindung entfernen.",
            en: "Change each named address in the page source to `https://`. If the file is not available over `https`, host it yourself or remove it.",
        },
        examples: [{ code: '<script src="https://example.com/app.js"></script>', language: "html" }],
        location: "html",
        verify: {
            de: "Die Konsole der Entwicklerwerkzeuge des Browsers zeigt auf der Seite keine Meldung zu gemischten Inhalten, und im Quelltext steht kein `src`, `srcset`, `data` oder `href` mit `http://`.",
            en: "The browser's developer console shows no mixed-content message on the page, and the page source has no `src`, `srcset`, `data` or `href` that starts with `http://`.",
        },
    },
    group: "technical",
    id: "technical-mixed-content",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Seite `{url}` lädt {count} Inhalte über das ungesicherte HTTP, {blocked} davon Skripte, Frames, Stylesheets, Objekte, Einbettungen oder Bilder aus einem srcset, die Browser blockieren, {browser} nur im Browser gesehen (nicht im Quelltext): {items}.",
            recommendation:
                "Die Adressen im Quelltext auf HTTPS umstellen. Skripte, Frames, Stylesheets, Objekte, Einbettungen und Bilder aus einem srcset über HTTP funktionieren in Browsern nicht.",
            title: "Eine HTTPS-Seite lädt Inhalte über HTTP",
        },
        en: {
            observation:
                "The page `{url}` loads {count} items over plain HTTP, {blocked} of them scripts, frames, stylesheets, objects, embeds or images from an srcset, which browsers block, {browser} seen only in the browser (not in the source): {items}.",
            recommendation:
                "Change the addresses in the page source to HTTPS. Scripts, frames, stylesheets, objects, embeds and images from an srcset over HTTP do not work in browsers.",
            title: "An HTTPS page loads content over HTTP",
        },
    },
    needsLegalReview: false,
    severity: "high",
    stepKey: "technical-mixed-content",
};

export default mixedContent;
