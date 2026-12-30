import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { page, scan } from "@/lib/site-check/rules/seo/fixtures";
import httpNotRedirected from "@/lib/site-check/rules/technical/http-not-redirected";
import { runRules } from "@/lib/site-check/rules/run-rules";

const PLAIN = "http:";
const probe = (url: string, finalUrl: string, status = 200) => page("<p>x</p>", { chain: [], finalUrl, role: "probe", status, url });

describe("technical-http-not-redirected", () => {
    it("reports an HTTP address that answers with content", () => {
        const findings = runRules([httpNotRedirected], scan([probe(`${PLAIN}//example.test/`, `${PLAIN}//example.test/`)]));

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ status: 200, url: `${PLAIN}//example.test/` }]);
        expect(findings[0]).toMatchObject({ kind: "measured", ruleId: "technical-http-not-redirected", state: "found" });
    });

    it("stays silent when the HTTP address ends on HTTPS or answers with an error", () => {
        expect(runRules([httpNotRedirected], scan([probe(`${PLAIN}//example.test/`, "https://example.test/")]))).toStrictEqual([]);
        expect(runRules([httpNotRedirected], scan([probe(`${PLAIN}//example.test/`, `${PLAIN}//example.test/`, 403)]))).toStrictEqual([]);
    });

    it("reports not tested when the probe ran out of time", () => {
        const findings = runRules([httpNotRedirected], scan([], { incomplete: [{ reason: "deadline", role: "probe", url: `${PLAIN}//example.test/` }] }));

        expect(findings.map((finding) => finding.state)).toStrictEqual(["not-tested"]);
    });

    it("reports not tested when the probe ended in a redirect loop", () => {
        const findings = runRules([httpNotRedirected], scan([], { incomplete: [{ reason: "redirects", role: "probe", url: `${PLAIN}//example.test/` }] }));

        expect(findings.map((finding) => finding.state)).toStrictEqual(["not-tested"]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(httpNotRedirected, [{ status: 200, url: `${PLAIN}//example.test/` }])).toStrictEqual([]);
    });
});
