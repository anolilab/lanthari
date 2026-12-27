import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, page, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import redirectChainLong from "@/lib/site-check/rules/technical/redirect-chain-long";
import redirectChainThreeHops from "@/lib/site-check/rules/technical/redirect-chain-three-hops";
import { runRules } from "@/lib/site-check/rules/run-rules";

const PLAIN = "http:";
const hop = (status: number, url: string) => {
    return { status, url };
};
const probe = (urls: string[], finalUrl: string) =>
    page("<p>x</p>", { chain: urls.map((url) => hop(301, url)), finalUrl, role: "probe", url: urls[0] ?? finalUrl });

const threeHops = probe([`${PLAIN}//example.test/`, `${ORIGIN}/`, "https://www.example.test/"], "https://www.example.test/start/");

describe("technical-redirect-chain-three-hops", () => {
    it("reports a chain of three redirects with its number of hops and the chain", () => {
        const findings = runRules([redirectChainThreeHops], scan([pageAt("/", goodHtml()), threeHops]));

        expect(findings.map((finding) => finding.values)).toStrictEqual([
            {
                chain: `${PLAIN}//example.test/ → ${ORIGIN}/ → https://www.example.test/ → https://www.example.test/start/`,
                hops: 3,
                url: `${PLAIN}//example.test/`,
            },
        ]);
        expect(findings[0]).toMatchObject({ kind: "measured", ruleId: "technical-redirect-chain-three-hops", severity: "low", state: "found" });
    });

    it("stays silent for chains of one and two redirects, which the other rule reports", () => {
        const two = probe([`${PLAIN}//example.test/`, `${ORIGIN}/`], "https://www.example.test/");
        const one = probe([`${PLAIN}//example.test/`], `${ORIGIN}/`);

        expect(runRules([redirectChainThreeHops], scan([pageAt("/", goodHtml()), two, one]))).toStrictEqual([]);
        expect(runRules([redirectChainLong], scan([pageAt("/", goodHtml()), two])).map((finding) => finding.values.hops)).toStrictEqual([2]);
    });

    it("reports a chain once: the two-hop rule leaves three hops to this rule", () => {
        expect(runRules([redirectChainLong], scan([pageAt("/", goodHtml()), threeHops]))).toStrictEqual([]);
    });

    it("reports not tested when a probe ended in a redirect loop", () => {
        const findings = runRules(
            [redirectChainThreeHops],
            scan([pageAt("/", goodHtml())], { incomplete: [{ reason: "redirects", role: "probe", url: `${PLAIN}//example.test/` }] }),
        );

        expect(findings.map((finding) => finding.state)).toStrictEqual(["not-tested"]);
    });

    it("words the number as a convention and has a complete catalog", () => {
        expect(redirectChainThreeHops.messages.de.observation).toContain("Konvention");
        expect(redirectChainThreeHops.messages.en.observation).toContain("convention");
        expect(
            catalogProblems(redirectChainThreeHops, [{ chain: `${PLAIN}//example.test/ → ${ORIGIN}/`, hops: 3, url: `${PLAIN}//example.test/` }]),
        ).toStrictEqual([]);
    });
});
