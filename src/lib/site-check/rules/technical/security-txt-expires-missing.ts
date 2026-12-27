import type { HttpScan } from "@/lib/site-check/http-types";
import { securityTxtOf, urlOf } from "@/lib/site-check/rules/technical/exposed-files";
import { RFC_9116 } from "@/lib/site-check/rules/technical/exposed-files-sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The security.txt (RFC 9116), asked for at /.well-known/security.txt and, when that has no file, at /security.txt. Only the first bytes are read, so a field that is not in them is
 * neither a finding nor a gap: a rule decides on the fields it saw. A redirect is not followed and leaves the file untested, an answer without any security.txt field is no security.txt,
 * and a file served as an HTML page is untested. Runs in a check of a verified domain only.
 */

const securityTxtExpiresMissing: RuleDefinition<HttpScan> = {
    basis: [RFC_9116],
    evaluate: (scan) => {
        const txt = securityTxtOf(scan, false);

        if (txt === undefined || "gap" in txt || txt.state !== "found") {
            return [];
        }

        // A field the bytes read did not show (a file longer than they are) is not a finding and not a gap: the rule decides on what it saw.
        return txt.entry.facts?.expires === "missing" ? [{ state: "found", values: { url: urlOf(txt.origin, txt.entry.path) } }] : [];
    },
    fix: {
        change: {
            de: "In der security.txt eine Zeile ergänzen, etwa Expires: 2027-12-31T23:59:00.000Z, und das Datum vor Ablauf erneuern. Das Feld muss nach RFC 9116 vorhanden sein.",
            en: "Add a line to the security.txt, for example Expires: 2027-12-31T23:59:00.000Z, and renew the date before it passes. RFC 9116 requires the field.",
        },
        location: "server",
        verify: {
            de: "Der Aufruf der security.txt im Browser zeigt eine Zeile, die mit Expires: beginnt.",
            en: "Requesting the security.txt in the browser shows a line that begins with Expires:.",
        },
    },
    group: "technical",
    id: "technical-security-txt-expires-missing",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Datei unter `{url}` enthält keine Zeile Expires. Ohne Ablaufdatum lässt sich nicht erkennen, ob die Angaben noch gelten.",
            recommendation: "Der Datei eine Zeile Expires mit einem Datum hinzufügen, das höchstens ein Jahr in der Zukunft liegt.",
            title: "In der security.txt fehlt das Ablaufdatum",
        },
        en: {
            observation: "The file at `{url}` has no Expires line. Without an expiry date it cannot be seen whether the details still hold.",
            recommendation: "Add an Expires line to the file with a date at most a year ahead.",
            title: "The security.txt has no expiry date",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-security-txt",
};

export default securityTxtExpiresMissing;
