import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, page, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import redirectsSingleHop from "@/lib/site-check/rules/technical/redirects-single-hop";
import { runRules } from "@/lib/site-check/rules/run-rules";

const PLAIN = "http:";
const hop = (status: number, url: string) => {
    return { status, url };
};
const httpProbe = (hops: number) =>
    page("<p>x</p>", {
        chain: Array.from({ length: hops }, () => hop(301, `${PLAIN}//example.test/`)),
        finalUrl: `${ORIGIN}/`,
        role: "probe",
        url: `${PLAIN}//example.test/`,
    });

describe("technical-redirects-single-hop", () => {
    it("reports ok when the HTTP address redirects once", () => {
        const findings = runRules([redirectsSingleHop], scan([pageAt("/", goodHtml()), httpProbe(1)]));

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({ ruleId: "technical-redirects-single-hop", severity: "ok", state: "ok", values: { count: 1 } });
    });

    it("stays silent for a longer chain, without an HTTP redirect and when a probe ran out of time", () => {
        expect(runRules([redirectsSingleHop], scan([pageAt("/", goodHtml()), httpProbe(2)]))).toStrictEqual([]);
        expect(runRules([redirectsSingleHop], scan([pageAt("/", goodHtml())]))).toStrictEqual([]);
        expect(
            runRules(
                [redirectsSingleHop],
                scan([pageAt("/", goodHtml()), httpProbe(1)], { incomplete: [{ reason: "deadline", role: "probe", url: "https://www.example.test/" }] }),
            ),
        ).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(redirectsSingleHop, [{ count: 2 }])).toStrictEqual([]);
    });
});
