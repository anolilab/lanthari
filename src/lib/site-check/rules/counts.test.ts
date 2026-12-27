import { readdirSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import renderModule from "@/cli/rule-counts";
import type { CountedRule } from "@/lib/site-check/rules/counts";
import { computeCounts, LAWS, REGISTRIES } from "@/lib/site-check/rules/counts";

const UNKNOWN_STATUTE = /NeuesG § 1/;
const RULES_DIRECTORY = new URL(".", import.meta.url);

const rule = (overrides: Partial<CountedRule> = {}): CountedRule => {
    return { basis: [{ kind: "statute", reference: "DSGVO Art. 13 Abs. 1" }], group: "legal-pages", id: "test-rule", severity: "medium", ...overrides };
};

describe("rule counts", () => {
    it("are what the service's generated file holds (run `pnpm rule-counts` after a rule changes)", () => {
        const file = readFileSync(new URL("../../../../apps/service/src/content/rule-counts.ts", import.meta.url), "utf8");

        expect(file).toBe(renderModule(computeCounts()));
    });

    it("count every rule of the registries that can report something, and none twice", () => {
        const counts = computeCounts();
        const reporting = REGISTRIES.flat().filter((candidate) => candidate.severity !== "ok" && candidate.onlyIn === undefined);
        const groupTotals = Object.values(counts.groups).reduce((sum, group) => sum + group.total, 0);

        expect(counts.total).toBe(reporting.length);
        expect(groupTotals).toBe(counts.total);
        expect(new Set(REGISTRIES.flat().map((candidate) => candidate.id)).size).toBe(REGISTRIES.flat().length);
        expect(Object.keys(counts.byLaw).every((law) => (LAWS as ReadonlyArray<string>).includes(law))).toBe(true);
    });

    it("hold every registry file under rules/", () => {
        const source = readFileSync(new URL("counts.ts", import.meta.url), "utf8");
        const directories = readdirSync(RULES_DIRECTORY, { withFileTypes: true })
            .filter((entry) => entry.isDirectory() && readdirSync(new URL(`${entry.name}/`, RULES_DIRECTORY)).includes("registry.ts"))
            .map((entry) => entry.name);

        expect(directories.length).toBeGreaterThan(0);

        for (const directory of directories) {
            expect(source, `${directory}/registry is not counted`).toContain(`@/lib/site-check/rules/${directory}/registry"`);
        }

        expect(source).toContain('@/lib/site-check/rules/registry"');
    });

    it("change when a rule is added, without any number being edited", () => {
        const before = computeCounts();
        const after = computeCounts([...REGISTRIES, [rule()]]);

        expect(after.total).toBe(before.total + 1);
        expect(after.byLaw.dsgvo).toBe((before.byLaw.dsgvo ?? 0) + 1);
        expect(after.groups["legal-pages"]?.total).toBe((before.groups["legal-pages"]?.total ?? 0) + 1);
    });

    it("leave out a rule that only reports `ok`, and count a rule once per law", () => {
        const counts = computeCounts([
            [
                rule({ id: "fine", severity: "ok" }),
                rule({
                    basis: [
                        { kind: "statute", reference: "TDDDG § 25 Abs. 1" },
                        { kind: "statute", reference: "TDDDG § 25 Abs. 2" },
                        { kind: "guidance", reference: "WCAG 2.1 Success Criteria" },
                        { kind: "guidance", reference: "RFC 7208 (SPF)" },
                    ],
                    id: "two-laws",
                }),
            ],
        ]);

        expect(counts.total).toBe(1);
        expect(counts.byLaw).toStrictEqual({ "bfsg-wcag": 1, tdddg: 1 });
    });

    it("stop on a statute that no law row names, so a new law is placed on purpose", () => {
        expect(() => computeCounts([[rule({ basis: [{ kind: "statute", reference: "NeuesG § 1" }] })]])).toThrow(UNKNOWN_STATUTE);
    });
});
