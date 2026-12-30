import { describe, expect, it } from "vitest";

import cookieRules from "@/lib/site-check/rules/cookies/registry";
import httpRules from "@/lib/site-check/rules/registry";

/**
 * Checks over the texts of every rule: the German wording rules a machine can check. The rules on an HTTP scan and the
 * rules on a cookie scan are two lists because their input differs, and both lists get the same checks.
 */

const FIELDS = ["observation", "recommendation", "title"] as const;
const FORMAL_ADDRESS = /\b(?:du|dein\w*|Sie|Ihr\w*|Ihnen)\b/;
const COLON_HINGE = /: (?!\{)/;
const SEARCH_AND_TECHNICAL = httpRules.filter((rule) => rule.group === "seo" || rule.group === "technical");
const EVERY_RULE = [...httpRules, ...cookieRules];

const RULE_FILES = import.meta.glob<{ default: { evaluate?: unknown; id?: string } }>(
    ["./*.ts", "../technical/*.ts", "../cookies/*.ts", "!./*.test.ts", "!../technical/*.test.ts", "!../cookies/*.test.ts"],
    { eager: true },
);

describe("search and technical rules", () => {
    it("are all registered", () => {
        const registered = new Set(EVERY_RULE.map((rule) => rule.id));
        const defined = Object.values(RULE_FILES)
            .map((module) => module.default)
            .filter((value) => typeof value === "object" && typeof value.evaluate === "function")
            .map((value) => value.id);

        expect(defined.length).toBeGreaterThan(30);

        for (const id of defined) {
            expect(registered.has(id ?? ""), `${id ?? "?"} is not in the registry`).toBe(true);
        }
    });

    it("use neutral wording in German, without du or Sie", () => {
        for (const rule of EVERY_RULE) {
            for (const field of FIELDS) {
                expect(rule.messages.de[field], `${rule.id} ${field}`).not.toMatch(FORMAL_ADDRESS);
            }
        }
    });

    it("do not hinge a German sentence on a colon", () => {
        for (const rule of EVERY_RULE) {
            for (const field of FIELDS) {
                expect(rule.messages.de[field], `${rule.id} ${field}`).not.toMatch(COLON_HINGE);
            }
        }
    });

    it("give every positive observation the severity ok and every finding another one", () => {
        for (const rule of SEARCH_AND_TECHNICAL) {
            expect(rule.id.startsWith("seo-") || rule.id.startsWith("technical-"), rule.id).toBe(true);
            expect(rule.severity === "ok", rule.id).toBe(
                rule.messages.en.recommendation.startsWith("Nothing to do") || rule.messages.en.recommendation === "Nothing to do.",
            );
        }
    });

    // The exposed-files rules cite the duty of security of processing (GDPR Art. 32, which the report swaps for the Swiss DSG Art. 8 with DSV Art. 1 to 3 on a Swiss site with the Swiss rules on) as the source of their observation. They state no verdict, and for that reason (a statute is named) they are marked for legal review and their fix needs a person to decide.
    const SECURITY_OF_PROCESSING = new Set([
        "technical-exposed-backup-file",
        "technical-exposed-config-file",
        "technical-exposed-directory-listing",
        "technical-exposed-repository",
        "technical-secret-in-script",
    ]);

    // Cookie rules differ on purpose: each cites the specification it follows with an address and the date it was read. A technical rule may do the same for a specification it read, and then gives both.
    it("name a basis for every rule and never claim a statute", () => {
        for (const rule of SEARCH_AND_TECHNICAL) {
            expect(rule.basis.length, rule.id).toBeGreaterThan(0);
            expect(
                rule.basis.every(
                    (entry) => (entry.kind !== "statute" || SECURITY_OF_PROCESSING.has(rule.id)) && (entry.url === undefined) === (entry.readOn === undefined),
                ),
                rule.id,
            ).toBe(true);
            // Only a rule that names a statute is marked for legal review, and every rule that does is one of the four.
            expect(rule.needsLegalReview, rule.id).toBe(rule.basis.some((entry) => entry.kind === "statute"));
            expect(rule.fix?.requiresHumanReview === true, rule.id).toBe(rule.needsLegalReview);
        }
    });
});
