import { isEvidencePath } from "./evidence-paths.js";
import { readReportValue } from "./report.js";
import type { ReportView } from "./report.js";
import { SEVERITY } from "./severity.js";
import { zipStore } from "./zip-store.js";

/**
 * Builds the evidence package of a run as a ZIP: the stored report JSON, a plain-text measures sheet, the redacted HAR
 * files and state screenshots the engine stored, a SHA-256 manifest and the manifest's own hash. Everything here is
 * derived; the files are read back only for the hash and never changed.
 */

interface EvidenceInputFile {
    bytes: Uint8Array;
    /** Relative path in the package, for example `evidence/har-none.har`. */
    path: string;
}

interface PackageInput {
    evidence: ReadonlyArray<EvidenceInputFile>;
    generatedAt: string;
    reportJson: string;
    siteHost: string;
}

const encoder = new TextEncoder();

export const sha256Hex = async (bytes: Uint8Array): Promise<string> => {
    const digest = await crypto.subtle.digest("SHA-256", bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);

    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

interface RawReportInfo {
    locale?: unknown;
    rulesVersion?: unknown;
    scannedOn?: unknown;
}

const measuresMarkdown = (raw: RawReportInfo, report: ReportView | undefined, siteHost: string): string => {
    const isEnglish = raw.locale === "en";
    const words = isEnglish ? SEVERITY.en : SEVERITY.de;
    const lines: string[] = [];
    const word = (severity: string): string => words[severity as keyof typeof SEVERITY.de] ?? severity;

    lines.push(isEnglish ? "# Findings and next steps" : "# Befunde und nächste Schritte", "");
    lines.push(isEnglish ? `Site: ${siteHost}` : `Website: ${siteHost}`);
    lines.push(
        isEnglish
            ? `Scan: ${String(raw.scannedOn ?? "")}, rules version ${String(raw.rulesVersion ?? "")}.`
            : `Prüfung: ${String(raw.scannedOn ?? "")}, Regelversion ${String(raw.rulesVersion ?? "")}.`,
    );
    lines.push("");

    if (report === undefined) {
        lines.push(isEnglish ? "The report JSON could not be read." : "Die Berichtsdatei konnte nicht gelesen werden.");
    } else {
        lines.push(
            isEnglish
                ? `Counts: ${report.counts.high} high, ${report.counts.medium} medium, ${report.counts.low} low.`
                : `Zählung: ${report.counts.high} hoch, ${report.counts.medium} mittel, ${report.counts.low} niedrig.`,
        );
        lines.push("");

        if (report.findings.length === 0) {
            lines.push(isEnglish ? "No findings in this run." : "In diesem Lauf gibt es keine Befunde.");
        }

        for (const [index, finding] of report.findings.entries()) {
            lines.push(`## ${String(index + 1)}. [${word(finding.severity)}] ${finding.title}`, "");
            lines.push(isEnglish ? `- Rule: \`${finding.ruleId}\`` : `- Regel: \`${finding.ruleId}\``);

            if (finding.page !== undefined) {
                lines.push(isEnglish ? `- Page: ${finding.page}` : `- Seite: ${finding.page}`);
            }

            lines.push("", finding.observation, "");
            lines.push(isEnglish ? `Recommendation: ${finding.recommendation}` : `Empfehlung: ${finding.recommendation}`, "");

            const basis = (finding.basis ?? []).map((entry) => entry.reference ?? "").filter((reference) => reference !== "");

            if (basis.length > 0) {
                lines.push(`${isEnglish ? "Basis" : "Grundlage"}: ${basis.join("; ")}`, "");
            }

            if (finding.fix !== undefined) {
                lines.push(isEnglish ? `Fix: ${finding.fix.change}` : `Umsetzung: ${finding.fix.change}`, "");
                lines.push(isEnglish ? `Check: ${finding.fix.verify}` : `Prüfung: ${finding.fix.verify}`, "");
            }
        }

        if (report.notTested.length > 0) {
            lines.push(isEnglish ? "## Not tested" : "## Nicht geprüft", "");

            for (const item of report.notTested) {
                lines.push(`- ${item.title} (\`${item.ruleId}\`): ${item.reason}`);
            }

            lines.push("");
        }
    }

    lines.push(
        isEnglish
            ? "This package documents technical observations and does not replace legal advice."
            : "Dieses Paket dokumentiert technische Beobachtungen und ersetzt keine Rechtsberatung.",
        "",
    );

    return lines.join("\n");
};

const README = (siteHost: string, generatedAt: string): string =>
    [
        "Lanthari – Nachweispaket / evidence package",
        `Website / site: ${siteHost}`,
        `Erstellt / generated: ${generatedAt}`,
        "",
        "Dateien / files:",
        "- report.json: der Bericht als JSON / the report as JSON",
        "- measures.md: Befunde und nächste Schritte als Text / findings and next steps as text",
        "- evidence/har-*.har: redigierte HAR-Dateien je Einwilligungszustand / redacted HAR files per consent state",
        "- evidence/screenshots/*.jpg: Screenshots der Zustände, soweit aufgenommen / screenshots of the states where captured",
        "- manifest.json, manifest.sha256: Größen und SHA-256-Prüfsummen der Dateien / sizes and SHA-256 checksums of the files",
        "",
        "In den HAR-Dateien stehen keine Cookie-, Header-, Antwort- oder Abfragewerte: die Adresse behält nur ihren Pfad und die Namen der Abfrageparameter. /",
        "The HAR files hold no cookie, header, response or query values: the address keeps only its path and the names of its query parameters.",
        "",
        "Grenzen / limits:",
        "Die Beobachtungen gelten für den Prüfzeitpunkt und die aufgerufenen Zustände. Der Bericht ist keine Rechtsberatung. /",
        "The observations hold for the time of the check and the states that were read. The report is not legal advice.",
        "",
    ].join("\n");

export const buildEvidencePackage = async ({ evidence, generatedAt, reportJson, siteHost }: PackageInput): Promise<Uint8Array> => {
    const date = new Date(generatedAt);
    const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
    let rawValue: unknown;

    try {
        rawValue = JSON.parse(reportJson);
    } catch {
        // The measures sheet is still written; the report JSON itself is in the package.
    }

    const raw: RawReportInfo = typeof rawValue === "object" && rawValue !== null ? (rawValue as RawReportInfo) : {};
    const report = readReportValue(rawValue);
    const files: Array<{ bytes: Uint8Array; name: string }> = [
        { bytes: encoder.encode(README(siteHost, generatedAt)), name: "README.txt" },
        { bytes: encoder.encode(reportJson), name: "report.json" },
        { bytes: encoder.encode(measuresMarkdown(raw, report, siteHost)), name: "measures.md" },
        ...evidence.filter((file) => isEvidencePath(file.path)).map((file) => ({ bytes: file.bytes, name: file.path })),
    ].sort((first, second) => first.name.localeCompare(second.name));

    const manifestFiles = await Promise.all(
        files.map(async (file) => ({
            bytes: file.bytes.length,
            path: file.name,
            sha256: await sha256Hex(file.bytes),
        })),
    );
    const manifest = `${JSON.stringify({ files: manifestFiles, generatedAt, site: siteHost }, undefined, 2)}\n`;
    const manifestBytes = encoder.encode(manifest);
    const manifestHash = `${await sha256Hex(manifestBytes)}  manifest.json\n`;

    return zipStore([
        ...files.map((file) => ({ bytes: file.bytes, date: safeDate, name: file.name })),
        { bytes: manifestBytes, date: safeDate, name: "manifest.json" },
        { bytes: encoder.encode(manifestHash), date: safeDate, name: "manifest.sha256" },
    ]);
};

export type { EvidenceInputFile, PackageInput };
