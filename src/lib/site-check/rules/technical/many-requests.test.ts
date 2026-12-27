import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import manyRequests from "@/lib/site-check/rules/technical/many-requests";
import { runRules } from "@/lib/site-check/rules/run-rules";

const scripts = (count: number, host = ""): string =>
    Array.from({ length: count }, (_value, index) => `<script src="${host}/a${String(index)}.js"></script>`).join("");

describe("technical-many-requests", () => {
    it("counts the files on the own host that the HTML refers to", () => {
        const findings = runRules([manyRequests], scan([pageAt("/", goodHtml(scripts(60) + scripts(10, "https://cdn.other.test"), "<img src='/x.png'>"))]));

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({
            kind: "measured",
            ruleId: "technical-many-requests",
            state: "found",
            values: { count: 61, limit: 50, url: `${ORIGIN}/` },
        });
    });

    it("stays silent for a page with few files, and for files on another host", () => {
        expect(runRules([manyRequests], scan([pageAt("/", goodHtml(scripts(20)))]))).toStrictEqual([]);
        expect(runRules([manyRequests], scan([pageAt("/", goodHtml(scripts(80, "https://cdn.other.test")))]))).toStrictEqual([]);
    });

    it("reports not tested for a start page cut at the size limit", () => {
        expect(runRules([manyRequests], scan([pageAt("/", goodHtml(scripts(60)), { truncated: true })])).map((finding) => finding.state)).toStrictEqual([
            "not-tested",
        ]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(manyRequests, [{ count: 61, limit: 50, url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});
