import type { HttpScan } from "@/lib/site-check/http-types";
import { isHybridGroup, TLS_BASIS, withTlsGroup } from "@/lib/site-check/rules/technical/tls-group";
import type { RuleDefinition } from "@/lib/site-check/types";

/** A positive observation: in the request for the start page, the server and the checker agreed on a hybrid post-quantum group. */

const pqKeyExchangeOk: RuleDefinition<HttpScan> = {
    basis: TLS_BASIS,
    evaluate: (scan) =>
        withTlsGroup(scan, false, (group, start) => (isHybridGroup(group) ? [{ severity: "ok", state: "ok", values: { group, url: start.finalUrl } }] : [])),
    group: "technical",
    id: "technical-pq-key-exchange-ok",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Bei diesem Abruf von `{url}` wurde für den Schlüsselaustausch die hybride Gruppe {group} ausgehandelt. Die Gruppe verbindet einen klassischen Austausch mit ML-KEM.",
            recommendation: "Nichts zu tun.",
            title: "Eine hybride Gruppe gegen Quantencomputer wurde ausgehandelt",
        },
        en: {
            observation:
                "In this request to `{url}`, the hybrid group {group} was negotiated for the key exchange. It combines a classical exchange with ML-KEM.",
            recommendation: "Nothing to do.",
            title: "A hybrid group against quantum computers was negotiated",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "technical-tls",
};

export default pqKeyExchangeOk;
