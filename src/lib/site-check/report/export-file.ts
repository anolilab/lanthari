import { toJsonReport } from "@/lib/site-check/report/json";
import type { ReportModel } from "@/lib/site-check/report/model";

/** The longest cleaned part of the file name; a site name is at most 253 characters and the rest of the name is short. */
const MAX_PART_LENGTH = 80;

const ALPHANUMERIC = /[a-z\d]/i;
const COMBINING_MARK = /\p{M}/u;

/**
 * Keeps ASCII letters and digits (accents are dropped from their letter); every other run of characters becomes one
 * hyphen, or one dot when the run is only dots. A part starts and ends with a letter or digit, so `..` and a leading
 * dot cannot occur. A part with nothing left becomes the fallback.
 */
const cleanPart = (value: string, fallback: string): string => {
    let cleaned = "";
    let separator = "";

    for (const char of value.normalize("NFKD")) {
        if (ALPHANUMERIC.test(char)) {
            const part = `${cleaned === "" ? "" : separator}${char}`;

            if (cleaned.length + part.length > MAX_PART_LENGTH) {
                break;
            }

            cleaned += part;
            separator = "";
        } else if (!COMBINING_MARK.test(char)) {
            separator = char === "." && (separator === "" || separator === ".") ? "." : "-";
        }
    }

    return cleaned === "" ? fallback : cleaned;
};

/**
 * The name of the downloaded file, `site-check-SITE-DAY.json`. The site name comes from the visitor's input, so it is
 * cleaned to letters, digits, dots and hyphens; a name with nothing left becomes `site`.
 */
const exportFileName = (site: string, scannedOn: string): string => `site-check-${cleanPart(site, "site")}-${cleanPart(scannedOn, "unknown")}.json`;

/** The report as the text of the file: JSON with two spaces of indentation and a final newline. */
const exportText = (model: ReportModel): string => `${JSON.stringify(toJsonReport(model), undefined, 2)}\n`;

export { exportFileName, exportText };
