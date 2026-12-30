import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import metaPhoneMismatch from "@/lib/site-check/rules/seo/meta-phone-mismatch";
import { runRules } from "@/lib/site-check/rules/run-rules";

const description = (text: string): string => `<meta name="description" content="${text}">`;

describe("seo-meta-phone-mismatch", () => {
    it("reports a number cut off in the meta tags", () => {
        const findings = runRules([metaPhoneMismatch], scan([pageAt("/", `${description("Rufen Sie an: +49 7731 12345")}<p>Telefon +49 7731 123456</p>`)]));

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ quote: "+49 7731 12345", url: `${ORIGIN}/` }]);
        expect(findings[0]).toMatchObject({ kind: "heuristic", ruleId: "seo-meta-phone-mismatch", state: "found" });
    });

    it("stays silent for the same number in another notation, for a tel link and for a page without a number", () => {
        expect(runRules([metaPhoneMismatch], scan([pageAt("/", `${description("+49 7731 123456")}<p>Telefon 07731 123456</p>`)]))).toStrictEqual([]);
        // eslint-disable-next-line no-secrets/no-secrets -- sample markup, not a secret
        expect(runRules([metaPhoneMismatch], scan([pageAt("/", `${description("07731 123456")}<a href="tel:+497731123456">Anrufen</a>`)]))).toStrictEqual([]);
        expect(runRules([metaPhoneMismatch], scan([pageAt("/", `${description("07731 123456")}<p>Ohne Nummer</p>`)]))).toStrictEqual([]);
    });

    it("does not fail on a phone link with a malformed escape", () => {
        expect(() => runRules([metaPhoneMismatch], scan([pageAt("/", `${description("07731 123456")}<a href="tel:%E0%A4%A">Anrufen</a>`)]))).not.toThrow();
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(metaPhoneMismatch, [{ quote: "+49 7731 12345", url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
