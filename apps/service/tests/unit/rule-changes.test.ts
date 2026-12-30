import { describe, expect, it } from "vitest";

import { CURRENT_RULES_VERSION, RULE_CHANGES } from "../../src/content/rule-changes";

describe("rule changes", () => {
    it("lists the current rules version first, newest first, with every field filled", () => {
        expect(RULE_CHANGES[0]?.version).toBe(CURRENT_RULES_VERSION);
        expect(RULE_CHANGES.map((change) => change.date)).toEqual([...RULE_CHANGES.map((change) => change.date)].sort().reverse());

        for (const change of RULE_CHANGES) {
            expect(Number.isNaN(Date.parse(change.date))).toBe(false);
            expect(change.summary).not.toBe("");
            expect(change.effect).not.toBe("");
        }
    });
});
