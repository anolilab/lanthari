import { describe, expect, it } from "vitest";

import { withBatchPages } from "@/lib/site-check/a11y/batch-pages";
import { missingAccessibilityScan } from "@/lib/site-check/a11y/page";
import { GOOD_INFORMATION, scan, scanned, skipped } from "@/lib/site-check/rules/a11y/fixture";

const urlsOf = (joined: { pages: { url: string }[] }): string[] => joined.pages.map((page) => page.url.replace("https://example.test", ""));

describe(withBatchPages, () => {
    it("puts the pages of a batch after the sample's, in the order given, and keeps the sample's facts about the information page", () => {
        const sample = scan([scanned("/", "start"), scanned("/kontakt", "contact")], { information: GOOD_INFORMATION });
        const joined = withBatchPages(sample, [scanned("/b", "rotation"), scanned("/a", "rotation"), skipped("/c", "rotation", "deadline")]);

        expect(urlsOf(joined)).toStrictEqual(["/", "/kontakt", "/b", "/a", "/c"]);
        expect(joined.information).toBe(GOOD_INFORMATION);
        expect(joined.rules).toBe(sample.rules);
        expect(joined.axeVersion).toBe(sample.axeVersion);
    });

    it("drops a page whose address the sample has, however it is written, and keeps the sample's page; a page of the batch repeated is kept once", () => {
        const first = scanned("/kontakt", "contact");
        const sample = scan([scanned("/", "start"), first]);
        const joined = withBatchPages(sample, [
            scanned("/kontakt/", "rotation"),
            { ...scanned("/neu", "rotation"), url: "https://www.example.test/neu" },
            scanned("/neu", "rotation"),
        ]);

        expect(joined.pages[1]).toBe(first);
        expect(joined.pages.map((page) => page.url)).toStrictEqual(["https://example.test/", "https://example.test/kontakt", "https://www.example.test/neu"]);
    });

    it("leaves a sample that was scanned as it is when the batch adds nothing", () => {
        const sample = scan([scanned("/", "start")]);

        expect(withBatchPages(sample, [])).toBe(sample);
        expect(withBatchPages(sample, [scanned("/", "rotation")])).toBe(sample);
    });

    it("does not join to a scan that did not run: batches are never judged alone", () => {
        const missing = missingAccessibilityScan("browser-unavailable");

        expect(withBatchPages(missing, [scanned("/b", "rotation")])).toBe(missing);
    });
});
