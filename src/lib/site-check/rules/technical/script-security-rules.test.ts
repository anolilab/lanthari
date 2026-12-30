import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import secretInScript from "@/lib/site-check/rules/technical/secret-in-script";
import sourceMapExposed from "@/lib/site-check/rules/technical/source-map-exposed";

const probeOf = (overrides: Record<string, unknown> = {}) => ({
    entries: [
        { outcome: "found" as const, path: `${ORIGIN}/js/app.js`, secrets: [{ kind: "github-token" as const, line: 12 }] },
        { outcome: "found" as const, path: `${ORIGIN}/js/site.js`, secrets: [{ kind: "generic-secret" as const, line: 4 }] },
        { outcome: "absent" as const, path: `${ORIGIN}/js/old.js` },
    ],
    origin: ORIGIN,
    sourceMaps: [{ map: `${ORIGIN}/js/app.js.map`, script: `${ORIGIN}/js/app.js` }],
    ...overrides,
});

describe("technical-secret-in-script", () => {
    it("reports known formats high and generic named assignments medium, one finding per script", () => {
        const findings = runRules([secretInScript], scan([pageAt("/", goodHtml())], { scriptScan: probeOf() }));

        expect(findings.map((finding) => ({ severity: finding.severity, values: finding.values }))).toStrictEqual([
            { severity: "high", values: { count: 1, kind: "github-token", line: 12, url: `${ORIGIN}/js/app.js` } },
            { severity: "medium", values: { count: 1, kind: "generic-secret", line: 4, url: `${ORIGIN}/js/site.js` } },
        ]);
    });

    it("reports inline script secrets without a probe", () => {
        const html = goodHtml("", '<script>const apiKey = "Zq8vN2mK4pX9wTb7";</script>'); // secret-scanner:allow -- made up for the test, no credential.
        const findings = runRules([secretInScript], scan([pageAt("/", html)]));

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ count: 1, kind: "generic-secret", line: 1, url: `${ORIGIN}/` }]);
    });

    it("reports a probe failure as not tested", () => {
        const findings = runRules([secretInScript], scan([pageAt("/", goodHtml())], { scriptScan: { reason: "deadline" } }));

        expect(findings.map((finding) => finding.state)).toStrictEqual(["not-tested"]);
    });

    it("reports an unread script as not tested instead of clean", () => {
        const findings = runRules(
            [secretInScript],
            scan([pageAt("/", goodHtml())], {
                scriptScan: { entries: [{ outcome: "not-tested", path: `${ORIGIN}/js/app.js`, reason: "timeout" }], origin: ORIGIN, sourceMaps: [] },
            }),
        );

        expect(findings.map((finding) => finding.state)).toStrictEqual(["not-tested"]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(secretInScript, [{ count: 1, kind: "github-token", line: 12, url: `${ORIGIN}/js/app.js` }])).toStrictEqual([]);
    });
});

describe("technical-source-map-exposed", () => {
    it("reports a reachable source map", () => {
        const findings = runRules([sourceMapExposed], scan([pageAt("/", goodHtml())], { scriptScan: probeOf() }));

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ map: `${ORIGIN}/js/app.js.map`, script: `${ORIGIN}/js/app.js` }]);
        expect(findings[0]).toMatchObject({ group: "technical", severity: "low", state: "found" });
    });

    it("stays silent without the probe and reports a probe failure as not tested", () => {
        expect(runRules([sourceMapExposed], scan([pageAt("/", goodHtml())]))).toStrictEqual([]);
        expect(
            runRules([sourceMapExposed], scan([pageAt("/", goodHtml())], { scriptScan: { reason: "error" } })).map((finding) => finding.state),
        ).toStrictEqual(["not-tested"]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(sourceMapExposed, [{ map: `${ORIGIN}/js/app.js.map`, script: `${ORIGIN}/js/app.js` }])).toStrictEqual([]);
    });
});
