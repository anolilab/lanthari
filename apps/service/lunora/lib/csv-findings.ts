/**
 * The findings of a run as CSV rows, in the report's language. Pure: the server passes in what it read.
 */
import { toCsv } from "./csv.js";
import { findingElementId } from "./finding-id.js";
import { NOT_FOUND_AGAIN, notFoundAgainAt, notFoundAgainDay } from "./finding-status.js";
import { anchorOf } from "./findings.js";
import type { ReportFinding } from "./report.js";

export type Locale = "de" | "en";

const HEADER = {
    de: ["Website", "Kunde", "Seite", "Regel", "Gruppe", "Schweregrad", "Status", "Titel", "Beobachtung", "Empfehlung", "Grundlage", "Link zum Bericht"],
    en: ["Website", "Client", "Page", "Rule", "Group", "Severity", "Status", "Title", "Observation", "Recommendation", "Basis", "Link to the report"],
} as const;

const SEVERITY = { de: { high: "hoch", low: "niedrig", medium: "mittel" }, en: { high: "high", low: "low", medium: "medium" } } as const;
const STATUS = {
    de: { "false-positive": "Fehlalarm", fixed: "erledigt", ignored: "ignoriert", open: "offen" },
    en: { "false-positive": "false positive", fixed: "fixed", ignored: "ignored", open: "open" },
} as const;

export interface CsvFindingRow {
    clientName: string | null;
    finding: ReportFinding;
    runId: string;
    siteId: string;
    siteName: string;
    /** The triage state; a finding without one is open. */
    status: keyof (typeof STATUS)["de"] | undefined;
    /** When a later check no longer found the finding, if that is what set "fixed"; the status cell then says so. */
    verifiedAt?: number | null | undefined;
}

/** The pages a finding names: its `urls`, as the report lists them. */
const pagesOf = (finding: ReportFinding): string => {
    const urls = Array.isArray(finding["urls"]) ? (finding["urls"] as unknown[]).filter((url): url is string => typeof url === "string") : [];

    return urls.join(" | ");
};

const basisOf = (finding: ReportFinding): string =>
    (finding.basis ?? [])
        .map((entry) => entry.reference ?? entry.url ?? "")
        .filter((text) => text !== "")
        .join("; ");

/** The report text has code marks (backticks) around items; a spreadsheet reads plain text. */
const plain = (text: string | undefined): string => (text ?? "").replaceAll("`", "");

export const findingsCsv = (locale: Locale, baseUrl: string, rows: readonly CsvFindingRow[]): string =>
    toCsv(
        HEADER[locale],
        rows.map(({ clientName, finding, runId, siteId, siteName, status, verifiedAt }) => {
            const severity = Object.hasOwn(SEVERITY[locale], finding.severity) ? SEVERITY[locale][finding.severity as keyof (typeof SEVERITY)["de"]] : finding.severity;
            // Only a real observation (one with a severity) has a triage state; a question or a note has none.
            const base = Object.hasOwn(SEVERITY[locale], finding.severity) ? STATUS[locale][status ?? "open"] : "";
            // One cell, not a column: "erledigt (Bei einer späteren Prüfung nicht mehr gefunden, 2026-12-03)". A status a person set stays the bare word.
            const at = status === undefined ? undefined : notFoundAgainAt({ status, verifiedAt });
            const statusWord = base !== "" && at !== undefined ? `${base} (${NOT_FOUND_AGAIN[locale].label}, ${notFoundAgainDay(at)})` : base;

            return [
                siteName,
                clientName,
                pagesOf(finding),
                finding.ruleId,
                finding.group,
                severity,
                statusWord,
                plain(finding.title),
                plain(finding.observation),
                plain(finding.recommendation),
                basisOf(finding),
                `${baseUrl.replace(/\/$/, "")}/sites/${siteId}/runs/${runId}#${findingElementId(anchorOf(finding))}`,
            ];
        }),
    );

/** A file name for the export: `<host>-<date>.csv`, with anything a file system dislikes replaced. */
export const csvFilename = (stem: string, date: string): string => `${stem.replaceAll(/[^A-Za-z0-9._-]+/g, "-")}-${date}.csv`;
