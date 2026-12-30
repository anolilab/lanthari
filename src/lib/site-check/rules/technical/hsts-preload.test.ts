import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, HTML_HEADERS, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import hstsPreload from "@/lib/site-check/rules/technical/hsts-preload";
import hstsPreloadOk from "@/lib/site-check/rules/technical/hsts-preload-ok";
import hstsPreloadPossible from "@/lib/site-check/rules/technical/hsts-preload-possible";
import { runRules } from "@/lib/site-check/rules/run-rules";

const PLAIN = "http:";
const RULES = [hstsPreload, hstsPreloadPossible, hstsPreloadOk];

const withHsts = (value?: string, finalUrl?: string) =>
    scan([
        pageAt("/", goodHtml(), {
            ...(finalUrl !== undefined && { finalUrl }),
            headers: value === undefined ? { ...HTML_HEADERS } : { ...HTML_HEADERS, "strict-transport-security": value },
        }),
    ]);

const idsFor = (value?: string, finalUrl?: string): string[] => runRules(RULES, withHsts(value, finalUrl)).map((finding) => finding.ruleId);

describe("technical-hsts-preload", () => {
    it("reports preload without includeSubDomains as medium, naming what is missing", () => {
        const findings = runRules([hstsPreload], withHsts("max-age=63072000; preload"));

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({
            group: "technical",
            kind: "measured",
            needsLegalReview: false,
            ruleId: "technical-hsts-preload",
            severity: "medium",
            state: "found",
            stepKey: "technical-basics",
            values: { missing: "includeSubDomains", url: `${ORIGIN}/`, value: "max-age=63072000; preload" },
        });
    });

    it("reports preload with a max-age that is too short, missing, negative or not a number", () => {
        for (const value of [
            "max-age=86400; includeSubDomains; preload",
            "max-age=31535999; includeSubDomains; preload",
            "includeSubDomains; preload",
            "max-age=-1; includeSubDomains; preload",
            "max-age=soon; includeSubDomains; preload",
        ]) {
            const [finding] = runRules([hstsPreload], withHsts(value));

            expect(finding?.values, value).toMatchObject({ missing: "max-age" });
        }
    });

    it("reports both when both are missing, and reads directives in any case", () => {
        expect(runRules([hstsPreload], withHsts("PRELOAD"))[0]?.values).toMatchObject({ missing: "includeSubDomains, max-age" });
    });

    it("reads the first of repeated headers", () => {
        expect(runRules([hstsPreload], withHsts("max-age=10; preload, max-age=31536000; includeSubDomains; preload"))[0]?.values).toMatchObject({
            missing: "includeSubDomains, max-age",
        });
    });

    it("stays silent without preload, without the header, on plain HTTP and when the header meets the requirements", () => {
        expect(idsFor("max-age=300")).not.toContain("technical-hsts-preload");
        expect(idsFor()).toStrictEqual([]);
        expect(idsFor("max-age=1; preload", `${PLAIN}//example.test/`)).toStrictEqual([]);
        expect(idsFor("max-age=31536000; includeSubDomains; preload")).not.toContain("technical-hsts-preload");
    });

    it("stays silent for a directive that only looks like preload", () => {
        expect(idsFor("max-age=300; x-preload; preloaded")).toStrictEqual([]);
    });

    it("reports not tested when the start page did not answer", () => {
        const findings = runRules([hstsPreload], scan([], { incomplete: [{ reason: "timeout", role: "start", url: `${ORIGIN}/` }] }));

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({ state: "not-tested", values: { reason: "timeout" } });
    });

    it("has a complete catalog that says it read the header only", () => {
        expect(catalogProblems(hstsPreload, [{ missing: "includeSubDomains", url: `${ORIGIN}/`, value: "max-age=1; preload" }])).toStrictEqual([]);
        expect(hstsPreload.messages.en.observation).toContain("Only the header was read");
        expect(hstsPreload.messages.de.observation).toContain("Gelesen wurde nur der Header");
    });
});

describe("technical-hsts-preload-possible", () => {
    it("reports a header that meets the requirements without preload as low", () => {
        const findings = runRules([hstsPreloadPossible], withHsts("max-age=31536000; includeSubDomains"));

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({
            ruleId: "technical-hsts-preload-possible",
            severity: "low",
            state: "found",
            values: { url: `${ORIGIN}/`, value: "max-age=31536000; includeSubDomains" },
        });
    });

    it("accepts a quoted max-age and spacing", () => {
        expect(idsFor('  MAX-AGE = "63072000" ;  includeSubDomains ')).toStrictEqual(["technical-hsts-preload-possible"]);
    });

    it("stays silent when the requirements are not met, when preload is there, without the header and on plain HTTP", () => {
        expect(idsFor("max-age=31536000")).toStrictEqual([]);
        expect(idsFor("max-age=300; includeSubDomains")).toStrictEqual([]);
        expect(idsFor("max-age=-1; includeSubDomains")).toStrictEqual([]);
        expect(idsFor("max-age=31536000; includeSubDomains; preload")).not.toContain("technical-hsts-preload-possible");
        expect(idsFor()).toStrictEqual([]);
        expect(idsFor("max-age=31536000; includeSubDomains", `${PLAIN}//example.test/`)).toStrictEqual([]);
    });

    it("leaves the not tested result to the main rule", () => {
        expect(runRules([hstsPreloadPossible], scan([], { incomplete: [{ reason: "timeout", role: "start", url: `${ORIGIN}/` }] }))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(hstsPreloadPossible, [{ url: `${ORIGIN}/`, value: "max-age=31536000; includeSubDomains" }])).toStrictEqual([]);
    });
});

describe("technical-hsts-preload-ok", () => {
    it("reports ok for a header with preload that meets the requirements", () => {
        const findings = runRules([hstsPreloadOk], withHsts("max-age=63072000; includeSubDomains; preload"));

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({
            ruleId: "technical-hsts-preload-ok",
            severity: "ok",
            state: "ok",
            values: { url: `${ORIGIN}/`, value: "max-age=63072000; includeSubDomains; preload" },
        });
    });

    it("gives exactly one of the three outcomes for each header", () => {
        expect(idsFor("max-age=31536000; includeSubDomains; preload")).toStrictEqual(["technical-hsts-preload-ok"]);
        expect(idsFor("max-age=31536000; includeSubDomains")).toStrictEqual(["technical-hsts-preload-possible"]);
        expect(idsFor("max-age=31536000; preload")).toStrictEqual(["technical-hsts-preload"]);
    });

    it("stays silent without preload, without the header and on plain HTTP", () => {
        expect(idsFor("max-age=31536000; includeSubDomains")).not.toContain("technical-hsts-preload-ok");
        expect(idsFor()).toStrictEqual([]);
        expect(idsFor("max-age=31536000; includeSubDomains; preload", `${PLAIN}//example.test/`)).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(hstsPreloadOk, [{ url: `${ORIGIN}/`, value: "max-age=31536000; includeSubDomains; preload" }])).toStrictEqual([]);
    });
});
