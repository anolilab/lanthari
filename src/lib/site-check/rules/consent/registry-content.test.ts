import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import {
    CASES,
    COUNTERPARTS,
    cookie,
    firstPartyRequest,
    reportedBy,
    request,
    runOwn,
    scenario,
    storageEntry,
    withoutEvaluator,
} from "@/lib/site-check/rules/consent/fixtures";
import { CONSENT_SOURCES, consentRulesHeader } from "@/lib/site-check/rules/consent/notice";
import consentRules, { CONSENT_RULES_HEADER, CONSENT_RULES_NOTE } from "@/lib/site-check/rules/consent/registry";
import consentSteps from "@/lib/site-check/rules/consent/steps";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { LOCALES } from "@/lib/site-check/types";

/**
 * Checks over the texts and the evidence of every consent rule: the German wording rules a machine can check, the
 * words a result must never use, the sources each rule cites, and for each rule a positive and a negative capture and
 * a check that the rule fails when its evaluator is replaced by one that finds nothing.
 */

const FIELDS = ["observation", "recommendation", "title"] as const;
const FORMAL_ADDRESS = /\b(?:du|dein\w*|Sie|Ihr\w*|Ihnen)\b/;
const COLON_HINGE = /: (?!\{)/;
const FORBIDDEN = /illegal|violat|unlawful|strictly necessary|unbedingt erforderlich|rechtswidrig|gesetzeswidrig|unzulässig|verstößt|verstoßen|rechtmäßig/i;
const RULE_FILES = import.meta.glob<{ default: { evaluate?: unknown; id?: string } }>(
    ["./*.ts", "!./*.test.ts", "!./fixtures.ts", "!./registry.ts", "!./shared.ts", "!./steps.ts"],
    {
        eager: true,
    },
);
/** The rules that only observe: no source, no legal review. */
const OBSERVATION_ONLY = new Set(["consent-frame-not-loaded", "consent-google-consent-denied-after-reject", "consent-gpc-signal"]);
/** The days a source of the consent rules was read: the first set of rules on the first, the Google Consent Mode rules on the second. */
const READ_ON_DATES = ["2026-11-27", "2026-12-06"];
const NOT_RUN = new Set(["not-applicable", "not-tested"]);

/** The rules every site is measured by. The Austrian ones (`onlyIn`) cite the sources of their own country, and the header and the German dates below are about these. */
const GERMAN_RULES = consentRules.filter((rule) => rule.onlyIn === undefined);

const textsOf = (rule: (typeof consentRules)[number]) =>
    LOCALES.flatMap((locale) =>
        FIELDS.map((field) => {
            return { field, locale, text: rule.messages[locale][field] };
        }),
    );

describe("consent rule registry", () => {
    it("holds the fourteen rules of plan 003, the rule that says what was not looked at, the three Google Consent Mode rules, the four Austrian rules and the two Swiss rules, each registered once", () => {
        const ids = consentRules.map((rule) => rule.id);

        expect(ids).toHaveLength(27);
        expect(new Set(ids).size).toBe(27);
        expect(GERMAN_RULES).toHaveLength(21);
        expect(ids.filter((id) => id.endsWith("-at")).sort()).toStrictEqual(Object.keys(COUNTERPARTS).sort());
        expect(ids.filter((id) => id.endsWith("-ch")).sort()).toStrictEqual(["consent-high-risk-question-ch", "consent-information-and-refusal-ch"]);
        expect(ids.every((id) => id.startsWith("consent-"))).toBe(true);
        expect(consentRules.every((rule) => rule.group === "consent")).toBe(true);
    });

    it("registers every rule file", () => {
        const registered = new Set(consentRules.map((rule) => rule.id));
        const defined = Object.values(RULE_FILES)
            .map((module) => module.default)
            .filter((value) => typeof value === "object" && typeof value.evaluate === "function")
            .map((value) => value.id);

        expect(defined).toHaveLength(27);

        for (const id of defined) {
            expect(registered.has(id ?? ""), `${id ?? "?"} is not in the registry`).toBe(true);
        }
    });

    it("only uses step keys that exist, with text in both languages", () => {
        const keys = new Set(consentSteps.map((step) => step.key));

        for (const rule of consentRules) {
            expect(keys.has(rule.stepKey), `${rule.id} uses the unknown step ${rule.stepKey}`).toBe(true);
        }

        for (const step of consentSteps) {
            for (const locale of LOCALES) {
                expect(step.title[locale].trim(), step.key).not.toBe("");
                expect(step.text[locale].trim(), step.key).not.toBe("");
            }
        }
    });
});

describe("consent rule wording", () => {
    it("is neutral in German, without du or Sie, colons that hinge a sentence, semicolons or straight quotes", () => {
        for (const rule of consentRules) {
            for (const field of FIELDS) {
                const text = rule.messages.de[field];

                expect(text, `${rule.id} ${field}`).not.toMatch(FORMAL_ADDRESS);
                expect(text, `${rule.id} ${field}`).not.toMatch(COLON_HINGE);
            }
        }

        for (const step of consentSteps) {
            expect(step.text.de, step.key).not.toMatch(FORMAL_ADDRESS);
            expect(step.text.de, step.key).not.toMatch(COLON_HINGE);
        }
    });

    it("never states a legal conclusion in either language", () => {
        const everyText = [
            ...consentRules.flatMap((rule) => textsOf(rule).map((entry) => `${rule.id} ${entry.locale} ${entry.field}\n${entry.text}`)),
            ...consentSteps.flatMap((step) => LOCALES.flatMap((locale) => [step.title[locale], step.text[locale]])),
            ...LOCALES.flatMap((locale) => [CONSENT_RULES_HEADER[locale], CONSENT_RULES_NOTE[locale]]),
        ];

        for (const text of everyText) {
            expect(text).not.toMatch(FORBIDDEN);
        }
    });

    it("keeps placeholders out of the title, which the report also fills for a rule that did not run", () => {
        for (const rule of consentRules) {
            expect(rule.messages.de.title, rule.id).not.toContain("{");
            expect(rule.messages.en.title, rule.id).not.toContain("{");
        }
    });

    it("states the guidance version, the newest read date of the rules, and says the Digital Omnibus is not applied", () => {
        const readDates = GERMAN_RULES.flatMap((rule) => rule.basis.map((entry) => entry.readOn ?? ""));
        let newest = "";

        for (const readOn of readDates) {
            if (readOn > newest) {
                newest = readOn;
            }
        }

        for (const locale of LOCALES) {
            expect(CONSENT_RULES_HEADER[locale]).toContain(`${locale === "de" ? "Stand" : "as of"} ${newest}`);
            expect(CONSENT_RULES_HEADER[locale]).toContain("2026-11-27");
            expect(CONSENT_RULES_HEADER[locale]).toContain("Version 1.2");
            expect(CONSENT_RULES_HEADER[locale]).toContain("Google");
            expect(CONSENT_RULES_NOTE[locale]).toContain("Digital Omnibus");
        }
    });

    it("lists a source with every read date a consent rule cites, so the header cannot lag behind a rule", () => {
        const listed = new Set(CONSENT_SOURCES.map((source) => source.readOn));

        for (const rule of GERMAN_RULES) {
            for (const entry of rule.basis) {
                expect(listed.has(entry.readOn ?? ""), `${rule.id} ${entry.reference}`).toBe(true);
            }
        }
    });

    it("moves the header date when a source with a newer read date is present", () => {
        const newer = [...CONSENT_SOURCES, { name: { de: "eine neuere Quelle", en: "a newer source" }, readOn: "2027-01-15" }];

        expect(consentRulesHeader(CONSENT_SOURCES, "en")).not.toContain("2027-01-15");
        expect(consentRulesHeader(newer, "en")).toContain("Rules as of 2027-01-15.");
        expect(consentRulesHeader(newer, "de")).toContain("Regeln mit Stand 2027-01-15.");
        expect(consentRulesHeader(newer, "en")).toContain("a newer source (read on 2027-01-15)");
        expect(consentRulesHeader(CONSENT_SOURCES, "de")).toContain("Regeln mit Stand 2026-12-06.");
    });

    it("has a complete catalog for every rule", () => {
        for (const rule of consentRules) {
            const samples = reportedBy(rule, CASES[rule.id]?.positive ?? scenario()).map((finding) => finding.values);

            expect(catalogProblems(rule, samples), rule.id).toStrictEqual([]);
        }
    });
});

describe("consent rule sources", () => {
    it("gives every rule a basis with an address and the date it was read, except the one that cites no source", () => {
        const entries = GERMAN_RULES.flatMap((rule) =>
            rule.basis.map((entry) => {
                return { entry, id: rule.id };
            }),
        );

        expect(consentRules.every((rule) => rule.basis.length > 0)).toBe(true);
        expect(GERMAN_RULES).toHaveLength(21);

        for (const { entry, id } of entries) {
            expect(READ_ON_DATES, id).toContain(entry.readOn);
        }

        const withUrl = entries.filter(({ id }) => !OBSERVATION_ONLY.has(id));

        for (const { entry, id } of withUrl) {
            expect(entry.url?.startsWith("https://"), `${id} ${entry.reference}`).toBe(true);
        }
    });

    it("marks every rule for legal review except the observation-only one", () => {
        for (const rule of consentRules) {
            expect(rule.needsLegalReview, rule.id).toBe(!OBSERVATION_ONLY.has(rule.id));
        }

        for (const id of OBSERVATION_ONLY) {
            expect(
                consentRules.find((rule) => rule.id === id)?.basis.map((entry) => entry.kind),
                id,
            ).toStrictEqual(["note"]);
        }
    });
});

describe("consent rule fixtures", () => {
    it("has a positive and a negative capture for every rule", () => {
        expect(new Set(Object.keys(CASES))).toStrictEqual(new Set(consentRules.map((rule) => rule.id)));
    });

    it.each(consentRules)("$id reports on its positive capture, stays silent on its negative one and fails without its evaluator", (rule) => {
        const { negative, positive } = CASES[rule.id] ?? { negative: scenario(), positive: scenario() };

        expect(reportedBy(rule, positive).length).toBeGreaterThan(0);
        expect(reportedBy(rule, negative)).toStrictEqual([]);
        expect(runOwn(withoutEvaluator(rule), positive)).toStrictEqual([]);
    });
});

describe("consent rule evidence", () => {
    const SECRET = ["sentinel", "value", "must", "not", "leak", "0123456789"].join("-");
    const LONG = "n".repeat(500);

    it("never returns a cookie or storage value and cuts every quoted value to 200 characters", () => {
        const capture = scenario(
            [
                [
                    "none",
                    "first-load",
                    {
                        cookies: [cookie(LONG, { domain: `${"d".repeat(300)}.example.test`, party: "third", value: SECRET })],
                        requests: [firstPartyRequest("first-load"), request(`${"h".repeat(300)}.vendor-example.test`)],
                        storage: [storageEntry(LONG, { value: SECRET })],
                    },
                ],
                [
                    "accept",
                    "after-click",
                    { cookies: [cookie("consent_id", { belongsToConsentTool: true, expires: 1_900_000_000, phase: "after-click", value: SECRET })] },
                ],
            ],
            { banner: { isRecognised: true, tool: "test-banner" } },
        );
        const findings = runRules(consentRules, capture);

        expect(findings.length).toBeGreaterThan(0);
        expect(JSON.stringify(findings)).not.toContain(SECRET);

        const quoted = findings.flatMap((finding) =>
            Object.entries(finding.values).map(([key, value]) => {
                return { id: `${finding.ruleId} ${key}`, length: String(value).length };
            }),
        );

        for (const { id, length } of quoted) {
            expect(length, id).toBeLessThanOrEqual(200);
        }
    });

    it("gives every result that did not run a reason code", () => {
        const notRun = runRules(consentRules, scenario([], { banner: { isRecognised: false } })).filter((finding) => NOT_RUN.has(finding.state));

        expect(notRun.length).toBeGreaterThan(0);
        expect(notRun.every((finding) => typeof finding.values.reason === "string")).toBe(true);
    });
});
