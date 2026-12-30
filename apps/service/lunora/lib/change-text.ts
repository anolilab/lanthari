/**
 * How a change of a page is worded in an alert, in German or English by the site's language. One short line per change; the mail adds the
 * lines of a text's diff. The values come from a checked website, so they are data: the callers cut them and neutralise each channel's
 * own markup (`channel-payload.ts`), this file only words them.
 */
import type { ChangeKind } from "./change-watch.js";

export interface AlertChange {
    /** For a text: the lines that were added, at most 50. For tracking: the vendors that appeared. */
    added: string[];
    addedCount: number;
    after: string;
    before: string;
    kind: ChangeKind;
    /** For a text: the lines that were removed, at most 50. For tracking: the vendors that went. */
    removed: string[];
    removedCount: number;
    url: string;
}

/** A text from a website as one short line: no control characters, no line breaks, cut. */
export const oneLine = (value: string, max: number): string => value.replaceAll(/[\p{Cc}\u2028\u2029]+/gu, " ").replaceAll(/\s+/g, " ").trim().slice(0, max);

export const CHANGES_HEADING = { de: "Geänderte Seiten", en: "Changed pages" } as const;

/** The kinds of change as the owners know them. */
export const CHANGE_NAME = {
    de: { canonical: "Canonical-Adresse", imprint: "Impressum", noindex: "Indexierung", privacy: "Datenschutzerklärung", status: "Statuscode", title: "Seitentitel", tracking: "Tracking" },
    en: { canonical: "Canonical address", imprint: "Imprint", noindex: "Indexing", privacy: "Privacy policy", status: "Status code", title: "Page title", tracking: "Tracking" },
} as const;

const quote = (value: string, locale: "de" | "en"): string => (locale === "de" ? `„${value}“` : `“${value}”`);

/** What happened to the page, without its address. */
export const describeChange = (change: AlertChange, locale: "de" | "en"): string => {
    const isDe = locale === "de";

    switch (change.kind) {
        case "canonical": {
            return change.after === "" ? (isDe ? `Canonical-Adresse entfernt (war ${change.before})` : `canonical address removed (was ${change.before})`) : `${isDe ? "Canonical-Adresse" : "canonical address"}: ${change.before} → ${change.after}`;
        }
        case "imprint":
        case "privacy": {
            const name = CHANGE_NAME[locale][change.kind];

            return isDe ? `${name} geändert (${change.addedCount} Zeilen neu, ${change.removedCount} entfernt)` : `${name} changed (${change.addedCount} lines added, ${change.removedCount} removed)`;
        }
        case "noindex": {
            return isDe ? `noindex gesetzt (robots: ${change.after})` : `noindex set (robots: ${change.after})`;
        }
        case "status": {
            return `${isDe ? "Statuscode" : "status code"} ${change.before} → ${change.after}`;
        }
        case "title": {
            return change.after === "" ? (isDe ? `Titel entfernt (war ${quote(change.before, locale)})` : `title removed (was ${quote(change.before, locale)})`) : `${isDe ? "Titel" : "title"}: ${quote(change.before, locale)} → ${quote(change.after, locale)}`;
        }
        case "tracking": {
            const parts = [
                ...(change.added.length === 0 ? [] : [`${isDe ? "neu" : "added"}: ${change.added.join(", ")}`]),
                ...(change.removed.length === 0 ? [] : [`${isDe ? "entfernt" : "removed"}: ${change.removed.join(", ")}`]),
            ];

            return `Tracking, ${parts.join("; ")}`;
        }
    }
};
