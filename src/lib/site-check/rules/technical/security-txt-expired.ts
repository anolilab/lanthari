import type { HttpScan } from "@/lib/site-check/http-types";
import { securityTxtOf, urlOf } from "@/lib/site-check/rules/technical/exposed-files";
import { RFC_9116 } from "@/lib/site-check/rules/technical/exposed-files-sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The security.txt (RFC 9116), asked for at /.well-known/security.txt and, when that has no file, at /security.txt. Only the first bytes are read, so a field that is not in them is
 * neither a finding nor a gap: a rule decides on the fields it saw. A redirect is not followed and leaves the file untested, an answer without any security.txt field is no security.txt,
 * and a file served as an HTML page is untested. Runs in a check of a verified domain only.
 */

const securityTxtExpired: RuleDefinition<HttpScan> = {
    basis: [RFC_9116],
    evaluate: (scan) => {
        const txt = securityTxtOf(scan, false);

        return txt !== undefined && !("gap" in txt) && txt.state === "found" && txt.entry.facts?.expires === "passed"
            ? [{ state: "found", values: { url: urlOf(txt.origin, txt.entry.path) } }]
            : [];
    },
    fix: {
        change: {
            de: "Die Kontaktangaben in der security.txt prüfen und das Datum in der Zeile Expires erneuern. Im Kalender einen Termin setzen, damit das Datum nicht wieder abläuft.",
            en: "Check the contact details in the security.txt and renew the date in the Expires line. Set a calendar reminder so the date does not run out again.",
        },
        location: "server",
        verify: {
            de: "Der Aufruf der security.txt im Browser zeigt in der Zeile Expires ein Datum in der Zukunft.",
            en: "Requesting the security.txt in the browser shows a date in the future in the Expires line.",
        },
    },
    group: "technical",
    id: "technical-security-txt-expired",
    kind: "measured",
    messages: {
        de: {
            observation: "Das Datum in der Zeile Expires der Datei unter `{url}` liegt in der Vergangenheit. Die Angaben gelten damit als veraltet.",
            recommendation: "Die Angaben der Datei prüfen und das Datum in der Zeile Expires auf einen Zeitpunkt höchstens ein Jahr in der Zukunft setzen.",
            title: "Das Ablaufdatum der security.txt ist vorbei",
        },
        en: {
            observation: "The date in the Expires line of the file at `{url}` is in the past. The details therefore count as stale.",
            recommendation: "Check the details in the file and set the date in the Expires line to a time at most a year ahead.",
            title: "The expiry date of the security.txt has passed",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-security-txt",
};

export default securityTxtExpired;
