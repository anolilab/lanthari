import { collapse, decodeEntities } from "@/lib/site-check/scan/html";

/** Text helpers of the shop rules. Matching is done on folded text: lower case, umlauts and ß reduced to one plain letter. */

const FOLDED: Record<string, string> = { ä: "a", ö: "o", ß: "s", ü: "u" };

/** Lower case with ä, ö, ü and ß replaced by one letter each, so the folded text has the length of the original. */
const fold = (text: string): string => text.toLowerCase().replaceAll(/[äöüß]/g, (char) => FOLDED[char] ?? char);

/** A label reduced to its words: folded, without punctuation and arrows. `Vertrag widerrufen »` becomes `vertrag widerrufen`. */
const labelKey = (text: string): string =>
    fold(text)
        .replaceAll(/[^\p{L}\p{N}]+/gu, " ")
        .trim();

const BUTTON_OPEN = /<button\b[^>]{0,500}>/gi;
const BUTTON_CLOSE = /<\/button/gi;
const INPUT_OPEN = /<input\b[^>]{0,500}>/gi;
const INPUT_BUTTON_TYPE = /\btype\s*=\s*["']?(?:button|submit)\b/i;
const INPUT_VALUE = /\bvalue\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
const TAG = /<[^<>]{0,300}>/g;

/** The most controls and the longest label read from one page, so a page of unclosed or endless markup costs a bounded amount. */
const MAX_CONTROLS = 500;
const MAX_LABEL = 300;

/** The labels of the `&lt;button>` elements and of `&lt;input type="submit|button">` in a page's markup. */
const buttonTexts = (html: string): string[] => {
    const labels: string[] = [];
    // The closing tags are found once and walked in step with the opening tags, so buttons that are never closed cost one pass, not one each.
    const closes = Array.from(html.matchAll(BUTTON_CLOSE), (match) => match.index);
    let next = 0;

    for (const match of html.matchAll(BUTTON_OPEN)) {
        if (labels.length >= MAX_CONTROLS) {
            break;
        }

        const from = match.index + match[0].length;

        while ((closes[next] ?? Infinity) < from) {
            next += 1;
        }

        const inner = html.slice(from, Math.min(closes[next] ?? Infinity, from + MAX_LABEL));

        const text = inner.replaceAll(TAG, " ");

        labels.push(collapse(decodeEntities(text)));
    }

    for (const match of html.matchAll(INPUT_OPEN)) {
        if (labels.length >= 2 * MAX_CONTROLS) {
            break;
        }

        const value = INPUT_VALUE.exec(match[0]);

        if (value && INPUT_BUTTON_TYPE.test(match[0])) {
            labels.push(collapse(decodeEntities(value[1] ?? value[2] ?? "")));
        }
    }

    return labels.filter((label) => label !== "");
};

/** The text around a match, cut to a short quote. */
const around = (text: string, index: number, length: number, margin = 60): string => collapse(text.slice(Math.max(0, index - margin), index + length + margin));

export { around, buttonTexts, fold, labelKey };
