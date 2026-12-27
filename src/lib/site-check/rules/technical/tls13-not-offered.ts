import type { HttpScan } from "@/lib/site-check/http-types";
import { TLS_BASIS } from "@/lib/site-check/rules/technical/tls-group";
import { withStartPage } from "@/lib/site-check/rules/technical/start";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The start page was served over TLS 1.2: the checker offers 1.3 and 1.2, so the server did not take 1.3. A TLS 1.3 connection is the ok result of `technical-tls-modern`, which also says
 * when the start page could not be judged.
 */

const tls13NotOffered: RuleDefinition<HttpScan> = {
    basis: TLS_BASIS.filter((entry) => entry.reference.startsWith("RFC 8446")),
    evaluate: (scan) =>
        withStartPage(scan, (start) => (start.tls === "TLSv1.2" ? [{ state: "found", values: { tls: "TLS 1.2", url: start.finalUrl } }] : [])).filter(
            (result) => result.state !== "not-tested",
        ),
    fix: {
        change: {
            de: "Am Webserver, Load Balancer oder CDN TLS 1.3 zusätzlich zu TLS 1.2 einschalten. Dafür muss die TLS-Bibliothek des Servers TLS 1.3 können (bei nginx OpenSSL 1.1.1 oder neuer). Bei einem gehosteten Angebot steht die Einstellung meist unter der erlaubten TLS-Version im Kundenbereich.",
            en: "On the web server, load balancer or CDN, turn on TLS 1.3 in addition to TLS 1.2. For that the server's TLS library must support TLS 1.3 (with nginx, OpenSSL 1.1.1 or newer). With a hosted service the setting is usually under the allowed TLS version in the customer area.",
        },
        examples: [
            {
                code: "ssl_protocols TLSv1.2 TLSv1.3;",
                language: "nginx",
                note: {
                    de: "Bei nginx ist das seit Version 1.23.4 die Voreinstellung. Eine ältere Einstellung, die TLSv1.3 weglässt, ist die Ursache.",
                    en: "With nginx this is the default since version 1.23.4. An older setting that leaves out TLSv1.3 is the cause.",
                },
            },
        ],
        location: "server",
        verify: {
            de: "`openssl s_client -connect <host>:443 -tls1_3` baut die Verbindung auf und zeigt `Protocol  : TLSv1.3`.",
            en: "`openssl s_client -connect <host>:443 -tls1_3` connects and shows `Protocol  : TLSv1.3`.",
        },
    },
    group: "technical",
    id: "technical-tls13-not-offered",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Der Server von `{url}` hat bei diesem Abruf {tls} ausgehandelt, obwohl die Prüfung auch TLS 1.3 angeboten hat. Der Server nimmt TLS 1.3 also nicht an. Ein Schlüsselaustausch mit einer hybriden Gruppe gegen Quantencomputer ist nur mit TLS 1.3 möglich. TLS 1.3 ist die aktuelle Fassung des Protokolls (RFC 8446).",
            recommendation: "TLS 1.3 am Server einschalten und TLS 1.2 für ältere Besucher belassen.",
            title: "Der Server nimmt TLS 1.3 nicht an",
        },
        en: {
            observation:
                "The server of `{url}` agreed on {tls} in this request, although the check also offered TLS 1.3. So the server does not accept TLS 1.3. A key exchange with a hybrid group against quantum computers is possible only with TLS 1.3. TLS 1.3 is the current version of the protocol (RFC 8446).",
            recommendation: "Turn on TLS 1.3 on the server and keep TLS 1.2 for older visitors.",
            title: "The server does not accept TLS 1.3",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-tls",
};

export default tls13NotOffered;
