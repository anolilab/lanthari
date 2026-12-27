import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { AREA_ONLY_RULES } from "../../../../apps/service/lunora/lib/legal-area";
import { areaContext } from "@/lib/site-check/legal-area";
import { AREA_DECISIONS, effectiveArea } from "@/lib/site-check/rules/area-decisions";
import { pass, scan, scanned } from "@/lib/site-check/rules/a11y/fixture";
import accessibilityRules from "@/lib/site-check/rules/a11y/registry";
import { toJsonReport } from "@/lib/site-check/report/json";
import { buildReport } from "@/lib/site-check/report/model";
import { AT_ODR_EMAIL_SENTENCE, AT_STANDARD_LINE, BAFG_ANLAGE_1, basisFor, CH_ODR_EMAIL_SENTENCE } from "@/lib/site-check/rules/area-wording";
import { imprintHtml, site } from "@/lib/site-check/rules/legal/fixtures";
import legalRules from "@/lib/site-check/rules/legal/registry";
import { ODR_EMAIL_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { SERVICE_BASIS } from "@/lib/site-check/rules/a11y/shared";
import { STANDARD_LINE } from "@/lib/site-check/a11y/scope-questions";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { CASES, COUNTERPARTS, reportedBy, scenario } from "@/lib/site-check/rules/consent/fixtures";
import consentRules from "@/lib/site-check/rules/consent/registry";
import consentSteps from "@/lib/site-check/rules/consent/steps";
import { REGISTRIES } from "@/lib/site-check/rules/counts";
import { AT_ACCESSIBILITY_NOTE } from "@/lib/site-check/rules/notes";
import { BAFG_ANLAGE_1_LIT_C, DSB_ORDER_4B, ECG_5_1, MEDIENG_25, TKG_165_3, TKG_INFERENCE_SENTENCE } from "@/lib/site-check/rules/legal/sources";
import legalSteps from "@/lib/site-check/rules/legal/steps";
import type { Locale, RuleDefinition } from "@/lib/site-check/types";
import { LOCALES } from "@/lib/site-check/types";

/**
 * What every Austrian rule (`onlyIn: ["at"]`) has in common, across the consent group and the legal-pages group: the law gate of plan 032 (a
 * rule text cites only a section that was read and quoted in `rules/legal/sources.ts`, and states no verdict), the sentence about the
 * paragraph TKG 2021 § 165 Abs. 3 in every consent rule, and that the service's list of these rules is the engine's.
 */

const ALL = REGISTRIES.flat() as unknown as ReadonlyArray<RuleDefinition<never>>;
const AUSTRIAN = ALL.filter((rule) => rule.onlyIn?.includes("at"));
const CONSENT_AT = AUSTRIAN.filter((rule) => rule.group === "consent");

const FIELDS = ["observation", "recommendation", "title"] as const;
/** What a rule text says, with the recipe's text and the text of the step the rule points to. */
const textsOf = (rule: RuleDefinition<never>): string[] => [
    ...LOCALES.flatMap((locale) => FIELDS.map((field) => rule.messages[locale][field])),
    ...LOCALES.flatMap((locale) => (rule.fix === undefined ? [] : [rule.fix.change[locale], rule.fix.verify[locale]])),
    ...[...consentSteps, ...legalSteps]
        .filter((step) => step.key === rule.stepKey)
        .flatMap((step) => LOCALES.flatMap((locale) => [step.title[locale], step.text[locale]])),
];

/** The numbers after a paragraph sign in a text: "§ 165 Abs. 3" gives 165, "§ 5(1)" gives 5. */
const SECTION = /§\s?(\d+)/g;
const sectionsIn = (text: string): string[] => [...text.matchAll(SECTION)].map((match) => match[1] ?? "");

/** The sections that were read and are quoted in `sources.ts`: TKG § 165, ECG § 5, MedienG § 25. */
const QUOTED_SECTIONS = new Set(["165", "5", "25"]);
const OTHER_LAWS = /\b(?:TDDDG|TTDSG|DSK|DDG|TMG|BFSG|DSGVO|GDPR|UWG|BehiG|FMG)\b|Art\.\s?\d/;
const VERDICT =
    /violat|breach|non-?compliant|unlawful|illegal|rechtswidrig|unzulässig|verstößt|verstoßen|Verstoß|verletzt|gesetzeswidrig|abmahn|Bußgeld|penalt/i;
/** The wording of the exception that the consent texts must not repeat: it names what the Act calls "unbedingt erforderlich". */
const NECESSARY = /strictly necessary|unbedingt erforderlich/i;

const quotedIn = (text: string): string[] => [...text.matchAll(/„([^“]+)“/g)].map((match) => match[1] ?? "");

describe("the Austrian rules", () => {
    it("are these nine, and the service lists the same ones", () => {
        expect(AUSTRIAN.map((rule) => rule.id).sort()).toStrictEqual([
            "consent-added-without-click-at",
            "consent-reject-first-layer-at",
            "consent-storage-before-choice-at",
            "consent-third-party-before-choice-at",
            "legal-imprint-address-missing-at",
            "legal-imprint-conditional-ask-at",
            "legal-imprint-email-missing-at",
            "legal-imprint-link-not-found-at",
            "legal-media-disclosure-question-at",
        ]);
        // The service does not load the engine's rules: its copy must name the same rules and the same country, the Swiss ones included (`switzerland.test.ts`).
        expect(Object.fromEntries(ALL.filter((rule) => rule.onlyIn !== undefined).map((rule) => [rule.id, rule.onlyIn?.[0]]))).toStrictEqual(AREA_ONLY_RULES);
        expect(ALL.filter((rule) => rule.onlyIn !== undefined && !rule.onlyIn.includes("at") && !rule.onlyIn.includes("ch"))).toHaveLength(0);
    });

    it("are area-only and nothing else: no entry in the area decisions, no `appliesIn`, and each has a recipe and goes to legal review", () => {
        for (const rule of AUSTRIAN) {
            expect(rule.onlyIn, rule.id).toStrictEqual(["at"]);
            expect(rule.appliesIn, rule.id).toBeUndefined();
            expect(AREA_DECISIONS[rule.id], rule.id).toBeUndefined();
            expect(rule.fix, rule.id).toBeDefined();
            expect(rule.needsLegalReview, rule.id).toBe(true);
            expect(rule.fix?.requiresHumanReview, rule.id).toBe(true);
        }
    });

    it("cite only sections that were read and quoted, and name no law of another country", () => {
        for (const rule of AUSTRIAN) {
            for (const text of textsOf(rule)) {
                expect(
                    sectionsIn(text).filter((section) => !QUOTED_SECTIONS.has(section)),
                    `${rule.id}: ${text}`,
                ).toStrictEqual([]);
                expect(text, rule.id).not.toMatch(OTHER_LAWS);
            }

            for (const entry of rule.basis) {
                expect(entry.readOn, `${rule.id} ${entry.reference}`).toBe("2026-12-11");
                expect(entry.url, `${rule.id} ${entry.reference}`).toMatch(/^https:\/\/www\.ris\.bka\.gv\.at\//);
                expect(`${entry.reference} ${entry.referenceEn ?? ""}`, rule.id).toMatch(
                    /TKG 2021 § 165 Abs\. 3|ECG.*§ 5|MedienG|Datenschutzbehörde|Data protection authority/,
                );
            }
        }
    });

    it("state no verdict, in either language, and do not call the exception by the Act's own words", () => {
        for (const rule of AUSTRIAN) {
            for (const text of textsOf(rule)) {
                expect(text, `${rule.id}: ${text}`).not.toMatch(VERDICT);
                expect(text, `${rule.id}: ${text}`).not.toMatch(NECESSARY);
            }
        }
    });

    it("quote the Act and the decision verbatim: every quoted fragment of a consent text is in the source", () => {
        const sources = [TKG_165_3.consent, TKG_165_3.exception, DSB_ORDER_4B].join(" ");

        for (const rule of CONSENT_AT) {
            for (const locale of LOCALES) {
                for (const fragment of quotedIn(rule.messages[locale].observation)) {
                    // The decision's own words in „…“ are in the source; the English text quotes the German words as they are.
                    if (/[A-Z]/.test(fragment.charAt(0)) || fragment.includes(" ")) {
                        expect(sources, `${rule.id} ${locale}: ${fragment}`).toContain(fragment);
                    }
                }
            }
        }
    });

    it("keep the quotes in the sources as they were read", () => {
        expect(TKG_165_3.consent).toContain("aktiv und auf Grundlage von klaren und umfassenden Informationen");
        expect(DSB_ORDER_4B).toContain("optisch gleichwertige Option");
        expect(Object.keys(ECG_5_1)).toStrictEqual(["1", "2", "3", "4", "5", "6", "7"]);
        expect(MEDIENG_25.abs1).toContain("ständig leicht und unmittelbar auffindbar");
    });
});

describe("the Austrian consent rules", () => {
    it("say, in every recommendation, that § 165 Abs. 3 is read to cover cookies from the wording and a decision, not from the Act", () => {
        expect(CONSENT_AT).toHaveLength(4);

        for (const rule of CONSENT_AT) {
            for (const locale of LOCALES satisfies ReadonlyArray<Locale>) {
                expect(rule.messages[locale].recommendation, `${rule.id} ${locale}`).toContain(TKG_INFERENCE_SENTENCE[locale]);
            }
        }

        expect(TKG_INFERENCE_SENTENCE.de).toContain("nicht im Gesetz");
        expect(TKG_INFERENCE_SENTENCE.en).toContain("not stated in the Act");
    });

    it("name the paragraph, and the one rule of the data protection authority's decision says it rests on that one decision and does not judge how the buttons look", () => {
        for (const rule of CONSENT_AT) {
            expect(
                rule.basis.some((entry) => entry.reference.startsWith("TKG 2021 § 165 Abs. 3")),
                rule.id,
            ).toBe(true);
        }

        const reject = CONSENT_AT.find((rule) => rule.id === "consent-reject-first-layer-at");

        expect(reject?.basis[0]?.reference).toContain("Spruchpunkt 4 b");
        expect(reject?.basis[0]?.reference).toContain("keine gefestigte Praxis");
        expect(reject?.messages.de.recommendation).toContain("diese eine Entscheidung");
        expect(reject?.messages.de.recommendation).toContain("optisch gleichwertig");
        expect(reject?.messages.en.recommendation).toContain("this one decision");
        expect(reject?.messages.en.recommendation).toContain("not judged here");
    });

    it("do not say the exception was decided: the before-choice rules say it was not assessed", () => {
        for (const rule of CONSENT_AT.filter((entry) => entry.stepKey === "consent-before-click")) {
            expect(rule.messages.de.recommendation, rule.id).toContain("wurde nicht geprüft");
            expect(rule.messages.en.recommendation, rule.id).toContain("not assessed");
            // The exception is told with its condition, as the Act words it for the second case.
            expect(rule.messages.de.recommendation, rule.id).toContain("erforderlich ist, damit der Anbieter einen vom Nutzer ausdrücklich gewünschten Dienst");
            expect(rule.messages.en.recommendation, rule.id).toContain(
                "required so that the provider can make available a service the user has expressly asked for",
            );
        }
    });

    it("find what their German counterparts find on the same capture: the detection is the same", () => {
        for (const [id, german] of Object.entries(COUNTERPARTS)) {
            const at = consentRules.find((rule) => rule.id === id);
            const de = consentRules.find((rule) => rule.id === german);
            const positive = CASES[id]?.positive ?? scenario();

            expect(at?.evaluate, id).toBe(de?.evaluate);
            expect(
                reportedBy(at as never, positive).map((finding) => finding.values),
                id,
            ).toStrictEqual(reportedBy(de as never, positive).map((finding) => finding.values));
        }
    });
});

describe("a third-party host contacted before any click on an Austrian site", () => {
    const capture = CASES["consent-third-party-before-choice-at"]?.positive ?? scenario();
    const hostFindings = (areaRules: ReadonlyArray<"at">) =>
        runRules(consentRules, capture, areaContext({ area: "at", areaRules })).filter((finding) => finding.ruleId.startsWith("consent-third-party-before-"));

    it("is reported once, under the Austrian rule, when the Austrian rules are on; the German rule is shown as not applicable", () => {
        const findings = hostFindings(["at"]);

        expect(findings.map((finding) => [finding.ruleId, finding.state])).toStrictEqual([
            ["consent-third-party-before-click", "not-applicable"],
            ["consent-third-party-before-choice-at", "found"],
        ]);
    });

    it("is reported by the German rule alone, as before, when the Austrian rules are off", () => {
        expect(hostFindings([]).map((finding) => [finding.ruleId, finding.state])).toStrictEqual([["consent-third-party-before-click", "found"]]);
    });
});

describe("the recommendation of the closed dispute platform link", () => {
    const withLink = site({ imprint: imprintHtml({ extra: '<a href="https://ec.europa.eu/consumers/odr">Online-Streitbeilegung</a>' }) });
    const recommendation = (locale: Locale, legalArea?: "at" | "ch", areaRules: Array<"at" | "ch"> = []): string => {
        const context = areaContext({ area: legalArea, areaRules });
        const report = toJsonReport(
            buildReport(runRules(legalRules, withLink, context), {
                area: effectiveArea(context),
                locale,
                rules: legalRules,
                scannedOn: "2026-12-14",
                site: "example.test",
            }),
        );

        return report.findings.find((entry) => entry.ruleId === "legal-odr-link")?.recommendation ?? "";
    };

    it.each(LOCALES)("names no German statute in an Austrian or Swiss report with the country's rules on (%s)", (locale) => {
        expect(recommendation(locale, "at", ["at"])).toContain(AT_ODR_EMAIL_SENTENCE[locale]);
        expect(recommendation(locale, "ch", ["ch"])).toContain(CH_ODR_EMAIL_SENTENCE[locale]);

        for (const text of [recommendation(locale, "at", ["at"]), recommendation(locale, "ch", ["ch"])]) {
            expect(text).not.toMatch(/DDG/);
        }
    });

    it.each(LOCALES)("is the German sentence in a German report and when the country's rules are off (%s)", (locale) => {
        for (const text of [recommendation(locale), recommendation(locale, "at"), recommendation(locale, "ch"), recommendation(locale, "at", ["ch"])]) {
            expect(text).toContain(ODR_EMAIL_SENTENCE[locale]);
        }
    });

    it("cites only a section of the Austrian statute that the Austrian rules read", () => {
        expect(AT_ODR_EMAIL_SENTENCE.de).toContain(`ECG § 5 Abs. 1 Z 3`);
        expect(ECG_5_1[3]).toContain("elektronischen Postadresse");
        expect(sectionsIn(`${AT_ODR_EMAIL_SENTENCE.de} ${AT_ODR_EMAIL_SENTENCE.en}`).filter((section) => !QUOTED_SECTIONS.has(section))).toStrictEqual([]);
    });
});

describe("the note on accessibility in an Austrian report", () => {
    it("rests on the four principles Anlage 1 of the BaFG names and says the Act names no technical standard", () => {
        for (const principle of ["wahrnehmbar", "bedienbar", "verständlich", "robust"]) {
            expect(BAFG_ANLAGE_1_LIT_C).toContain(principle);
            expect(AT_ACCESSIBILITY_NOTE.de).toContain(principle);
        }

        expect(BAFG_ANLAGE_1_LIT_C).not.toMatch(/WCAG|EN 301 549/);
        expect(AT_ACCESSIBILITY_NOTE.de).toContain("keine technische Norm");
        expect(AT_ACCESSIBILITY_NOTE.en).toContain("names no technical standard");
        expect(`${AT_ACCESSIBILITY_NOTE.de} ${AT_ACCESSIBILITY_NOTE.en}`).not.toMatch(VERDICT);
    });

    it("is the text the service shows under the report's heading too, which keeps its own copy", () => {
        const view = readFileSync(new URL("../../../../apps/service/src/components/report/report-parts.tsx", import.meta.url), "utf8").replaceAll(/\s+/g, " ");

        expect(view).toContain(AT_ACCESSIBILITY_NOTE.de);
    });
});

describe("an accessibility report of an Austrian site with the Austrian rules on", () => {
    const violations = scan([
        scanned("/", "start", {
            baseline: pass({ violations: [{ id: "image-alt", impact: "critical", nodeCount: 1, nodes: [{ selector: "img.logo", snippet: "<img>" }] }] }),
        }),
    ]);
    const reportOf = (options: { areaRules?: ["at"] | []; legalArea?: "at" } = {}) => {
        const context = areaContext({ area: options.legalArea, areaRules: options.areaRules });

        return toJsonReport(
            buildReport(runRules(accessibilityRules, violations, context), {
                area: effectiveArea(context),
                locale: "de",
                rules: accessibilityRules,
                scannedOn: "2026-12-14",
                site: "example.test",
            }),
        );
    };
    const textOf = (value: unknown): string => JSON.stringify(value);

    it("shows the BaFG in place of the BFSG as the source of the findings, and names no technical standard in its reference", () => {
        const report = reportOf({ areaRules: ["at"], legalArea: "at" });
        const finding = report.findings.find((entry) => entry.ruleId === "a11y-violation");
        const references = finding?.basis.map((entry) => entry.reference) ?? [];

        expect(references).toContain(BAFG_ANLAGE_1.reference);
        expect(references.some((reference) => reference.startsWith("BFSG"))).toBe(false);
        expect(BAFG_ANLAGE_1.reference).toContain("keine technische Norm");
        expect(report.sources.map((entry) => entry.reference)).toContain(BAFG_ANLAGE_1.reference);
    });

    it("words the coverage line by the Act: the Annex names no technical standard, and the text never says a criterion breaches it", () => {
        const text = textOf(reportOf({ areaRules: ["at"], legalArea: "at" }));

        expect(text).toContain(AT_STANDARD_LINE.de);
        expect(text).not.toContain(STANDARD_LINE.de);
        expect(text.match(/.{60}BFSG.{60}/g) ?? []).toStrictEqual([]);
        expect(`${AT_STANDARD_LINE.de} ${AT_STANDARD_LINE.en}`).not.toMatch(VERDICT);
    });

    it.each([
        ["no country rules are on", { legalArea: "at" as const }],
        ["the list is empty", { areaRules: [] as [], legalArea: "at" as const }],
        ["the site is German", {}],
    ])("is the report it always was when %s: the BFSG as the source and the German line", (_name, options) => {
        const text = textOf(reportOf(options));

        expect(text).toContain("BFSG § 3 Abs. 1 mit BFSGV § 12 Nr. 3");
        expect(text).toContain(STANDARD_LINE.de);
        expect(text).not.toContain("BaFG Anlage 1");
    });

    it("swaps only the BFSG source of the rules that run everywhere, and leaves every other source as it is", () => {
        const wcag = accessibilityRules.find((rule) => rule.id === "a11y-violation")?.basis[0];

        expect(basisFor([SERVICE_BASIS, ...(wcag === undefined ? [] : [wcag])], ["at"])).toStrictEqual([BAFG_ANLAGE_1, wcag]);
        expect(basisFor([SERVICE_BASIS], [])).toStrictEqual([SERVICE_BASIS]);
        expect(BAFG_ANLAGE_1.readOn).toBe("2026-12-13");
        expect(BAFG_ANLAGE_1.url).toContain("Gesetzesnummer=20012316&Anlage=1");
    });
});
