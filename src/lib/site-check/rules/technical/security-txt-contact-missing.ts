import type { HttpScan } from "@/lib/site-check/http-types";
import { securityTxtOf, urlOf } from "@/lib/site-check/rules/technical/exposed-files";
import { RFC_9116 } from "@/lib/site-check/rules/technical/exposed-files-sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The security.txt (RFC 9116), asked for at /.well-known/security.txt and, when that has no file, at /security.txt. Only the first bytes are read, so a field that is not in them is
 * neither a finding nor a gap: a rule decides on the fields it saw. A redirect is not followed and leaves the file untested, an answer without any security.txt field is no security.txt,
 * and a file served as an HTML page is untested. Runs in a check of a verified domain only.
 */

const securityTxtContactMissing: RuleDefinition<HttpScan> = {
    basis: [RFC_9116],
    evaluate: (scan) => {
        const txt = securityTxtOf(scan, false);

        if (txt === undefined || "gap" in txt || txt.state !== "found") {
            return [];
        }

        // A field the bytes read did not show (a file longer than they are) is not a finding and not a gap: the rule decides on what it saw.
        return txt.entry.facts?.contact === "missing" ? [{ state: "found", values: { url: urlOf(txt.origin, txt.entry.path) } }] : [];
    },
    fix: {
        change: {
            de: "In der security.txt eine Zeile ergänzen, etwa Contact: mailto:security@example.com. Das Feld muss nach RFC 9116 vorhanden sein.",
            en: "Add a line to the security.txt, for example Contact: mailto:security@example.com. RFC 9116 requires the field.",
        },
        location: "server",
        verify: {
            de: "Der Aufruf der security.txt im Browser zeigt eine Zeile, die mit Contact: beginnt.",
            en: "Requesting the security.txt in the browser shows a line that begins with Contact:.",
        },
    },
    group: "technical",
    id: "technical-security-txt-contact-missing",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Datei unter `{url}` enthält keine Zeile Contact. Ohne sie weiß niemand, wohin ein Hinweis auf eine Sicherheitslücke gehen soll.",
            recommendation: "Der Datei eine Zeile Contact mit einer E-Mail-Adresse als mailto:-Adresse oder einer https-Adresse hinzufügen.",
            title: "In der security.txt fehlt die Kontaktzeile",
        },
        en: {
            observation: "The file at `{url}` has no Contact line. Without it nobody knows where to send a report of a security flaw.",
            recommendation: "Add a Contact line with an e-mail address as a mailto: address, or an https address, to the file.",
            title: "The security.txt has no contact line",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-security-txt",
};

export default securityTxtContactMissing;
