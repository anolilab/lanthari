import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import metaEmailMismatch from "@/lib/site-check/rules/seo/meta-email-mismatch";
import { runRules } from "@/lib/site-check/rules/run-rules";

const description = (text: string): string => `<meta name="description" content="${text}">`;

describe("seo-meta-email-mismatch", () => {
    it("reports an address in the meta tags that the page text does not show", () => {
        const findings = runRules(
            [metaEmailMismatch],
            scan([pageAt("/", `${description("Schreiben Sie an info@example.test.")}<p>Kontakt: kontakt@example.test</p>`)]),
        );

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ quote: "info@example.test", url: `${ORIGIN}/` }]);
        expect(findings[0]).toMatchObject({ kind: "heuristic", ruleId: "seo-meta-email-mismatch", state: "found" });
    });

    it("stays silent when the address matches, also from a mail link, or when the page shows none", () => {
        expect(runRules([metaEmailMismatch], scan([pageAt("/", `${description("info@example.test")}<p>Mail: INFO@example.test</p>`)]))).toStrictEqual([]);
        expect(
            runRules([metaEmailMismatch], scan([pageAt("/", `${description("info@example.test")}<a href="mailto:info@example.test">Mail</a>`)])),
        ).toStrictEqual([]);
        expect(runRules([metaEmailMismatch], scan([pageAt("/", `${description("info@example.test")}<p>Kein Kontakt</p>`)]))).toStrictEqual([]);
    });

    it("does not fail on a mail link with a malformed escape", () => {
        expect(() =>
            runRules([metaEmailMismatch], scan([pageAt("/", `${description("info@example.test")}<a href="mailto:%">Mail</a><p>kontakt@example.test</p>`)])),
        ).not.toThrow();
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(metaEmailMismatch, [{ quote: "info@example.test", url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
