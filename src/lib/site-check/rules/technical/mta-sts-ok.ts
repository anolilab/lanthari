import type { HttpScan } from "@/lib/site-check/http-types";
import { MAIL_TRANSPORT_BASIS, mtaStsVerdict, withMailTransport } from "@/lib/site-check/rules/technical/mail-transport";
import type { RuleDefinition } from "@/lib/site-check/types";

/** A positive observation: the domain has mail exchangers and exactly one valid MTA-STS record. The policy file and its mode are not read. */

const mtaStsOk: RuleDefinition<HttpScan> = {
    basis: MAIL_TRANSPORT_BASIS,
    evaluate: (scan) =>
        withMailTransport(scan, "mtaSts", false, (answer, records) =>
            mtaStsVerdict(answer.records) === "present" ? [{ severity: "ok", state: "ok", values: { domain: records.domain } }] : [],
        ),
    group: "technical",
    id: "technical-mta-sts-ok",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Domain `{domain}` hat einen MTA-STS-Eintrag. Ob die Richtliniendatei erreichbar ist und welchen Modus sie nennt (`testing` oder `enforce`), liest die Prüfung nicht.",
            recommendation: "Nichts zu tun.",
            title: "Die Domain hat einen MTA-STS-Eintrag",
        },
        en: {
            observation:
                "The domain `{domain}` has an MTA-STS record. Whether the policy file can be reached and which mode it names (`testing` or `enforce`) is not read by the check.",
            recommendation: "Nothing to do.",
            title: "The domain has an MTA-STS record",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "technical-mail-transport",
};

export default mtaStsOk;
