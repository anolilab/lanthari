import { collapse, decodeEntities, tokenize } from "@/lib/site-check/scan/html";

/**
 * The text of a page as lines, for comparing a page with itself over time (the service watches the privacy policy and the imprint).
 * Not the reader the rules use: `ParsedHtml.text` is one collapsed string and stays as it is, so no report changes. Here a block
 * element ends a line, the page's header, navigation, footer and side blocks are left out (a changed menu entry is not a changed
 * policy), whitespace is trimmed, empty lines and repeated lines are dropped, and the list is cut at a size.
 */

/** Elements that end the line before them and start a new one. */
const LINE_BREAKS = new Set([
    "address",
    "article",
    "blockquote",
    "br",
    "dd",
    "details",
    "div",
    "dl",
    "dt",
    "fieldset",
    "figcaption",
    "figure",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "hr",
    "li",
    "main",
    "ol",
    "p",
    "pre",
    "section",
    "summary",
    "table",
    "td",
    "th",
    "tr",
    "ul",
]);

/** Elements whose content is not the page's own text. */
const LEFT_OUT = new Set(["aside", "footer", "header", "nav", "noscript", "template"]);

const MAX_LINES = 2000;
const MAX_LINE_LENGTH = 600;
const MAX_BYTES = 64 * 1024;

const encoder = new TextEncoder();

interface PageLines {
    /** The list was cut at a size: what follows the last line is not compared. */
    isCut: boolean;
    lines: string[];
}

/** The text between the line ends of a page's markup, as it stands: untrimmed, with empty and repeated entries. */
const rawLines = (html: string): string[] => {
    const raw: string[] = [];
    let current: string[] = [];
    let depth = 0;

    for (const token of tokenize(html)) {
        if (token.type === "text") {
            if (depth === 0) {
                current.push(decodeEntities(token.text));
            }

            continue;
        }

        if (token.type !== "open" && token.type !== "close") {
            continue;
        }

        if (LEFT_OUT.has(token.name)) {
            depth = Math.max(0, depth + (token.type === "open" ? 1 : -1));
        } else if (LINE_BREAKS.has(token.name)) {
            raw.push(current.join(""));
            current = [];
        }
    }

    raw.push(current.join(""));

    return raw;
};

/** The lines of a page's markup. Empty when the page shows no text of its own. */
const pageLines = (html: string): PageLines => {
    const seen = new Set<string>();
    const lines: string[] = [];
    let bytes = 0;

    for (const entry of rawLines(html)) {
        const line = collapse(entry).slice(0, MAX_LINE_LENGTH);

        if (line === "" || seen.has(line)) {
            continue;
        }

        bytes += encoder.encode(line).length + 1;

        if (bytes > MAX_BYTES || lines.length >= MAX_LINES) {
            return { isCut: true, lines };
        }

        seen.add(line);
        lines.push(line);
    }

    return { isCut: false, lines };
};

export type { PageLines };
export { MAX_BYTES, MAX_LINES, pageLines };
