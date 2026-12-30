import { describe, expect, it } from "vitest";

import { anchorOf } from "@/lib/site-check/report/anchor";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { ORIGIN, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import titleDuplicate from "@/lib/site-check/rules/seo/title-duplicate";
import { runRules } from "@/lib/site-check/rules/run-rules";

const PLACEHOLDER = /\{(\w+)\}/g;

/** The anchor of a finding as the report computes it: the rule and the code spans of the English observation. */
const anchorFor = (finding: { ruleId: string; values: Record<string, number | string> } | undefined): string | undefined =>
    finding === undefined
        ? undefined
        : anchorOf(
              finding.ruleId,
              titleDuplicate.messages.en.observation.replaceAll(PLACEHOLDER, (_match, name: string) => String(finding.values[name])),
          );

describe("seo-title-duplicate", () => {
    it("reports a title that three pages share once, naming the pages, and judges it on the first page", () => {
        const findings = runRules(
            [titleDuplicate],
            scan([
                pageAt("/", "<title>Beratung</title>"),
                pageAt("/a", "<title> beratung </title>"),
                pageAt("/b", "<title>Beratung</title>"),
                pageAt("/c", "<title>Kontakt</title>"),
            ]),
        );

        expect(findings.map((finding) => finding.values)).toStrictEqual([{ count: 3, listedDe: "/, /a, /b", listedEn: "/, /a, /b", quote: "Beratung" }]);
        expect(findings.map((finding) => finding.page)).toStrictEqual([`${ORIGIN}/`]);
        expect(findings[0]?.comparedWith).toStrictEqual([`${ORIGIN}/a`, `${ORIGIN}/b`]);
    });

    it("reports a title that five different pages share as one finding, and another title as another", () => {
        const pages = [
            ...["/a", "/b", "/c", "/d", "/e"].map((path) => pageAt(path, "<title>Gleich</title>")),
            ...["/x", "/y"].map((path) => pageAt(path, "<title>Auch gleich</title>")),
        ];
        const findings = runRules([titleDuplicate], scan(pages));

        expect(findings.map((finding) => finding.values.count)).toStrictEqual([5, 2]);
        expect(new Set(findings.map((finding) => anchorFor(finding))).size).toBe(2);
    });

    it("names at most ten pages and says how many more there are, and keeps at most twenty to compare with", () => {
        const pages = Array.from({ length: 30 }, (_value, index) => pageAt(`/p${String(index).padStart(2, "0")}`, "<title>Gleich</title>"));
        const findings = runRules([titleDuplicate], scan(pages));

        expect(findings).toHaveLength(1);
        expect(findings[0]?.values).toMatchObject({ count: 30 });
        expect(findings[0]?.values.listedDe).toBe("/p00, /p01, /p02, /p03, /p04, /p05, /p06, /p07, /p08, /p09 und 20 weitere");
        expect(findings[0]?.values.listedEn).toBe("/p00, /p01, /p02, /p03, /p04, /p05, /p06, /p07, /p08, /p09 and 20 more");
        expect(findings[0]?.comparedWith).toHaveLength(20);
    });

    it("gives the group an anchor of its own, which does not change with the pages that share the title", () => {
        const withPartners = runRules(
            [titleDuplicate],
            scan([pageAt("/a", "<title>Gleich</title>"), pageAt("/b", "<title>Gleich</title>"), pageAt("/c", "<title>Gleich</title>")]),
        );
        const withOne = runRules([titleDuplicate], scan([pageAt("/b", "<title>Gleich</title>"), pageAt("/c", "<title>Gleich</title>")]));

        expect(anchorFor(withPartners[0])).toBe(anchorFor(withOne[0]));
        expect(anchorFor(withPartners[0])).toBe("seo-title-duplicate|Gleich");
    });

    it("does not count one page twice when a navigation link ends on the start page", () => {
        const findings = runRules(
            [titleDuplicate],
            scan([pageAt("/", "<title>Start</title>"), pageAt("/home", "<title>Start</title>", { finalUrl: `${ORIGIN}/` })]),
        );

        expect(findings).toStrictEqual([]);
    });

    it("does not report a page as a duplicate of its own language variant", () => {
        const findings = runRules(
            [titleDuplicate],
            scan([
                pageAt("/services/automation", "<title>Automatisierung | Muster</title>"),
                pageAt("/services/automation?locale=de", "<title>Automatisierung | Muster</title>", { role: "sample" }),
                pageAt("/blog/a?lang=en-GB", "<title>Blog</title>", { role: "sample" }),
                pageAt("/blog/a", "<title>Blog</title>", { role: "sample" }),
            ]),
        );

        expect(findings).toStrictEqual([]);
    });

    it("does not report a page as a duplicate of a variant that names the page as its canonical address", () => {
        const findings = runRules(
            [titleDuplicate],
            scan([
                pageAt("/services/automation", `<title>Automatisierung</title><link rel="canonical" href="${ORIGIN}/services/automation">`),
                pageAt("/services/automation?sprache=de", `<title>Automatisierung</title><link rel="canonical" href="/services/automation">`, {
                    role: "sample",
                }),
            ]),
        );

        expect(findings).toStrictEqual([]);
    });

    it("keeps a page that selects other content apart: a query that is no language switch is another page", () => {
        const findings = runRules(
            [titleDuplicate],
            scan([
                pageAt("/blog", "<title>Blog</title>"),
                pageAt("/blog?page=2", "<title>Blog</title>", { role: "sample" }),
                pageAt("/blog?page=2&locale=de", "<title>Blog</title>", { role: "sample" }),
                pageAt("/item?l=123", "<title>Artikel</title>", { role: "sample" }),
                pageAt("/item?l=de", "<title>Artikel</title>", { role: "sample" }),
            ]),
        );

        // `/blog?page=2&locale=de` is `/blog?page=2`, a page of its own beside `/blog`; `?l=123` is no language tag, so `/item?l=123` is not `/item?l=de` (which is `/item`).
        expect(findings.map((finding) => [finding.values.count, finding.values.listedEn])).toStrictEqual([
            [2, "/blog, /blog?page=2"],
            [2, "/item?l=123, /item?l=de"],
        ]);
    });

    it("stays silent when every title is different, and ignores pages without a title", () => {
        expect(
            runRules(
                [titleDuplicate],
                scan([pageAt("/", "<title>A</title>"), pageAt("/a", "<title>B</title>"), pageAt("/b", "<p>x</p>"), pageAt("/c", "<p>y</p>")]),
            ),
        ).toStrictEqual([]);
    });

    it("cuts a long title to the quote limit, and keeps a backtick of the title out of the code span", () => {
        const long = "x".repeat(300);
        const findings = runRules([titleDuplicate], scan([pageAt("/", `<title>${long}</title>`), pageAt("/a", `<title>${long}</title>`)]));
        const ticked = runRules([titleDuplicate], scan([pageAt("/", "<title>A `b` c</title>"), pageAt("/a", "<title>A `b` c</title>")]));

        expect(String(findings[0]?.values.quote)).toHaveLength(200);
        expect(ticked[0]?.values.quote).toBe("A 'b' c");
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(titleDuplicate, [{ count: 2, listedDe: "/, /a", listedEn: "/, /a", quote: "Beratung" }])).toStrictEqual([]);
    });
});
