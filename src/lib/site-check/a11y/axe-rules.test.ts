import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { AXE_VERSION, ruleMetadata } from "@/lib/site-check/a11y/axe-rules";

describe("the axe rule list", () => {
    it("is the one of the installed axe-core, so an upgrade that changes a rule is noticed", () => {
        expect(AXE_VERSION).toBe(axe.version);
        expect(ruleMetadata()).toStrictEqual(
            axe.getRules().map((rule) => {
                return { id: rule.ruleId, tags: [...rule.tags] };
            }),
        );
    });

    it("hands out a copy, so a caller cannot change the list", () => {
        const first = ruleMetadata();

        first[0]?.tags.push("changed");
        first.pop();

        expect(ruleMetadata()).toHaveLength(axe.getRules().length);
        expect(ruleMetadata()[0]?.tags).not.toContain("changed");
    });
});
