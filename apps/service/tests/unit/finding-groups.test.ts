import { describe, expect, it } from "vitest";

import type { AcrossRow } from "../../lunora/findings";
import { groupFindings } from "../../src/lib/finding-groups";

/** The list of observations cut into findings: the same rule on several websites is one entry. */

const row = (anchor: string, ruleId: string, siteId: string, extra: Partial<AcrossRow> = {}): AcrossRow => ({
    anchor,
    assigneeId: null,
    clientId: null,
    clientName: null,
    fresh: false,
    lastSeenAt: null,
    page: null,
    ruleId,
    runId: "run",
    severity: "high",
    siteId,
    siteName: siteId,
    status: "open",
    title: `Befund ${ruleId}`,
    ...extra,
});

describe("groupFindings", () => {
    it("puts the rows of one rule into one group, in the order the rule first appears", () => {
        const groups = groupFindings([row("a1", "r1", "s1"), row("b1", "r2", "s1"), row("a2", "r1", "s2")]);

        expect(groups.map((group) => [group.key, group.rows.map((entry) => entry.anchor)])).toStrictEqual([
            ["r1", ["a1", "a2"]],
            ["r2", ["b1"]],
        ]);
    });

    it("counts a website once, however many pages it has the finding on", () => {
        const [group] = groupFindings([row("a1", "r1", "s1"), row("a2", "r1", "s1"), row("a3", "r1", "s2")]);

        expect(group?.rows).toHaveLength(3);
        expect(group?.sites).toBe(2);
    });

    it("lists the clients once each, sorted, and none when no website has one", () => {
        const withClients = groupFindings([
            row("a1", "r1", "s1", { clientName: "Kunde C" }),
            row("a2", "r1", "s2", { clientName: "Kunde B" }),
            row("a3", "r1", "s3", { clientName: "Kunde B" }),
        ]);

        expect(withClients[0]?.clients).toStrictEqual(["Kunde B", "Kunde C"]);
        expect(groupFindings([row("a1", "r1", "s1")])[0]?.clients).toStrictEqual([]);
    });

    it("is new when any website has it as new", () => {
        expect(groupFindings([row("a1", "r1", "s1"), row("a2", "r1", "s2", { fresh: true })])[0]?.fresh).toBe(true);
        expect(groupFindings([row("a1", "r1", "s1")])[0]?.fresh).toBe(false);
    });

    it("has a status only when all its rows share it", () => {
        expect(groupFindings([row("a1", "r1", "s1", { status: "ignored" }), row("a2", "r1", "s2", { status: "ignored" })])[0]?.status).toBe("ignored");
        expect(groupFindings([row("a1", "r1", "s1"), row("a2", "r1", "s2", { status: "fixed" })])[0]?.status).toBeUndefined();
    });

    it("shows the higher severity when a rule rates itself differently", () => {
        expect(groupFindings([row("a1", "r1", "s1", { severity: "low" }), row("a2", "r1", "s2", { severity: "medium" })])[0]?.severity).toBe("medium");
    });

    it("is empty for no rows", () => {
        expect(groupFindings([])).toStrictEqual([]);
    });
});
