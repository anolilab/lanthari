import { describe, expect, it } from "vitest";

import { anchorOf, itemsOf, urlsOf } from "@/lib/site-check/report/anchor";
import { JSON_REPORT_VERSION, toJsonReport } from "@/lib/site-check/report/json";
import { buildReport } from "@/lib/site-check/report/model";
import { SAMPLE_PAGES_CHECKED, SAMPLE_SCANNED_ON, SAMPLE_SITE, sampleFindings, sampleRules, sampleSteps } from "@/lib/site-check/report/sample";

const model = (locale: "de" | "en") =>
    buildReport(sampleFindings, {
        locale,
        pagesChecked: SAMPLE_PAGES_CHECKED,
        rules: sampleRules,
        scannedOn: SAMPLE_SCANNED_ON,
        site: SAMPLE_SITE,
        steps: sampleSteps,
    });

describe("the report as JSON", () => {
    it.each(["de", "en"] as const)("carries the whole report in %s as plain data", (locale) => {
        const report = toJsonReport(model(locale));

        expect(report).toMatchObject({
            locale,
            pagesChecked: SAMPLE_PAGES_CHECKED,
            scannedOn: SAMPLE_SCANNED_ON,
            schemaVersion: JSON_REPORT_VERSION,
            site: SAMPLE_SITE,
        });
        expect(report.findings.length + report.fine.length + report.notTested.length).toBe(sampleFindings.length);
        expect(report.counts.total).toBe(report.findings.length);
        expect(structuredClone(report)).toStrictEqual(report);
    });

    it("carries the page counts when the check has them, and leaves the field out of a report made without them", () => {
        const counts = { known: 168, notReached: 2, read: 60, sections: 9 };
        const withCounts = toJsonReport(
            buildReport(sampleFindings, {
                locale: "en",
                pages: counts,
                rules: sampleRules,
                scannedOn: SAMPLE_SCANNED_ON,
                site: SAMPLE_SITE,
                steps: sampleSteps,
            }),
        );

        expect(withCounts.pages).toStrictEqual(counts);
        expect("pages" in toJsonReport(model("en"))).toBe(false);
    });

    it("carries the page of a finding about one page and the pages it was compared with, and no key on a finding about the site", () => {
        const [first, second] = sampleFindings.filter((finding) => finding.state === "found");

        if (first === undefined || second === undefined) {
            throw new Error("The sample has no two findings");
        }

        const page = "https://example.test/a";
        const report = toJsonReport(
            buildReport([{ ...first, comparedWith: ["https://example.test/b"], page }, second], {
                locale: "en",
                rules: sampleRules,
                scannedOn: SAMPLE_SCANNED_ON,
                site: SAMPLE_SITE,
                steps: sampleSteps,
            }),
        );
        const about = report.findings.find((finding) => finding.ruleId === first.ruleId && finding.page === page);
        const sitewide = report.findings.find((finding) => finding.ruleId === second.ruleId);

        expect(about).toMatchObject({ comparedWith: ["https://example.test/b"], page });
        expect(sitewide !== undefined && "listedAs" in sitewide).toBe(false);
        expect(sitewide !== undefined && "page" in sitewide).toBe(false);
        expect(sitewide !== undefined && "comparedWith" in sitewide).toBe(false);
        expect(structuredClone(report)).toStrictEqual(report);
    });

    it("carries the address a page was listed under, next to the one it ended up at after redirects", () => {
        const [first] = sampleFindings.filter((finding) => finding.state === "found");

        if (first === undefined) {
            throw new Error("The sample has no finding");
        }

        const report = toJsonReport(
            buildReport([{ ...first, listedAs: "http://example.test/a", page: "https://example.test/a-new" }], {
                locale: "en",
                rules: sampleRules,
                scannedOn: SAMPLE_SCANNED_ON,
                site: SAMPLE_SITE,
                steps: sampleSteps,
            }),
        );

        expect(report.findings.find((finding) => finding.ruleId === first.ruleId)).toMatchObject({
            listedAs: "http://example.test/a",
            page: "https://example.test/a-new",
        });
    });

    it("writes every text as a string with code spans in backticks", () => {
        const report = toJsonReport(model("en"));
        const texts = [...report.findings, ...report.fine].flatMap((finding) => [finding.title, finding.observation, finding.recommendation]);

        expect(texts.every((text) => typeof text === "string" && text.length > 0)).toBe(true);
        expect(texts.some((text) => text.includes("`"))).toBe(true);
    });

    it.each(["de", "en"] as const)("carries the sources of the report in %s, each once", (locale) => {
        const { sources } = toJsonReport(model(locale));
        const keys = sources.map((source) => `${source.kind}|${source.reference}|${source.url ?? ""}`);

        expect(sources).toStrictEqual(model(locale).sources);
        expect(sources.length).toBeGreaterThan(0);
        expect(new Set(keys).size).toBe(keys.length);
        expect(sources.every((source) => !("referenceEn" in source))).toBe(true);
    });

    it("lists findings in the order of the report, most serious first within a group", () => {
        const report = toJsonReport(model("en"));
        const ids = report.findings.map((finding) => finding.id);

        expect(new Set(ids).size).toBe(ids.length);
        expect(report.findings.map((finding) => finding.group)).toStrictEqual(
            model("en").groups.flatMap((entry) => entry.findings.map((finding) => finding.group)),
        );
    });
});

/*
 * The anchor fixtures. The service repeats them word for word (`apps/service/tests/unit/findings.test.ts`), because it
 * computes the same anchor for reports stored before the engine sent one. Change both together.
 */
const ANCHOR_FIXTURES = [
    {
        anchor: "technical-security-headers-missing|Strict-Transport-Security|example.de",
        observation: "Die Startseite von `example.de` sendet keinen `Strict-Transport-Security`-Header.",
        ruleId: "technical-security-headers-missing",
    },
    {
        anchor: "seo-title-missing|https://example.de/preise",
        observation: "Die Seite `https://example.de/preise` hat keinen Titel.",
        ruleId: "seo-title-missing",
    },
    {
        anchor: "consent-storage-before-click|_ga|https://example.de/",
        observation: "Vor der Einwilligung setzt `https://example.de/` das Cookie `_ga`, und nach dem Neuladen wieder `_ga`.",
        ruleId: "consent-storage-before-click",
    },
    { anchor: "legal-imprint-missing", observation: "Kein Impressum gefunden.", ruleId: "legal-imprint-missing" },
] as const;

describe("the finding anchor", () => {
    it.each(ANCHOR_FIXTURES)("names $ruleId by its rule and items", ({ anchor, observation, ruleId }) => {
        expect(anchorOf(ruleId, observation)).toBe(anchor);
    });

    it("lists the items once and sorted, and the addresses among them", () => {
        const items = itemsOf(ANCHOR_FIXTURES[2].observation);

        expect(items).toStrictEqual(["_ga", "https://example.de/"]);
        expect(urlsOf(items)).toStrictEqual(["https://example.de/"]);
        expect(urlsOf(["example.de", "ftp://example.de/", "mailto:info@example.de"])).toStrictEqual([]);
    });

    it("is in every finding of the JSON report, the same in both languages", () => {
        const de = toJsonReport(model("de"));
        const en = toJsonReport(model("en"));
        const anchors = (report: typeof de) => [...report.findings, ...report.fine].map((finding) => [finding.id, finding.anchor]);

        expect([...de.findings, ...de.fine].every((finding) => finding.anchor === anchorOf(finding.ruleId, finding.observation))).toBe(true);
        expect(de.findings.every((finding) => finding.urls.every((url) => finding.items.includes(url)))).toBe(true);
        expect(anchors(de)).toStrictEqual(anchors(en));
    });
});

describe("fix recipes in the JSON report", () => {
    it("carries a finding's recipe as plain data, and none on a fine finding", () => {
        const recipe = {
            change: { de: "Den Header senden.", en: "Send the header." },
            examples: [{ code: "Strict-Transport-Security: max-age=31536000", language: "http" }],
            location: "server" as const,
            requiresHumanReview: true,
            verify: { de: "Die Antwort trägt ihn.", en: "The response carries it." },
        };
        const rules = sampleRules.map((rule) => {
            return { ...rule, fix: recipe };
        });
        const report = toJsonReport(
            buildReport(sampleFindings, {
                locale: "en",
                pagesChecked: SAMPLE_PAGES_CHECKED,
                rules,
                scannedOn: SAMPLE_SCANNED_ON,
                site: SAMPLE_SITE,
                steps: sampleSteps,
            }),
        );

        expect(report.findings[0]?.fix).toStrictEqual({
            change: "Send the header.",
            examples: [{ code: recipe.examples[0]?.code, language: "http" }],
            location: "server",
            requiresHumanReview: true,
            verify: "The response carries it.",
        });
        expect(report.fine.every((finding) => finding.fix === undefined)).toBe(true);
        expect(JSON.stringify(report.fine[0])).not.toContain('"fix"');
    });
});
