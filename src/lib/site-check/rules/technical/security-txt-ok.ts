import type { HttpScan } from "@/lib/site-check/http-types";
import { securityTxtOf, urlOf } from "@/lib/site-check/rules/technical/exposed-files";
import { RFC_9116 } from "@/lib/site-check/rules/technical/exposed-files-sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The security.txt (RFC 9116), asked for at /.well-known/security.txt and, when that has no file, at /security.txt. Only the first bytes are read, so a field that is not in them is
 * neither a finding nor a gap: a rule decides on the fields it saw. A redirect is not followed and leaves the file untested, an answer without any security.txt field is no security.txt,
 * and a file served as an HTML page is untested. Runs in a check of a verified domain only.
 */

const securityTxtOk: RuleDefinition<HttpScan> = {
    basis: [RFC_9116],
    evaluate: (scan) => {
        const txt = securityTxtOf(scan, false);

        return txt !== undefined && !("gap" in txt) && txt.state === "found" && txt.entry.facts?.contact === "present" && txt.entry.facts.expires === "valid"
            ? [{ severity: "ok", state: "ok", values: { url: urlOf(txt.origin, txt.entry.path) } }]
            : [];
    },
    group: "technical",
    id: "technical-security-txt-ok",
    kind: "measured",
    messages: {
        de: {
            observation: "Unter `{url}` gibt es eine security.txt mit einer Kontaktzeile und einem Ablaufdatum in der Zukunft.",
            recommendation: "Nichts zu tun.",
            title: "Die security.txt ist vorhanden und gültig",
        },
        en: {
            observation: "There is a security.txt at `{url}` with a contact line and an expiry date in the future.",
            recommendation: "Nothing to do.",
            title: "The security.txt is present and valid",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "technical-security-txt",
};

export default securityTxtOk;
