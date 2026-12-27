import { describe, expect, it } from "vitest";

import { formatMessage } from "@/lib/site-check/message";
import { anchorOf } from "@/lib/site-check/report/anchor";
import { scan, scanned } from "@/lib/site-check/rules/a11y/fixture";
import a11yOverlayWidget from "@/lib/site-check/rules/a11y/overlay-widget";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { runRules } from "@/lib/site-check/rules/run-rules";

const URL_OF_PAGE = "https://example.test/";

/** The observation as the report prints it: the code spans keep their backticks, as the key reads them. */
const formatted = (template: string, values: Record<string, number | string>): string =>
    formatMessage(template, values)
        .map((segment) => (segment.kind === "code" ? `\`${segment.value}\`` : segment.value))
        .join("");

describe("a11y-overlay-widget", () => {
    it("reports each widget as a low observation with the vendor and the page, and no statute", () => {
        const findings = runRules(
            [a11yOverlayWidget],
            scan([scanned("/")], {
                overlays: [
                    { url: URL_OF_PAGE, vendor: "UserWay" },
                    { url: `${URL_OF_PAGE}b`, vendor: "accessiBe" },
                ],
            }),
        );

        expect(findings.map(({ values }) => values)).toStrictEqual([
            { url: URL_OF_PAGE, vendor: "UserWay" },
            { url: `${URL_OF_PAGE}b`, vendor: "accessiBe" },
        ]);
        expect(findings[0]).toMatchObject({
            group: "accessibility",
            kind: "heuristic",
            needsLegalReview: false,
            ruleId: "a11y-overlay-widget",
            severity: "low",
            state: "found",
            stepKey: "a11y-overlay-widget",
        });
        expect(findings[0]?.basis.every((entry) => entry.kind === "guidance")).toBe(true);
    });

    it("makes the vendor the one code span, so the key is the rule and the vendor and does not move with the page", () => {
        const [finding] = runRules([a11yOverlayWidget], scan([scanned("/")], { overlays: [{ url: "https://example.test/a`b", vendor: "UserWay" }] }));

        expect(anchorOf(finding?.ruleId ?? "", formatted(a11yOverlayWidget.messages.en.observation, finding?.values ?? {}))).toBe(
            "a11y-overlay-widget|UserWay",
        );
        expect(anchorOf(finding?.ruleId ?? "", formatted(a11yOverlayWidget.messages.de.observation, finding?.values ?? {}))).toBe(
            "a11y-overlay-widget|UserWay",
        );
    });

    it("is not tested when no widget was found and the start page was not read, and still reports a widget the browser saw", () => {
        const gap = { reason: "timeout", url: URL_OF_PAGE };

        expect(
            runRules([a11yOverlayWidget], scan([], { overlays: [], overlaysGap: gap })).map((finding) => [finding.state, finding.values.reason]),
        ).toStrictEqual([["not-tested", "timeout"]]);
        expect(
            runRules([a11yOverlayWidget], scan([], { overlays: [{ url: URL_OF_PAGE, vendor: "EqualWeb" }], overlaysGap: gap })).map((finding) => finding.state),
        ).toStrictEqual(["found"]);
    });

    it("is silent without a widget, and for a scan that has no facts about overlays", () => {
        expect(runRules([a11yOverlayWidget], scan([scanned("/")], { overlays: [] }))).toStrictEqual([]);
        expect(runRules([a11yOverlayWidget], scan([scanned("/")]))).toStrictEqual([]);
    });

    it("also reports when the accessibility scan itself did not run: the widget is read from the page source", () => {
        const findings = runRules([a11yOverlayWidget], scan([], { notRun: "browser-unavailable", overlays: [{ url: URL_OF_PAGE, vendor: "EqualWeb" }] }));

        expect(findings.map((finding) => finding.state)).toStrictEqual(["found"]);
    });

    it("has a complete catalog, says it does not see a widget loaded after a consent choice, and gives no verdict on the site", () => {
        const values = { url: URL_OF_PAGE, vendor: "UserWay" };

        expect(catalogProblems(a11yOverlayWidget, [values])).toStrictEqual([]);
        expect(a11yOverlayWidget.messages.de.observation).toContain("erst nach einer Einwilligung geladen wird");
        expect(a11yOverlayWidget.messages.en.observation).toContain("only after a consent choice");
        expect(a11yOverlayWidget.messages.de.observation).toContain("Das ist keine Aussage über diese Website");
        expect(a11yOverlayWidget.messages.en.observation).toContain("no statement about this website");
    });

    it("quotes only what the cited sources say, and names them in its basis", () => {
        const references = a11yOverlayWidget.basis.map((entry) => entry.reference);

        expect(references.some((reference) => reference.startsWith("Bundesfachstelle Barrierefreiheit"))).toBe(true);
        expect(references.some((reference) => reference.startsWith("European Disability Forum"))).toBe(true);
        expect(a11yOverlayWidget.messages.en.observation).toContain("cannot make a website fully accessible");
        expect(a11yOverlayWidget.messages.en.observation).toContain("not a substitute for fixing the website itself");
        // The overlay rule has no statute behind it and so names none in its text.
        expect(`${a11yOverlayWidget.messages.de.observation} ${a11yOverlayWidget.messages.en.observation}`).not.toMatch(/BFSG|BehiG|BaFG/);
    });
});
