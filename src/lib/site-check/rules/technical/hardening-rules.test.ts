import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { goodHtml, HTML_HEADERS, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import blankNoopener from "@/lib/site-check/rules/technical/blank-noopener";
import cspWeak from "@/lib/site-check/rules/technical/csp-weak";
import isolationHeadersMissing from "@/lib/site-check/rules/technical/isolation-headers-missing";
import sriMissing from "@/lib/site-check/rules/technical/sri-missing";

const withHeaders = (extra: Record<string, string>): Record<string, string> => ({ ...HTML_HEADERS, ...extra });

describe("technical-csp-weak", () => {
    const evaluate = (headers: Record<string, string>) => runRules([cspWeak], scan([pageAt("/", goodHtml(), { headers: withHeaders(headers) })]));

    it("reports a report-only policy", () => {
        expect(evaluate({ "content-security-policy-report-only": "default-src 'self'; script-src 'self'" }).map((finding) => finding.values)).toStrictEqual([
            { problems: "report-only", url: `${ORIGIN}/` },
        ]);
    });

    it("reports unsafe-inline, unsafe-eval and a wildcard in script sources", () => {
        expect(
            evaluate({ "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' *" }).map((finding) => finding.values),
        ).toStrictEqual([{ problems: "'unsafe-inline', 'unsafe-eval', *", url: `${ORIGIN}/` }]);
    });

    it("reports a policy without a script or default directive", () => {
        expect(evaluate({ "content-security-policy": "img-src 'self'" }).map((finding) => finding.values)).toStrictEqual([
            { problems: "no-script-src", url: `${ORIGIN}/` },
        ]);
    });

    it("stays silent for an enforced policy with a nonce next to unsafe-inline and for no policy at all", () => {
        expect(evaluate({ "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline' 'nonce-abc123'" })).toStrictEqual([]);
        expect(evaluate({})).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(cspWeak, [{ problems: "'unsafe-inline'", url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});

describe("technical-sri-missing", () => {
    it("reports cross-origin scripts and stylesheets without integrity and ignores same-origin and hashed assets", () => {
        const html = goodHtml(
            '<script src="/js/app.js"></script>' +
                '<script src="https://cdn.example.com/lib.js" integrity="sha384-abc" crossorigin="anonymous"></script>' +
                '<link rel="stylesheet" href="https://cdn.example.com/style.css">',
        );

        expect(runRules([sriMissing], scan([pageAt("/", html)])).map((finding) => finding.values)).toStrictEqual([
            { count: 1, items: "https://cdn.example.com/style.css", url: `${ORIGIN}/` },
        ]);
    });

    it("stays silent when every external asset carries integrity", () => {
        const html = goodHtml('<script src="https://cdn.example.com/lib.js" integrity="sha384-abc"></script>');

        expect(runRules([sriMissing], scan([pageAt("/", html)]))).toStrictEqual([]);
    });

    it("reports not tested when the start page was cut off", () => {
        expect(runRules([sriMissing], scan([pageAt("/", "<p>x</p>", { truncated: true })])).map((finding) => finding.state)).toStrictEqual(["not-tested"]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(sriMissing, [{ count: 1, items: "https://cdn.example.com/style.css", url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});

describe("technical-blank-noopener", () => {
    it("reports links that open a new tab without noopener or noreferrer", () => {
        const html = goodHtml(
            "",
            '<a href="https://one.example" target="_blank">One</a><a href="https://two.example" target="_blank" rel="noopener">Two</a><a href="/drei">Drei</a><a href="https://four.example" target="_blank" rel="noreferrer">Four</a>',
        );

        expect(runRules([blankNoopener], scan([pageAt("/", html)])).map((finding) => finding.values)).toStrictEqual([
            { count: 1, items: "https://one.example", url: `${ORIGIN}/` },
        ]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(blankNoopener, [{ count: 1, items: "https://one.example", url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});

describe("technical-isolation-headers-missing", () => {
    it("names the missing optional isolation headers", () => {
        const findings = runRules(
            [isolationHeadersMissing],
            scan([pageAt("/", goodHtml(), { headers: withHeaders({ "cross-origin-opener-policy": "same-origin" }) })]),
        );

        expect(findings.map((finding) => finding.values)).toStrictEqual([
            { count: 2, missing: "Cross-Origin-Embedder-Policy, Cross-Origin-Resource-Policy", url: `${ORIGIN}/` },
        ]);
    });

    it("stays silent when all three headers are sent and has a complete catalog", () => {
        const all = {
            "cross-origin-embedder-policy": "require-corp",
            "cross-origin-opener-policy": "same-origin",
            "cross-origin-resource-policy": "same-origin",
        };

        expect(runRules([isolationHeadersMissing], scan([pageAt("/", goodHtml(), { headers: withHeaders(all) })]))).toStrictEqual([]);
        expect(catalogProblems(isolationHeadersMissing, [{ count: 1, missing: "Cross-Origin-Embedder-Policy", url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
