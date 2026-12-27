import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, page, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import httpFirstRedirectOtherHost from "@/lib/site-check/rules/technical/http-first-redirect-other-host";
import { runRules } from "@/lib/site-check/rules/run-rules";

const PLAIN = "http:";
const hop = (status: number, url: string) => {
    return { status, url };
};
const probe = (urls: string[], finalUrl: string) =>
    page("<p>x</p>", { chain: urls.map((url) => hop(301, url)), finalUrl, role: "probe", url: urls[0] ?? finalUrl });

describe("technical-http-first-redirect-other-host", () => {
    it("reports a first redirect that goes straight to another host", () => {
        const findings = runRules([httpFirstRedirectOtherHost], scan([pageAt("/", goodHtml()), probe([`${PLAIN}//example.test/`], "https://other.test/")]));

        expect(findings.map((finding) => finding.values)).toStrictEqual([
            { chain: "example.test → other.test", firstHop: "other.test", requested: "example.test" },
        ]);
        expect(findings[0]).toMatchObject({ kind: "measured", ruleId: "technical-http-first-redirect-other-host", severity: "medium", state: "found" });
    });

    it("reports the first hop and the full chain of hosts when the chain is longer", () => {
        const findings = runRules(
            [httpFirstRedirectOtherHost],
            scan([probe([`${PLAIN}//example.test/`, "https://www.other.test/"], "https://shop.other.test/")]),
        );

        expect(findings.map((finding) => finding.values)).toStrictEqual([
            { chain: "example.test → www.other.test → shop.other.test", firstHop: "www.other.test", requested: "example.test" },
        ]);
    });

    it("treats the www variant as another host", () => {
        expect(runRules([httpFirstRedirectOtherHost], scan([probe([`${PLAIN}//example.test/`], "https://www.example.test/")]))).toHaveLength(1);
    });

    it("stays silent when the first step upgrades to HTTPS on the same host", () => {
        const sameHost = probe([`${PLAIN}//example.test/`, `${ORIGIN}/`], "https://www.example.test/");

        expect(runRules([httpFirstRedirectOtherHost], scan([pageAt("/", goodHtml()), sameHost]))).toStrictEqual([]);
    });

    it("stays silent without a redirect and for an address that was requested over HTTPS", () => {
        expect(
            runRules(
                [httpFirstRedirectOtherHost],
                scan([pageAt("/", goodHtml(), { chain: [{ status: 301, url: `${ORIGIN}/` }], finalUrl: "https://other.test/" })]),
            ),
        ).toStrictEqual([]);
        expect(
            runRules(
                [httpFirstRedirectOtherHost],
                scan([page("<p>x</p>", { chain: [], finalUrl: `${PLAIN}//example.test/`, role: "probe", url: `${PLAIN}//example.test/` })]),
            ),
        ).toStrictEqual([]);
    });

    it("reports not tested when a probe ran out of time", () => {
        const findings = runRules(
            [httpFirstRedirectOtherHost],
            scan([], { incomplete: [{ reason: "timeout", role: "probe", url: `${PLAIN}//example.test/` }] }),
        );

        expect(findings.map((finding) => finding.state)).toStrictEqual(["not-tested"]);
    });

    it("has a complete catalog", () => {
        expect(
            catalogProblems(httpFirstRedirectOtherHost, [{ chain: "example.test → other.test", firstHop: "other.test", requested: "example.test" }]),
        ).toStrictEqual([]);
    });
});
