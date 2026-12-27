import type { CertificateInfo, HttpScan } from "@/lib/site-check/http-types";

/** What the certificate and domain expiry rules share: the clock and the thresholds. */

const DAY_MS = 24 * 60 * 60 * 1000;

/** The instant of the scan, so a day count does not depend on when the report is built. */
const scanTime = (scan: HttpScan): number => {
    const time = Date.parse(scan.checkedAt ?? "");

    return Number.isNaN(time) ? Date.now() : time;
};

/** The calendar date of an ISO instant, for example `2027-01-31`. Messages state the date, not a count of days. */
const dateOf = (instant: string): string => instant.slice(0, 10);

/**
 * How urgent a certificate's end date is, relative to its lifetime: a short-lived certificate (a few days, renewed by
 * a script) is never flagged only for being short-lived.
 *
 * - `high`: less than a tenth of the lifetime and less than 7 days are left.
 * - `medium`: less than a third of the lifetime and less than 21 days are left.
 * - `ok`: more than 21 days are left.
 * - `none`: in between, or a certificate whose dates make no sense.
 */
const certificateUrgency = (certificate: CertificateInfo, now: number): "high" | "medium" | "none" | "ok" => {
    const validFrom = Date.parse(certificate.validFrom);
    const validTo = Date.parse(certificate.validTo);

    if (Number.isNaN(validFrom) || Number.isNaN(validTo) || validTo <= validFrom) {
        return "none";
    }

    const left = validTo - now;
    const lifetime = validTo - validFrom;

    if (left < lifetime / 10 && left < 7 * DAY_MS) {
        return "high";
    }

    if (left < lifetime / 3 && left < 21 * DAY_MS) {
        return "medium";
    }

    return left > 21 * DAY_MS ? "ok" : "none";
};

/** How urgent a domain's expiry date is: a registration has no short-lived kind, so the limits are fixed. */
const domainUrgency = (expiresOn: string, now: number): "high" | "medium" | "none" | "ok" => {
    const time = Date.parse(expiresOn);

    if (Number.isNaN(time)) {
        return "none";
    }

    const left = time - now;

    if (left < 14 * DAY_MS) {
        return "high";
    }

    if (left < 60 * DAY_MS) {
        return "medium";
    }

    return left > 60 * DAY_MS ? "ok" : "none";
};

export { certificateUrgency, dateOf, DAY_MS, domainUrgency, scanTime };
