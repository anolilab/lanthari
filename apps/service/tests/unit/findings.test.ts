import { describe, expect, it } from "vitest";

import { anchorOf, atLeast, changeBetween, findingKey, isElsewhereReport, isSettled, itemsOf, parseEngineReport, PROBE_RULES, settleRun, storedFindings } from "../../lunora/lib/findings";
import { pageKey } from "../../lunora/lib/page-key";
import { scannedPagesOf } from "../../lunora/lib/settle-site";
import type { EngineReport } from "../../lunora/lib/findings";

const finding = (ruleId: string, observation: string, severity = "low") => ({ group: "g", id: "X1", observation, ruleId, severity, state: "found", title: ruleId });

describe("finding keys", () => {
    it("names the rule and the items in backticks", () => {
        expect(itemsOf("Cookie `_ga` auf `https://example.de/` gesetzt, `_ga` nochmal")).toEqual(["_ga", "https://example.de/"]);
        expect(findingKey(finding("cookie-before-consent", "Cookie `_ga` auf `https://example.de/`"))).toBe("cookie-before-consent|_ga|https://example.de/");
    });

    it("a changed number in the wording is not a new finding; a different page is", () => {
        const a = findingKey(finding("seo-meta-description-long", "Die Meta-Beschreibung von `https://example.de/` hat 186 Zeichen."));
        const b = findingKey(finding("seo-meta-description-long", "Die Meta-Beschreibung von `https://example.de/` hat 190 Zeichen."));
        const c = findingKey(finding("seo-meta-description-long", "Die Meta-Beschreibung von `https://example.de/kontakt` hat 190 Zeichen."));

        expect(a).toBe(b);
        expect(a).not.toBe(c);
    });

    it("a finding without items is keyed by its rule", () => {
        expect(findingKey(finding("technical-security-headers-missing", "Es fehlen Header."))).toBe("technical-security-headers-missing");
    });
});

/*
 * The engine's anchor fixtures, word for word (`src/lib/site-check/report/json.test.ts`): a report stored before the
 * engine sent `anchor` must get the same name from `findingKey`. Change both together.
 */
const ANCHOR_FIXTURES = [
    {
        anchor: "technical-security-headers-missing|Strict-Transport-Security|example.de",
        observation: "Die Startseite von `example.de` sendet keinen `Strict-Transport-Security`-Header.",
        ruleId: "technical-security-headers-missing",
    },
    { anchor: "seo-title-missing|https://example.de/preise", observation: "Die Seite `https://example.de/preise` hat keinen Titel.", ruleId: "seo-title-missing" },
    {
        anchor: "consent-storage-before-click|_ga|https://example.de/",
        observation: "Vor der Einwilligung setzt `https://example.de/` das Cookie `_ga`, und nach dem Neuladen wieder `_ga`.",
        ruleId: "consent-storage-before-click",
    },
    { anchor: "legal-imprint-missing", observation: "Kein Impressum gefunden.", ruleId: "legal-imprint-missing" },
] as const;

describe("the engine's anchor", () => {
    it.each(ANCHOR_FIXTURES)("findingKey agrees with the engine for $ruleId", ({ anchor, observation, ruleId }) => {
        expect(findingKey({ observation, ruleId })).toBe(anchor);
    });

    it("is used when the report carries it, and computed when an older report does not", () => {
        const sent = { ...finding("seo-title-missing", "Die Seite `https://example.de/a` hat keinen Titel."), anchor: "seo-title-missing|from-the-engine" };
        const old = finding("seo-title-missing", "Die Seite `https://example.de/a` hat keinen Titel.");

        expect(anchorOf(sent)).toBe("seo-title-missing|from-the-engine");
        expect(anchorOf(old)).toBe("seo-title-missing|https://example.de/a");
        expect(anchorOf({ ...old, anchor: "" })).toBe("seo-title-missing|https://example.de/a");
        expect(anchorOf({ ...old, anchor: 42 })).toBe("seo-title-missing|https://example.de/a");
    });
});

describe("settling a check against the one before", () => {
    const f = (key: string, extra: { comparedWith?: string[]; listedAs?: string; page?: string; rulesChanged?: boolean } = {}) => ({ group: "g", key, ruleId: "r", severity: "low" as const, title: key, ...extra });
    const before = (rulesVersion: number, ...findings: ReturnType<typeof f>[]) => ({ at: 100, findings, rulesVersion, runId: "run-1" });
    const now = (rulesVersion: number, ...findings: ReturnType<typeof f>[]) => ({ findings, rulesVersion });
    const nothingJudged = { judged: new Set<string>() };

    it("a first run has only new findings", () => {
        expect(settleRun(undefined, now(3, f("a"), f("b")), nothingJudged).diff).toEqual({ fixed: [], new: ["a", "b"], rulesChanged: false, unchanged: 0 });
    });

    it("lists new, fixed and unchanged", () => {
        expect(settleRun(before(3, f("a"), f("b"), f("c")), now(3, f("b"), f("c"), f("d")), nothingJudged).diff).toEqual({ fixed: ["a"], new: ["d"], rulesChanged: false, unchanged: 2 });
    });

    it("marks a rules-version change so new findings are not blamed on the site", () => {
        expect(settleRun(before(3, f("a")), now(4, f("a"), f("n")), nothingJudged).diff).toMatchObject({ new: ["n"], rulesChanged: true });
    });

    it("hands over everything the run and the finding states need together", () => {
        const settled = settleRun(before(7, f("a", { page: "/a" }), f("b", { page: "/b" }), f("s")), now(7, f("c", { page: "/c" })), { judged: new Set(["/a", "/c"]) });

        expect(settled.findings.map((entry) => entry.key)).toStrictEqual(["c", "b"]);
        expect(settled.carriedKeys).toStrictEqual(new Set(["b"]));
        expect(settled.pagedAnchors).toStrictEqual(new Set(["a", "b"]));
        expect(settled.counts).toStrictEqual({ high: 0, low: 2, medium: 0 });
        expect(settled.diff).toMatchObject({ carried: 1, fixed: ["a", "s"], new: ["c"] });
    });

    it("calls a finding fixed only when its page was judged and it is gone", () => {
        const result = settleRun(before(7, f("a", { page: "/a" }), f("b", { page: "/b" })), now(7), { judged: new Set(["/a"]) });

        expect(result.diff).toMatchObject({ carried: 1, fixed: ["a"], new: [], unchanged: 1 });
        expect(result.findings).toStrictEqual([{ ...f("b", { page: "/b" }), lastSeenAt: 100, lastSeenRunId: "run-1" }]);
    });

    it("carries a finding over several checks with the check that last saw it", () => {
        const first = settleRun(before(7, f("a", { page: "/a" })), now(7), nothingJudged);
        const second = settleRun({ at: 200, findings: first.findings, rulesVersion: 7, runId: "run-2" }, now(7), nothingJudged);

        expect(second.findings[0]).toMatchObject({ key: "a", lastSeenAt: 100, lastSeenRunId: "run-1" });
    });

    it("counts a finding as new only when it was not there the last time, and a carried one is there", () => {
        const result = settleRun(before(7, f("a", { page: "/a" })), now(7, f("a", { page: "/a" }), f("c", { page: "/c" })), { judged: new Set(["/a", "/c"]) });

        expect(result.diff).toMatchObject({ fixed: [], new: ["c"], unchanged: 1 });
        expect(settleRun(before(7, f("a", { page: "/a" })), now(7, f("a", { page: "/a" })), { judged: new Set(["/z"]) }).diff.new).toStrictEqual([]);
    });

    it("settles a finding stored under a language variant of an address by the page the check now names without it", () => {
        const stored = f("t", { page: "https://example.com/imprint?locale=de" });
        const compared = f("t2", { comparedWith: ["https://example.com/a?locale=de"], page: "https://example.com/b?locale=de" });

        // The check judged the pages by their key (no language parameter): the older spelling used to stay carried for ever.
        expect(isSettled(stored, new Set([pageKey("https://example.com/imprint")]))).toBe(true);
        expect(isSettled(stored, new Set(["https://example.com/imprint"]))).toBe(false);
        expect(isSettled(compared, new Set([pageKey("https://example.com/b"), pageKey("https://example.com/a")]))).toBe(true);
        expect(isSettled(compared, new Set([pageKey("https://example.com/b")]))).toBe(false);
        // A real content query is another page.
        expect(isSettled(f("p", { page: "https://example.com/list?page=2" }), new Set([pageKey("https://example.com/list")]))).toBe(false);
    });

    it("does not settle a finding that was compared with a page that was not judged", () => {
        const title = f("t", { comparedWith: ["/b"], page: "/a" });

        expect(isSettled(title, new Set(["/a"]))).toBe(false);
        expect(isSettled(title, new Set(["/a", "/b"]))).toBe(true);
        expect(settleRun(before(7, title), now(7), { judged: new Set(["/a"]) }).diff).toMatchObject({ carried: 1, fixed: [] });
    });

    it("keeps a finding about a page's links when the page was read but its links were not all answered, and closes it when they were", () => {
        const links = f("l", { listedAs: "/a", page: "/a#links" });
        const readOnly = settleRun(before(7, links), now(7), { judged: new Set(["/a"]) });
        const answered = settleRun(before(7, links), now(7), { judged: new Set(["/a", "/a#links"]) });
        const notRead = settleRun(before(7, links), now(7), nothingJudged);

        expect(readOnly.diff).toMatchObject({ carried: 1, fixed: [] });
        expect(notRead.diff).toMatchObject({ carried: 1, fixed: [] });
        expect(answered.diff).toMatchObject({ fixed: ["l"], new: [] });
        expect(answered.findings).toStrictEqual([]);
    });

    it("judges a finding without a page by whether it is gone, and a check without a page list judged no page", () => {
        expect(settleRun(before(7, f("s")), now(7), nothingJudged).diff).toMatchObject({ fixed: ["s"] });
        expect(settleRun(before(7, f("a", { page: "/a" })), now(7), nothingJudged).diff).toMatchObject({ carried: 1, fixed: [] });
    });

    it("closes the findings of a page that left the page list, by the address it was listed under", () => {
        const left = settleRun(before(7, f("a", { page: "/a" }), f("b", { page: "/b" }), f("c", { listedAs: "/c-listed", page: "/c-final" })), now(7), { isListed: (address) => address !== "/a" && address !== "/c-listed", judged: new Set() });

        expect(left.diff).toMatchObject({ carried: 1, fixed: ["a", "c"] });
        expect(left.findings.map((entry) => entry.key)).toStrictEqual(["b"]);
    });

    it("carries the findings of pages not read over a change of rules, marked, and counts none of them new", () => {
        const changed = settleRun(before(6, f("a", { page: "/a" })), now(7), nothingJudged);

        expect(changed.diff).toMatchObject({ carried: 1, fixed: [], rulesChanged: true });
        expect(changed.findings).toStrictEqual([{ ...f("a", { page: "/a" }), lastSeenAt: 100, lastSeenRunId: "run-1", rulesChanged: true }]);

        // The mark stays while the finding is carried, and the next check that reads the page with the finding does not call it new.
        const later = settleRun({ at: 200, findings: changed.findings, rulesVersion: 7, runId: "run-2" }, now(7), nothingJudged);

        expect(later.findings[0]).toMatchObject({ key: "a", lastSeenRunId: "run-1", rulesChanged: true });

        const read = settleRun({ at: 300, findings: later.findings, rulesVersion: 7, runId: "run-3" }, now(7, f("a", { page: "/a" })), { judged: new Set(["/a"]) });

        expect(read.diff).toMatchObject({ fixed: [], new: [], unchanged: 1 });
        expect(read.diff.carried).toBeUndefined();
        expect(read.findings[0]?.rulesChanged).toBeUndefined();
    });

    it("does not prove a finding fixed that was seen under older rules and is gone from a page read again", () => {
        const gone = settleRun(before(7, f("a", { page: "/a", rulesChanged: true }), f("b", { page: "/b" })), now(7), { judged: new Set(["/a", "/b"]) });

        expect(gone.diff.fixed).toStrictEqual(["a", "b"]);
        expect(gone.unprovenKeys).toStrictEqual(new Set(["a"]));
    });

    it("keeps the page and the pages compared with from the report, cutting an address that is too long rather than dropping it", () => {
        const long = "x".repeat(3000);
        const base = { counts: { high: 0, low: 3, medium: 0, ok: 0, total: 3 }, notTested: [], pagesChecked: 1, rulesVersion: 7, scannedOn: "2026-12-05", schemaVersion: 1 };
        const kept = storedFindings({
            ...base,
            findings: [
                { ...finding("r", "x `y`"), comparedWith: ["/b", 3, "/c"], listedAs: "/a-listed", page: "/a" },
                { ...finding("r", "x `z`"), page: long },
                { ...finding("r", "x `w`"), comparedWith: ["/b"], listedAs: "/ignored" },
            ],
        } as EngineReport);

        expect(kept[0]).toMatchObject({ comparedWith: ["/b", "/c"], listedAs: "/a-listed", page: "/a" });
        expect(kept[1]?.page).toBe(long.slice(0, 2048));
        expect("comparedWith" in (kept[2] ?? {})).toBe(false);
        expect("listedAs" in (kept[2] ?? {})).toBe(false);
    });
});

/*
 * The engine's `urlKey` fixtures (`src/lib/site-check/scan/scan.test.ts`): the page list's key must be the same as the engine's, so
 * a page the engine matches by key is found by the service by the same one. Change both together.
 */
describe("a page's key", () => {
    it.each([
        ["https://example.de/p1", "example.de/p1"],
        ["http://example.de/p1", "example.de/p1"],
        ["https://www.example.de/p1/", "example.de/p1"],
        ["https://WWW.Example.DE/p1//", "example.de/p1"],
        ["https://example.de/p1?a=1#fragment", "example.de/p1?a=1"],
        ["https://example.de/", "example.de"],
        ["https://example.de", "example.de"],
        ["https://example.de/p1?locale=de", "example.de/p1"],
        ["https://example.de/p1?LANG=en-GB&a=1", "example.de/p1?a=1"],
        ["https://example.de/p1?a=1&hl=de&b=%20x", "example.de/p1?a=1&b=%20x"],
        ["https://example.de/p1?language=de_AT&l=fr", "example.de/p1"],
        ["https://example.de/p1?page=2", "example.de/p1?page=2"],
        ["https://example.de/p1?id=7&q=de", "example.de/p1?id=7&q=de"],
        ["https://example.de/p1?l=123", "example.de/p1?l=123"],
        ["https://example.de/p1?lang=", "example.de/p1?lang="],
        ["/not-a-url", "/not-a-url"],
    ])("%s is %s", (address, key) => {
        expect(pageKey(address)).toBe(key);
    });
});

describe("severity and parsing", () => {
    it("compares against the site's minimum", () => {
        expect(atLeast("high", "medium")).toBe(true);
        expect(atLeast("low", "medium")).toBe(false);
        expect(atLeast("medium", "medium")).toBe(true);
    });

    it("keeps real observations and drops owner questions", () => {
        const report = { counts: { high: 0, low: 1, medium: 0, ok: 0, total: 1 }, findings: [finding("a", "x `y`"), finding("q", "q", "none")], notTested: [], pagesChecked: 1, rulesVersion: 3, scannedOn: "2026-11-30", schemaVersion: 1 } as EngineReport;

        expect(storedFindings(report).map((entry) => entry.ruleId)).toEqual(["a"]);
    });

    it("refuses anything that is not the report shape", () => {
        expect(parseEngineReport(null)).toBeUndefined();
        expect(parseEngineReport({ findings: [] })).toBeUndefined();
        expect(parseEngineReport({ counts: {}, findings: [], notTested: [], pagesChecked: 1, rulesVersion: 3, schemaVersion: 1 })).toBeDefined();
    });
});

describe("settling the findings of the browser probes", () => {
    const REFLOW = "a11y-reflow-horizontal-scroll";
    const FOCUS = "a11y-focus-trap";
    const f = (ruleId: string, page: string) => ({ group: "accessibility", key: `${ruleId}|${page}`, page, ruleId, severity: "medium" as const, title: ruleId });
    const before = (...findings: ReturnType<typeof f>[]) => ({ at: 100, findings, rulesVersion: 15, runId: "run-1" });
    const now = (...findings: ReturnType<typeof f>[]) => ({ findings, rulesVersion: 15 });
    const lists = (entries: Record<string, string[]>) => new Map(Object.entries(entries).map(([rule, pages]) => [rule, new Set(pages)]));
    // The page loader read the page and judged it for every other rule.
    const judged = new Set(["https://example.de/", "https://example.de/kontakt"]);

    it("carries a probe finding whose probe timed out, however well the page loader judged the page", () => {
        const result = settleRun(before(f(REFLOW, "https://example.de/")), now(), { judged, ruleJudged: lists({ [REFLOW]: [], [FOCUS]: ["https://example.de/"] }) });

        expect(result.diff).toMatchObject({ carried: 1, fixed: [], unchanged: 1 });
        expect(result.findings.map((entry) => entry.key)).toStrictEqual([`${REFLOW}|https://example.de/`]);
        expect(result.counts.medium).toBe(1);
    });

    it("fixes a probe finding when the probe judged its page and the finding is gone", () => {
        const result = settleRun(before(f(REFLOW, "https://example.de/")), now(), { judged: new Set(), ruleJudged: lists({ [REFLOW]: ["https://example.de/"] }) });

        expect(result.diff).toMatchObject({ fixed: [`${REFLOW}|https://example.de/`], new: [] });
        expect(result.findings).toStrictEqual([]);
    });

    it("settles each probe by its own list: a clean focus probe does not close what a timed-out reflow probe found", () => {
        const result = settleRun(before(f(REFLOW, "https://example.de/"), f(FOCUS, "https://example.de/")), now(), { judged, ruleJudged: lists({ [REFLOW]: [], [FOCUS]: ["https://example.de/"] }) });

        expect(result.diff.fixed).toStrictEqual([`${FOCUS}|https://example.de/`]);
        expect(result.diff.carried).toBe(1);
    });

    it("judges no page for a probe rule when the engine sent no lists, a page that was not probed, or a check without a page list", () => {
        const finding = f(FOCUS, "https://example.de/");

        expect(isSettled(finding, judged)).toBe(false);
        expect(isSettled(finding, judged, lists({}))).toBe(false);
        expect(isSettled(finding, judged, lists({ [FOCUS]: ["https://example.de/kontakt"] }))).toBe(false);
        expect(isSettled(finding, judged, lists({ [FOCUS]: ["https://example.de/"] }))).toBe(true);
        expect(settleRun(before(finding), now(), { judged: new Set() }).diff).toMatchObject({ carried: 1, fixed: [] });
    });

    it("leaves another rule's finding on the same page settled by the page loader", () => {
        const seo = { group: "seo", key: "seo-title-missing|https://example.de/", page: "https://example.de/", ruleId: "seo-title-missing", severity: "medium" as const, title: "t" };
        const result = settleRun(before(seo, f(REFLOW, "https://example.de/")), now(), { judged, ruleJudged: lists({ [REFLOW]: [] }) });

        expect(result.diff.fixed).toStrictEqual([seo.key]);
        expect(result.diff.carried).toBe(1);
    });

    it("compares two checks across a month without carrying a probe finding that is gone", () => {
        const diff = changeBetween({ findings: [f(REFLOW, "https://example.de/")], rulesVersion: 15 }, { findings: [], rulesVersion: 15 });

        expect(diff).toMatchObject({ fixed: [`${REFLOW}|https://example.de/`], unchanged: 0 });
    });

    it("names the eight probe rules", () => {
        expect([...PROBE_RULES].sort((a, b) => a.localeCompare(b, "en"))).toStrictEqual([
            "a11y-focus-hidden-element",
            "a11y-focus-not-visible",
            "a11y-focus-order-jump",
            "a11y-focus-order-visual",
            "a11y-focus-trap",
            "a11y-keyboard-unreachable",
            "a11y-reflow-horizontal-scroll",
            "a11y-text-spacing-clipped",
        ]);
    });
});

describe("the pages the accessibility scan scanned", () => {
    it("are read from the field of their own, then from the key an older engine used, and are missing when the scan did not run", () => {
        expect(scannedPagesOf({ a11yScanned: ["https://example.de/"], ruleJudged: { "a11y-scanned": ["https://example.de/old"] } })).toStrictEqual(["https://example.de/"]);
        expect(scannedPagesOf({ a11yScanned: [], ruleJudged: { "a11y-scanned": ["https://example.de/old"] } })).toStrictEqual([]);
        expect(scannedPagesOf({ ruleJudged: { "a11y-scanned": ["https://example.de/old"] } })).toStrictEqual(["https://example.de/old"]);
        expect(scannedPagesOf({ ruleJudged: { "a11y-focus-trap": ["https://example.de/"] } })).toBeUndefined();
        expect(scannedPagesOf(undefined)).toBeUndefined();
    });
});

describe("a report of an address that leads to another website", () => {
    const row = (reasonCode: string | null) => ({ group: "technical", id: "NT1", reason: "…", reasonCode, ruleId: "technical-site-elsewhere", state: "not-tested", title: "…" });

    it("is told by the reason code of its not-tested row, and by nothing else", () => {
        expect(isElsewhereReport({ notTested: [row("other-site")] })).toBe(true);
        expect(isElsewhereReport({ notTested: [row("rate-limited"), row(null)] })).toBe(false);
        expect(isElsewhereReport({ notTested: [] })).toBe(false);
    });

    it("settles no finding of the site as a whole when every rule of the check before is unread", () => {
        const before = { at: 1, findings: [{ group: "technical", key: "a|x", ruleId: "a", severity: "medium" as const, title: "A" }], rulesVersion: 3, runId: "r1" };
        const settled = settleRun(before, { findings: [], rulesVersion: 3 }, { judged: new Set(), unreadRules: new Set(["a"]) });

        expect(settled.diff).toMatchObject({ carried: 1, fixed: [], new: [] });
        expect(settled.findings.map((finding) => finding.key)).toEqual(["a|x"]);
    });
});
