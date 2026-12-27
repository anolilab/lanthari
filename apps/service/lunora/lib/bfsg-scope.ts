/**
 * What the owner says about whether the BFSG applies to a site, and what that does to the accessibility findings.
 *
 * The mapping is made in one place: `runs.finish` passes the engine's report through `applyBfsgScope` before anything is stored, so the
 * run's findings and counts, the diff, the alerts and the stored report (and so the report view, the shared page, the exports and the
 * work order for an agent) all show the same severity and wording. The engine keeps reporting
 * the raw severity; the report keeps it too, as `engineSeverity`, on every finding the setting changed.
 *
 * The setting only moves the weight of a finding, never its identity: a finding's key comes from its rule and the items it names, so a
 * change of the setting makes nothing new and nothing fixed. A change applies from the next check of a page; a finding carried over from
 * an earlier check keeps what that check made of it, in the run and in the report alike, until its page is read again.
 *
 * Not legal advice: the answer is the owner's statement. § 1 Abs. 3 BFSG names the services the Act covers when they are provided to
 * consumers, § 3 Abs. 3 BFSG lifts § 3 Abs. 1 for micro-enterprises that offer services (§ 2 Nr. 17 BFSG: fewer than ten persons and at most
 * EUR 2 million turnover or balance sheet total). It does not name the information duty of § 14 Abs. 1 Nr. 2 with Anlage 3, so a
 * micro-enterprise's findings about that information keep their severity and say it is for the operator to clarify.
 */
import type { EngineFinding, EngineReport, Severity } from "./findings.js";
import { PROBE_RULES } from "./findings.js";
import { reportArea } from "./legal-area.js";

export const BFSG_SCOPES = ["applies", "micro-enterprise", "no-consumer-service", "unknown"] as const;

export type BfsgScope = (typeof BFSG_SCOPES)[number];

/** A site's answer; a site that never gave one is "weiß nicht". */
export const scopeOf = (site: { bfsgScope?: BfsgScope | undefined }): BfsgScope => site.bfsgScope ?? "unknown";

/** The owner says the BFSG does not apply: a micro-enterprise (§ 3 Abs. 3), or no service for consumers (§ 1 Abs. 3). */
export const isExempt = (scope: BfsgScope): boolean => scope === "micro-enterprise" || scope === "no-consumer-service";

/**
 * The rules whose finding is about a duty under the BFSG: a failure of a criterion (the axe results and the browser probes) and what the
 * Act asks to be published about it (the information page, § 14 Abs. 1 Nr. 2). Where the owner says the BFSG does not apply, these findings are
 * worded as recommended. Best practice, results that need a person to look and the notes about what could not be tested are not.
 */
export const DUTY_RULES: ReadonlySet<string> = new Set([...PROBE_RULES, "a11y-info-page-authority", "a11y-info-page-axe", "a11y-info-page-links", "a11y-info-page-missing", "a11y-info-page-requirements", "a11y-violation", "a11y-violation-wcag22"]);

const ACCESSIBILITY = "accessibility";

const LOWER: Record<Severity, Severity> = { high: "medium", low: "low", medium: "low" };

/** The findings about the information the Act asks to be published (§ 14 Abs. 1 Nr. 2 with Anlage 3). */
const isInformationRule = (ruleId: string): boolean => ruleId.startsWith("a11y-info-page-");

/**
 * The severity a finding gets under `scope`: one level lower in the accessibility group when the BFSG does not apply. A micro-enterprise is
 * exempt from § 3 Abs. 1 only (§ 3 Abs. 3 BFSG), not from the information duty of § 14, so the findings about the information stay as they are.
 */
export const scopedSeverity = (finding: { group: string; ruleId: string }, severity: Severity, scope: BfsgScope): Severity =>
    finding.group === ACCESSIBILITY && isExempt(scope) && !(scope === "micro-enterprise" && isInformationRule(finding.ruleId)) ? LOWER[severity] : severity;

type Locale = "de" | "en";

/**
 * The measured failures of a criterion: where the owner says the BFSG applies, only these name the duty. The heuristics (a person confirms them), the
 * information page (its duty is § 14 Abs. 1 Nr. 2 with Anlage 3, not § 3 Abs. 1) and the rest do not.
 */
const VIOLATION_RULES: ReadonlySet<string> = new Set(["a11y-focus-trap", "a11y-reflow-horizontal-scroll", "a11y-violation", "a11y-violation-wcag22"]);

/** The pieces of the sentence added to the recommendation of a finding: what the owner said and what the Act says, ruling on neither. No code spans, so no finding's key can move. */
const WORDS = {
    de: {
        applies:
            "Der Betreiber hat angegeben, dass das BFSG für diese Website gilt. Nach § 3 Abs. 1 BFSG müssen Dienstleistungen dann barrierefrei sein; ob und wie das für diese Beobachtung gilt (zum Beispiel nach §§ 16 und 17 BFSG), ist selbst zu klären.",
        disclaimer: "Das ist keine Rechtsberatung.",
        information: "Ob und wie das für die Informationen nach § 14 Abs. 1 Nr. 2 BFSG mit Anlage 3 gilt, ist selbst zu klären.",
        lowered: "Der Schweregrad ist deshalb um eine Stufe niedriger.",
        "micro-enterprise": "Der Betreiber hat angegeben, dass er ein Kleinstunternehmen ist, das Dienstleistungen anbietet: § 3 Abs. 1 BFSG gilt nach § 3 Abs. 3 BFSG nicht für ihn.",
        "no-consumer-service": "Der Betreiber hat angegeben, dass er keine Dienstleistung für Verbraucher anbietet: Das BFSG gilt nach § 1 Abs. 3 BFSG für Dienstleistungen, die für Verbraucher erbracht werden.",
        recommended: "Die Behebung ist empfohlen.",
    },
    en: {
        applies:
            "The operator stated that the BFSG applies to this website. Under § 3 (1) BFSG services must then be accessible; whether and how that holds for this observation (for example under §§ 16 and 17 BFSG) is for the operator to clarify.",
        disclaimer: "This is not legal advice.",
        information: "Whether and how that holds for the information under § 14 (1) no. 2 BFSG with Annex 3 is for the operator to clarify.",
        lowered: "The severity is therefore one level lower.",
        "micro-enterprise": "The operator stated that it is a micro-enterprise offering services: § 3 (1) BFSG does not apply to it under § 3 (3) BFSG.",
        "no-consumer-service": "The operator stated that it does not offer a service to consumers: under § 1 (3) BFSG the Act covers services provided to consumers.",
        recommended: "Fixing this is recommended.",
    },
} as const;

/**
 * What the owner's answer touches in an Austrian report, in place of the German sentences above: the BaFG sections quoted in the research notes
 * (§ 2 Abs. 2 Z 6, § 4 Abs. 3, § 6 Abs. 1, Anlage 1 3. Abschnitt lit. c, read on 2026-12-11 and 2026-12-13). The Anlage names the four principles
 * and no technical standard, so no sentence says that a failure of a criterion breaches the Act. The micro-enterprise information finding of the
 * BFSG has no Austrian counterpart: the rules about the information page do not run there.
 */
const AT_WORDS = {
    de: {
        applies:
            "Der Betreiber hat angegeben, dass das BaFG für diese Website gilt. Das BaFG gilt für Dienstleistungen im elektronischen Geschäftsverkehr, die für Verbraucher nach dem 28. Juni 2025 erbracht werden (§ 2 Abs. 2 Z 6 BaFG). Für Websites verlangt Anlage 1 (3. Abschnitt), sie wahrnehmbar, bedienbar, verständlich und robust zu gestalten, und nennt keine technische Norm wie WCAG. Ob und wie das für diese Beobachtung gilt, ist selbst zu klären.",
        "micro-enterprise":
            "Der Betreiber hat angegeben, dass er ein Kleinstunternehmen ist, das Dienstleistungen anbietet. Solche Kleinstunternehmen sind von den Barrierefreiheitsanforderungen nach § 4 Abs. 3 BaFG ausgenommen (§ 6 Abs. 1 BaFG).",
        "no-consumer-service":
            "Der Betreiber hat angegeben, dass er keine Dienstleistung für Verbraucher anbietet. Das BaFG gilt für Dienstleistungen im elektronischen Geschäftsverkehr, die für Verbraucher nach dem 28. Juni 2025 erbracht werden (§ 2 Abs. 2 Z 6 BaFG).",
    },
    en: {
        applies:
            "The operator stated that the BaFG applies to this website. The BaFG applies to services in electronic commerce that are provided to consumers after 28 June 2025 (§ 2 para. 2 item 6 BaFG). For websites, Annex 1 (section 3) asks that they be made perceivable, operable, understandable and robust, and it names no technical standard such as WCAG. Whether and how that holds for this observation is for the operator to clarify.",
        "micro-enterprise":
            "The operator stated that it is a micro-enterprise offering services. Such micro-enterprises are exempt from the accessibility requirements under § 4 para. 3 BaFG (§ 6 para. 1 BaFG).",
        "no-consumer-service":
            "The operator stated that it does not offer a service to consumers. The BaFG applies to services in electronic commerce that are provided to consumers after 28 June 2025 (§ 2 para. 2 item 6 BaFG).",
    },
} as const;

/** The country whose wording a report takes: the stamp the engine writes into a report of an Austrian site. Anything else is read as German, as before the stamp existed. */
const wordingOf = (report: Record<string, unknown>): "at" | "de" => (reportArea(report).area === "at" ? "at" : "de");

/** The note for a finding: "one level lower" only where the severity was lowered, and for a micro-enterprise's information finding only that § 3 Abs. 3 covers § 3 Abs. 1. */
const noteFor = (scope: Exclude<BfsgScope, "unknown">, locale: Locale, finding: { ruleId: string }, lowered: boolean, wording: "at" | "de" = "de"): string => {
    const words = wording === "at" ? { ...WORDS[locale], ...AT_WORDS[locale] } : WORDS[locale];

    if (scope === "applies") {
        return `${words.applies} ${words.disclaimer}`;
    }

    const tail = wording === "de" && scope === "micro-enterprise" && isInformationRule(finding.ruleId) ? [words.information] : [...(lowered ? [words.lowered] : []), words.recommended];

    return [words[scope], ...tail, words.disclaimer].join(" ");
};

const isSeverity = (value: unknown): value is Severity => value === "high" || value === "medium" || value === "low";

const withNote = (finding: EngineFinding, note: string): string => {
    const recommendation = finding["recommendation"];

    return typeof recommendation === "string" && recommendation !== "" ? `${recommendation} ${note}` : note;
};

/**
 * The engine's report as the site's setting makes it: the accessibility findings with their severity and wording, and the totals of the
 * report in step. The report of a site that answered "weiß nicht" (or never answered) comes back as the same object. A finding the
 * setting does not change is not touched; one it changes keeps the engine's severity as `engineSeverity`.
 */
export const applyBfsgScope = (report: EngineReport, scope: BfsgScope, locale: Locale): EngineReport => {
    // The report of a Swiss site whose Swiss rules were on: the answer is about the BFSG and the BaFG, and BehiG Art. 6 names neither an exemption nor a standard,
    // so the answer weighs nothing and adds no sentence. The report has already worded its accessibility sources and coverage by the BehiG.
    const { area, areaRules } = reportArea(report);

    if (scope === "unknown" || (area === "ch" && areaRules.includes("ch"))) {
        return report;
    }

    const counts = { ...report.counts };
    const wording = wordingOf(report);
    const findings = report.findings.map((finding): EngineFinding => {
        if (finding.group !== ACCESSIBILITY || !isSeverity(finding.severity)) {
            return finding;
        }

        const severity = scopedSeverity(finding, finding.severity, scope);
        const noted = scope === "applies" ? VIOLATION_RULES.has(finding.ruleId) : DUTY_RULES.has(finding.ruleId);

        if (severity === finding.severity && !noted) {
            return finding;
        }

        if (severity !== finding.severity) {
            counts[finding.severity] -= 1;
            counts[severity] += 1;
        }

        const recommendation = finding["recommendation"];

        return {
            ...finding,
            ...(severity === finding.severity ? {} : { engineSeverity: finding.severity }),
            // The wording as the engine sent it, so a reader that shows the finding under another answer can take the note off again.
            ...(noted ? { engineRecommendation: typeof recommendation === "string" ? recommendation : "", recommendation: withNote(finding, noteFor(scope, locale, finding, severity !== finding.severity, wording)) } : {}),
            severity,
        };
    });

    // The answer the report was made under travels with it: a finding carried into a later report is told apart from it (`lib/carried.ts`).
    return { ...report, bfsgScope: scope, counts, findings };
};

/** The answer a stored report was made under; a report without one was made for a site that had not answered. */
export const scopeOfReport = (report: Record<string, unknown>): BfsgScope => (BFSG_SCOPES.includes(report["bfsgScope"] as BfsgScope) ? (report["bfsgScope"] as BfsgScope) : "unknown");

/** The finding as the engine worded it: without the note a site's answer added. A finding the answer did not word comes back as it is. */
export const withoutScopeNote = (finding: EngineFinding): EngineFinding => {
    const { engineRecommendation, ...rest } = finding;

    if (typeof engineRecommendation !== "string") {
        return finding;
    }

    const restored: EngineFinding = { ...rest };

    if (engineRecommendation === "") {
        delete restored["recommendation"];
    } else {
        restored["recommendation"] = engineRecommendation;
    }

    return restored;
};
