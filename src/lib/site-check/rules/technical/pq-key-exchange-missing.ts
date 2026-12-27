import type { HttpScan } from "@/lib/site-check/http-types";
import { isHybridGroup, TLS_BASIS, withTlsGroup } from "@/lib/site-check/rules/technical/tls-group";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The start page came over TLS 1.3 and the server chose a classical group although the checker offered the hybrid group X25519MLKEM768. A status of this one request, not a verdict:
 * the observation says "not negotiated".
 */

const pqKeyExchangeMissing: RuleDefinition<HttpScan> = {
    basis: TLS_BASIS,
    evaluate: (scan) => withTlsGroup(scan, true, (group, start) => (isHybridGroup(group) ? [] : [{ state: "found", values: { group, url: start.finalUrl } }])),
    fix: {
        change: {
            de: "Am Webserver, Load Balancer oder CDN die hybride Gruppe X25519MLKEM768 für TLS 1.3 einschalten, neben den klassischen Gruppen. Das geht, sobald die TLS-Bibliothek des Servers sie kennt (OpenSSL 3.5 oder neuer). Der Hintergrund: Wer verschlüsselten Datenverkehr heute mitschneidet, könnte ihn später entschlüsseln, falls ein ausreichend großer Quantencomputer entsteht („harvest now, decrypt later“). Ob und wann das eintritt, ist offen. Die hybride Gruppe verbindet den klassischen Austausch mit ML-KEM (FIPS 203) und schützt so schon heute gegen dieses Mitschneiden. Zertifikate sind davon nicht betroffen, sie lassen sich nicht rückwirkend fälschen.",
            en: 'On the web server, load balancer or CDN, turn on the hybrid group X25519MLKEM768 for TLS 1.3, next to the classical groups. That works once the server\'s TLS library knows it (OpenSSL 3.5 or newer). The background: whoever records encrypted traffic today could decrypt it later if a sufficiently large quantum computer is built ("harvest now, decrypt later"). Whether and when that happens is open. The hybrid group combines the classical exchange with ML-KEM (FIPS 203) and so protects against that recording already today. Certificates are not affected, they cannot be forged retroactively.',
        },
        examples: [
            {
                code: 'ssl_ecdh_curve "X25519MLKEM768 / X25519:prime256v1";',
                language: "nginx",
                note: {
                    de: "Schreibweise der nginx-Dokumentation für OpenSSL 3.5 oder neuer. Cloudflare nennt X25519MLKEM768 in seiner Dokumentation als unterstützt für TLS-1.3-Verbindungen von Besuchern zum Cloudflare-Server.",
                    en: "Notation of the nginx documentation for OpenSSL 3.5 or newer. Cloudflare's documentation lists X25519MLKEM768 as supported for TLS 1.3 connections from visitors to Cloudflare's edge.",
                },
            },
        ],
        location: "server",
        verify: {
            de: "Ein neuer Lauf dieser Prüfung meldet, dass eine hybride Gruppe ausgehandelt wurde. Der Server muss dafür mit einer TLS-Bibliothek laufen, die X25519MLKEM768 kennt (OpenSSL 3.5 oder neuer).",
            en: "A new run of this check reports that a hybrid group was negotiated. For that the server must run a TLS library that knows X25519MLKEM768 (OpenSSL 3.5 or newer).",
        },
    },
    group: "technical",
    id: "technical-pq-key-exchange-missing",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Bei diesem Abruf von `{url}` hat der Server für den Schlüsselaustausch die Gruppe {group} gewählt. Die Prüfung hat die hybride Gruppe X25519MLKEM768 angeboten, sie wurde nicht ausgehandelt. Server, die nur SecP256r1MLKEM768 oder SecP384r1MLKEM1024 unterstützen, zeigt dieser Abruf nicht. Die hybride Gruppe ist ein optionales Verfahren, eine Pflicht gibt es nicht.",
            recommendation: "Die hybride Gruppe X25519MLKEM768 am Server oder CDN einschalten, sofern die Software es erlaubt.",
            title: "Eine hybride Gruppe gegen Quantencomputer wurde nicht ausgehandelt",
        },
        en: {
            observation:
                "In this request to `{url}`, the server chose the group {group} for the key exchange. The check offered the hybrid group X25519MLKEM768, it was not negotiated. A server that supports only SecP256r1MLKEM768 or SecP384r1MLKEM1024 is not shown by this request. The hybrid group is an optional mechanism, there is no obligation.",
            recommendation: "Turn on the hybrid group X25519MLKEM768 on the server or CDN, where the software allows it.",
            title: "A hybrid group against quantum computers was not negotiated",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-tls",
};

export default pqKeyExchangeMissing;
