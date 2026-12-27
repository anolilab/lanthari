import { describe, expect, it } from "vitest";

import { exportFileName, exportText } from "@/lib/site-check/report/export-file";
import { toJsonReport } from "@/lib/site-check/report/json";
import { buildReport } from "@/lib/site-check/report/model";
import { SAMPLE_PAGES_CHECKED, SAMPLE_SCANNED_ON, SAMPLE_SITE, sampleFindings, sampleRules, sampleSteps } from "@/lib/site-check/report/sample";

const SAFE_NAME = /^[a-z\d.-]+$/i;
const TWO_SPACE_INDENT = /^\{\n {2}"counts": \{\n {4}"/;

const model = (locale: "de" | "en") =>
    buildReport(sampleFindings, {
        locale,
        pagesChecked: SAMPLE_PAGES_CHECKED,
        rules: sampleRules,
        scannedOn: SAMPLE_SCANNED_ON,
        site: SAMPLE_SITE,
        steps: sampleSteps,
    });

describe("the file name of the export", () => {
    it("is made of the site and the day of the check", () => {
        expect(exportFileName("shop.example.test", "2026-11-28")).toBe("site-check-shop.example.test-2026-11-28.json");
    });

    it.each([
        ["a slash", "example.test/a/b", "example.test-a-b"],
        ["dot segments", "../../etc/passwd", "etc-passwd"],
        ["a backslash and a drive", String.raw`C:\Windows\x`, "C-Windows-x"],
        ["spaces", "my\tshop .test", "my-shop-test"],
        ["accents", "bücher-café.example", "bucher-cafe.example"],
        ["other scripts", "例え.example", "example"],
        ["control characters", "a\u{0}b\nc\u{1F}d", "a-b-c-d"],
        ["a run of dots", "a...b", "a.b"],
        ["a very long name", `${"a".repeat(300)}.test`, "a".repeat(80)],
    ])("cleans %s", (_label, site, cleaned) => {
        const name = exportFileName(site, "2026-11-28");

        expect(name).toBe(`site-check-${cleaned}-2026-11-28.json`);
        expect(name).toMatch(SAFE_NAME);
        expect(name).not.toContain("..");
    });

    it.each(["", "///", "\t\n", "日本語", "..", "-.-"])("falls back to `site` when nothing is left of %j", (site) => {
        expect(exportFileName(site, "2026-11-28")).toBe("site-check-site-2026-11-28.json");
    });

    it("cleans the date the same way", () => {
        expect(exportFileName("example.test", "../2026")).toBe("site-check-example.test-2026.json");
        expect(exportFileName("example.test", "")).toBe("site-check-example.test-unknown.json");
    });
});

describe("the text of the export", () => {
    it.each(["de", "en"] as const)("reads back as the JSON report in %s", (locale) => {
        expect(toJsonReport(model(locale)).sources.length).toBeGreaterThan(0);
        expect(JSON.parse(exportText(model(locale)))).toStrictEqual(toJsonReport(model(locale)));
    });

    it("is indented with two spaces and ends with one newline", () => {
        const text = exportText(model("en"));

        expect(text).toMatch(TWO_SPACE_INDENT);
        expect(text.endsWith("}\n")).toBe(true);
        expect(text.endsWith("\n\n")).toBe(false);
    });
});
