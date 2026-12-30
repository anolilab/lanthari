import type { HttpScan } from "@/lib/site-check/http-types";
import { SECURITY_TXT_LEGACY_PATH, SECURITY_TXT_PATH } from "@/lib/site-check/probe/exposed-files";
import { securityTxtOf, untestedResult, urlOf } from "@/lib/site-check/rules/technical/exposed-files";
import { RFC_9116 } from "@/lib/site-check/rules/technical/exposed-files-sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The security.txt (RFC 9116), asked for at /.well-known/security.txt and, when that has no file, at /security.txt. Only the first bytes are read, so a field that is not in them is
 * neither a finding nor a gap: a rule decides on the fields it saw. A redirect is not followed and leaves the file untested, an answer without any security.txt field is no security.txt,
 * and a file served as an HTML page is untested. Runs in a check of a verified domain only.
 */

const securityTxtMissing: RuleDefinition<HttpScan> = {
    basis: [RFC_9116],
    evaluate: (scan) => {
        const txt = securityTxtOf(scan, true);

        if (txt === undefined) {
            return [];
        }

        if ("gap" in txt) {
            return [txt.gap];
        }

        if (txt.state === "absent") {
            return [{ state: "found", values: { url: urlOf(txt.origin, SECURITY_TXT_PATH) } }];
        }

        // The row names both locations: the second is not asked when the first could not be judged, and a finding about either stays open then.
        return txt.state === "not-tested"
            ? [
                  untestedResult(
                      [SECURITY_TXT_PATH, SECURITY_TXT_LEGACY_PATH].map((path) => urlOf(txt.origin, path)),
                      txt.reason,
                  ),
              ]
            : [];
    },
    fix: {
        change: {
            de: "Unter /.well-known/security.txt eine Textdatei ausliefern, mit mindestens den Zeilen Contact (eine E-Mail-Adresse als mailto:-Adresse oder eine https-Adresse) und Expires (ein Datum, das höchstens ein Jahr in der Zukunft liegt) nach RFC 9116. Das Datum vor Ablauf erneuern.",
            en: "Serve a text file at /.well-known/security.txt with at least the lines Contact (an e-mail address as a mailto: address, or an https address) and Expires (a date at most a year ahead) as RFC 9116 describes. Renew the date before it passes.",
        },
        examples: [
            {
                code: "Contact: mailto:security@example.com\nExpires: 2027-12-31T23:59:00.000Z\nPreferred-Languages: de, en\nCanonical: https://example.com/.well-known/security.txt",
                language: "text",
            },
        ],
        location: "server",
        verify: {
            de: "Der Aufruf von /.well-known/security.txt im Browser zeigt die Datei als Text mit den Zeilen Contact und Expires.",
            en: "Requesting /.well-known/security.txt in the browser shows the file as text with the lines Contact and Expires.",
        },
    },
    group: "technical",
    id: "technical-security-txt-missing",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Unter `{url}` und an der älteren Adresse /security.txt gibt es keine Datei security.txt. Die Datei nennt, wohin Hinweise auf Sicherheitslücken gehen.",
            recommendation:
                "Eine Datei security.txt unter /.well-known/ anlegen, mit einer Kontaktadresse für Hinweise auf Sicherheitslücken und einem Ablaufdatum.",
            title: "Es gibt keine security.txt",
        },
        en: {
            observation:
                "There is no security.txt file at `{url}` or at the older address /security.txt. It tells people where to send reports of security flaws.",
            recommendation: "Create a security.txt file under /.well-known/, with a contact address for reports of security flaws and an expiry date.",
            title: "There is no security.txt",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-security-txt",
};

export default securityTxtMissing;
