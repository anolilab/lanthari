import { describe, expect, it } from "vitest";

import type { SettleInput, StoredFinding } from "../../lunora/lib/findings";
import { PROBE_RULES, settleRun } from "../../lunora/lib/findings";
import { pageKey } from "../../lunora/lib/page-key";

/*
 * A finding is closed as fixed only when the check judged its page, its rule and its place. Every other reason a finding is
 * missing from a check (the page was not scanned, the rotation skipped it, the page cap cut it, the rule could not be tested, the
 * rule does not apply to the site, a place was not scanned) must carry it, or close it as "no longer applies", and never call it
 * fixed. Each reason below is run against every shape of finding, so a new one that settles on "absent" fails here.
 */

const url = (path: string): string => `https://kunde.example.de${path}`;
const PROBE = [...PROBE_RULES][0] ?? "";
const OTHER = url("/other");

const shapes: Record<string, StoredFinding> = {
    "about a page": { group: "technical", key: "page", page: url("/a"), ruleId: "rule-page", severity: "medium", title: "page" },
    "about a page, compared with another": { comparedWith: [url("/b")], group: "technical", key: "pair", page: url("/a"), ruleId: "rule-pair", severity: "medium", title: "pair" },
    "of a browser probe": { group: "accessibility", key: "probe", page: url("/a"), ruleId: PROBE, severity: "medium", title: "probe" },
    "that names its places": { group: "accessibility", key: "places", places: [url("/a"), url("/b")], ruleId: "a11y-violation", severity: "medium", title: "places" },
};

/** `settleSite` always gives the browser scan's answer, an empty one when the scan did not run. */
const settle = (earlier: StoredFinding, input: Partial<SettleInput>) =>
    settleRun({ at: 10, findings: [earlier], rulesVersion: 3, runId: "r1" }, { findings: [], rulesVersion: 3 }, { a11y: { scanned: new Set<string>() }, judged: new Set<string>(), ...input });

/** What the check says when it did not judge the finding, by the reason. A reason that does not fit a shape returns `undefined`. */
const reasons: Record<string, (finding: StoredFinding) => Partial<SettleInput> | undefined> = {
    "the check got no usable list of pages": () => ({ judged: new Set() }),
    "the page was not read this time (rotation, page cap)": (finding) => (finding.page === undefined ? undefined : { judged: new Set([OTHER]), ruleJudged: new Map([[PROBE, new Set([OTHER])]]) }),
    "only the page it was compared with was read": (finding) => (finding.comparedWith === undefined ? undefined : { judged: new Set([finding.comparedWith[0] ?? ""]) }),
    "the page was read, the page it was compared with was not": (finding) => (finding.comparedWith === undefined ? undefined : { judged: new Set([finding.page ?? ""]) }),
    "the probe judged no page": (finding) => (finding.ruleId === PROBE ? { judged: new Set([finding.page ?? ""]), ruleJudged: new Map() } : undefined),
    "the rule could not be tested (the login did not work)": (finding) => ({ judged: new Set([finding.page ?? "", ...(finding.comparedWith ?? [])]), unreadRules: new Set([finding.ruleId]) }),
    "the probe could not read the address": (finding) => ({ judged: new Set([finding.page ?? "", ...(finding.comparedWith ?? [])]), unreadKeys: new Set([finding.key]) }),
    "the browser scan did not scan the places": (finding) => (finding.places === undefined ? undefined : { a11y: { scanned: new Set([pageKey(OTHER)]) } }),
};

describe("a finding that is missing from a check is not fixed unless the check judged it", () => {
    for (const [shape, finding] of Object.entries(shapes)) {
        describe(`a finding ${shape}`, () => {
            for (const [reason, input] of Object.entries(reasons)) {
                const given = input(finding);

                if (given === undefined) {
                    continue;
                }

                it(`is carried when ${reason}`, () => {
                    const { diff, findings } = settle(finding, given);

                    expect(diff.fixed).toStrictEqual([]);
                    expect(findings.map((entry) => entry.key)).toStrictEqual([finding.key]);
                });
            }

            it("is closed as no longer applying, not fixed, when the law of another area governs the site", () => {
                const { diff } = settle(finding, { a11y: { scanned: new Set([pageKey(finding.page ?? ""), ...(finding.places ?? []).map((place) => pageKey(place))]) }, judged: new Set([finding.page ?? "", ...(finding.comparedWith ?? [])]), lawElsewhere: new Set([finding.ruleId]) });

                expect(diff.fixed).toStrictEqual([]);
                expect(diff.noLongerApplies).toStrictEqual([finding.key]);
            });

            it("is fixed when the check judged everything it needs and it is gone (the control the cases above are measured against)", () => {
                const pages = new Set([finding.page ?? "", ...(finding.comparedWith ?? [])]);
                const scanned = new Set((finding.places ?? []).map((place) => pageKey(place)));
                const { diff } = settle(finding, { a11y: { scanned }, judged: pages, ruleJudged: new Map([[PROBE, pages]]) });

                expect(diff.fixed).toStrictEqual([finding.key]);
            });
        });
    }
});
