import type { HttpScan } from "@/lib/site-check/http-types";
import { dmarcVerdict, MAIL_BASIS, mailApplies, spfVerdict } from "@/lib/site-check/rules/technical/mail";
import type { RuleDefinition } from "@/lib/site-check/types";

/** A positive observation: the SPF record ends in `-all` or `~all` and the DMARC policy is `quarantine` or `reject`. */

const mailRecordsOk: RuleDefinition<HttpScan> = {
    basis: MAIL_BASIS,
    evaluate: (scan) => {
        const { mailRecords } = scan;

        if (mailRecords?.spf.status !== "ok" || mailRecords.dmarc.status !== "ok" || mailApplies(scan) !== "yes") {
            return [];
        }

        const spf = spfVerdict(mailRecords.spf.records);
        const dmarc = dmarcVerdict(mailRecords.dmarc.records);

        return spf.kind === "strict" && dmarc.kind === "enforcing"
            ? [{ severity: "ok", state: "ok", values: { domain: mailRecords.domain, policy: dmarc.policy, spf: spf.ending } }]
            : [];
    },
    group: "technical",
    id: "technical-mail-records-ok",
    kind: "measured",
    messages: {
        de: {
            observation: "Die Domain `{domain}` hat einen SPF-Eintrag, der mit {spf} endet, und einen DMARC-Eintrag mit der Richtlinie {policy}.",
            recommendation: "Nichts zu tun.",
            title: "SPF und DMARC sind eingerichtet",
        },
        en: {
            observation: "The domain `{domain}` has an SPF record that ends with {spf} and a DMARC record with the policy {policy}.",
            recommendation: "Nothing to do.",
            title: "SPF and DMARC are set up",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "technical-mail",
};

export default mailRecordsOk;
