import { describe, expect, it } from "vitest";

import type { SettleInput, StoredFinding } from "../../lunora/lib/findings";
import { settleRun } from "../../lunora/lib/findings";
import { pageKey } from "../../lunora/lib/page-key";

/*
 * How one settlement orders its answer when the earlier check holds findings of every kind at once: ones about a page, ones that name
 * their places only, ones whose rule no longer applies, ones behind a rule the check could not test. `fixed`, the carried findings and
 * `findings` keep the order "findings about a page or the site first, then the ones that name places" whatever order the earlier check
 * listed them in.
 */

const url = (path: string): string => `https://kunde.example.de${path}`;
const keys = (...addresses: string[]): Set<string> => new Set(addresses.map((address) => pageKey(address)));
const place = (index: number): string => url(`/p/${String(index)}`);

const paged = (key: string, path: string, rest: Partial<StoredFinding> = {}): StoredFinding => {
    return { group: "technical", key, page: url(path), ruleId: `rule-${key}`, severity: "medium", title: key, ...rest };
};
const placed = (key: string, places: string[], rest: Partial<StoredFinding> = {}): StoredFinding => {
    return { group: "accessibility", key, places, ruleId: "a11y-violation", severity: "medium", title: key, ...rest };
};
const site = (key: string, rest: Partial<StoredFinding> = {}): StoredFinding => {
    return { group: "technical", key, ruleId: `rule-${key}`, severity: "low", title: key, ...rest };
};

const settle = (earlier: StoredFinding[], now: StoredFinding[], input: Partial<SettleInput>) =>
    settleRun({ at: 10, findings: earlier, rulesVersion: 3, runId: "r1" }, { findings: now, rulesVersion: 3 }, { judged: new Set<string>(), ...input });

describe("a settlement of an earlier check that holds every kind of finding, listed in mixed order", () => {
    const earlier = [
        paged("fixed-page", "/a"),
        placed("fixed-places", [place(1)]),
        paged("carried-page", "/b"),
        placed("carried-places", [place(2), place(3)]),
        site("applies-no-more", { ruleId: "law-elsewhere-rule" }),
        paged("unproven-page", "/c", { rulesChanged: true }),
        placed("untested-places", [place(4)], { ruleId: "a11y-logged-in-violation" }),
        site("fixed-site"),
        placed("noticed-places", [place(5)], { ruleId: "law-elsewhere-rule" }),
    ];
    const now = [site("brand-new")];
    const input: Partial<SettleInput> = {
        a11y: { scanned: keys(place(1), place(2), place(4), place(5)) },
        judged: new Set([url("/a"), url("/c")]),
        lawElsewhere: new Set(["law-elsewhere-rule"]),
        unreadRules: new Set(["a11y-logged-in-violation"]),
    };
    const result = settle(earlier, now, input);

    it("fixes the findings of a page or the site first, then the ones that name places", () => {
        expect(result.diff.fixed).toStrictEqual(["fixed-page", "unproven-page", "fixed-site", "fixed-places"]);
    });

    it("keeps the check's own findings first, then the carried ones in the same two groups", () => {
        expect(result.findings.map((finding) => finding.key)).toStrictEqual(["brand-new", "carried-page", "untested-places", "carried-places"]);
        // A finding of a rule the check could not test is settled as one about a page, whatever places it names: it is carried whole.
        expect(result.findings.map((finding) => finding.places)).toStrictEqual([undefined, undefined, [place(4)], [place(3)]]);
        expect([...result.carriedKeys]).toStrictEqual(["carried-page", "untested-places", "carried-places"]);
    });

    it("names the findings whose rule no longer applies apart from the fixed ones, and counts what is carried as unchanged", () => {
        expect(result.diff).toMatchObject({
            carried: 3,
            new: ["brand-new"],
            noLongerApplies: ["applies-no-more", "noticed-places"],
            rulesChanged: false,
            unchanged: 3,
        });
        expect(result.counts).toStrictEqual({ high: 0, low: 1, medium: 3 });
        expect([...result.unprovenKeys]).toStrictEqual(["unproven-page"]);
        expect([...result.pagedAnchors]).toStrictEqual(["fixed-page", "carried-page", "unproven-page"]);
    });
});

describe("a settlement of a finding that names places, with the pieces of the rotation given or not", () => {
    const earlier = [placed("open", [place(1), place(2), place(3)])];
    const none = { findings: [], rulesVersion: 3 };

    it("keeps every unscanned place when the rotation is not told, and drops the ones the rotation lost when it is", () => {
        const scanned = keys(place(9));

        expect(
            settleRun({ at: 1, findings: earlier, rulesVersion: 3, runId: "r1" }, none, { a11y: { scanned }, judged: new Set() }).findings[0]?.places,
        ).toStrictEqual([place(1), place(2), place(3)]);
        expect(
            settleRun({ at: 1, findings: earlier, rulesVersion: 3, runId: "r1" }, none, { a11y: { inRotation: keys(place(2)), scanned }, judged: new Set() })
                .findings[0]?.places,
        ).toStrictEqual([place(2)]);
        // An empty rotation drops all of them, and the finding is fixed.
        expect(
            settleRun({ at: 1, findings: earlier, rulesVersion: 3, runId: "r1" }, none, { a11y: { inRotation: new Set(), scanned }, judged: new Set() }).diff
                .fixed,
        ).toStrictEqual(["open"]);
    });

    it("reads a record only for a finding that forgot places", () => {
        const record = [{ key: pageKey(place(7)), lastScannedAt: 1, url: place(7) }];
        const forgot = [placed("open", [place(1)], { placesForgotten: true })];
        const scanned = keys(place(1));

        expect(
            settleRun({ at: 5, findings: forgot, rulesVersion: 3, runId: "r1" }, none, { a11y: { record, scanned }, judged: new Set() }).findings[0]?.places,
        ).toStrictEqual([place(7)]);
        expect(settleRun({ at: 5, findings: forgot, rulesVersion: 3, runId: "r1" }, none, { a11y: { scanned }, judged: new Set() }).diff.fixed).toStrictEqual([
            "open",
        ]);
        expect(
            settleRun({ at: 5, findings: earlier, rulesVersion: 3, runId: "r1" }, none, {
                a11y: { record, scanned: keys(place(1), place(2), place(3)) },
                judged: new Set(),
            }).diff.fixed,
        ).toStrictEqual(["open"]);
    });
});
