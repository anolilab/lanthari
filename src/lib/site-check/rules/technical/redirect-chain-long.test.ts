import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, page, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import redirectChainLong from "@/lib/site-check/rules/technical/redirect-chain-long";
import { runRules } from "@/lib/site-check/rules/run-rules";

const PLAIN = "http:";
const hop = (status: number, url: string) => {
    return { status, url };
};

describe("technical-redirect-chain-long", () => {
    it("reports an address that needs two redirects", () => {
        const probe = page("<p>x</p>", {
            chain: [hop(301, `${PLAIN}//example.test/`), hop(301, `${ORIGIN}/`)],
            finalUrl: "https://www.example.test/",
            role: "probe",
            url: `${PLAIN}//example.test/`,
        });
        const findings = runRules([redirectChainLong], scan([pageAt("/", goodHtml()), probe]));

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ hops: 2, url: `${PLAIN}//example.test/` }]);
        expect(findings[0]).toMatchObject({ kind: "measured", ruleId: "technical-redirect-chain-long", state: "found" });
    });

    it("stays silent for one redirect and for none", () => {
        const probe = page("<p>x</p>", { chain: [hop(301, `${PLAIN}//example.test/`)], finalUrl: `${ORIGIN}/`, role: "probe", url: `${PLAIN}//example.test/` });

        expect(runRules([redirectChainLong], scan([pageAt("/", goodHtml()), probe]))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(redirectChainLong, [{ hops: 2, url: `${PLAIN}//example.test/` }])).toStrictEqual([]);
    });
});
