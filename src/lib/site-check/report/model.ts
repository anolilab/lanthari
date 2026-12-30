import type { LegalPageOverrides, PageCounts } from "@/lib/site-check/http-types";
import type { CountryArea } from "@/lib/site-check/legal-area";
import type { Segment } from "@/lib/site-check/message";
import { formatMessage, truncateQuote } from "@/lib/site-check/message";
import { notRunReason } from "@/lib/site-check/report/not-run";
import type { ReportedConsentState, ReportedServices } from "@/lib/site-check/report/services";
import englishReference from "@/lib/site-check/report/reference-en";
import type { EffectiveArea } from "@/lib/site-check/rules/area-decisions";
import type { PolicyServicesReport } from "@/lib/site-check/rules/legal/services";
import { basisFor, messagesFor as wordedMessages } from "@/lib/site-check/rules/area-wording";
import { METHOD_NOTE } from "@/lib/site-check/rules/method-note";
import GROUP_NOTES, { COUNTRY_NOTES } from "@/lib/site-check/rules/notes";
import defaultSteps from "@/lib/site-check/steps";
import type {
    Basis,
    Finding,
    FindingLocation,
    FindingState,
    FixLocation,
    FixRecipe,
    Group,
    Locale,
    MessageSet,
    RuleKind,
    Severity,
    StepDefinition,
} from "@/lib/site-check/types";
import { RULES_AS_OF, RULES_VERSION } from "@/lib/site-check/version";

/**
 * The view model of the report: a pure function from findings to the sections the report shows. It has no React, no
 * Lingui and no DOM, so Vitest runs it in Node. Every text in it is a list of segments from `formatMessage`; the
 * components render them as text and `&lt;code>`, never as HTML.
 */

/** The cover shows at most this many high findings, then "and N more". */
const COVER_LIMIT = 6;

/** The order of the groups in the report. */
const GROUP_ORDER: ReadonlyArray<Group> = ["consent", "legal-pages", "shop", "accessibility", "performance", "seo", "ai", "technical"];

const SEVERITY_ORDER: Record<Severity, number> = { high: 0, low: 2, medium: 1, ok: 3 };

/** The letters in front of a finding's number: CS1, LE2, SE3. */
const ID_PREFIX: Record<Group, string> = {
    accessibility: "AC",
    ai: "AI",
    consent: "CS",
    "legal-pages": "LE",
    performance: "PE",
    seo: "SE",
    shop: "SH",
    technical: "TE",
};

const SOURCE_ORDER: Record<Basis["kind"], number> = { convention: 3, guidance: 1, note: 2, statute: 0 };

/** These states never become findings: they go to the "not tested" list with their reason. */
const NOT_RUN_STATES: ReadonlySet<FindingState> = new Set<FindingState>(["not-applicable", "not-tested"]);

/** A rule's fix recipe in the report's language. */
interface ReportFix {
    change: string;
    examples: { code: string; language: string; note: string | undefined }[];
    location: FixLocation;
    requiresHumanReview: boolean;
    verify: string;
}

interface ReportFinding {
    basis: Basis[];
    /** The other pages the finding was compared with (pages that share a title). Only on a finding about a page. */
    comparedWith?: string[] | undefined;
    /** How to fix it, when its rule has a recipe; never on a finding that is fine. */
    fix?: ReportFix | undefined;
    group: Group;
    /** A display id such as `SE2`, assigned after sorting; one rule may produce several findings. */
    id: string;
    kind: RuleKind;
    /** The address the finding's page was listed or requested under, when it differs from `page` (which is after redirects). */
    listedAs?: string | undefined;

    /**
     * Where the finding happened: the elements on their pages, at most 25, by page and position. Beside the observation, not in
     * it, so it is no part of the finding's key. `locationsTotal` is how many there are in all; the list is cut when it is smaller.
     */
    locations?: FindingLocation[] | undefined;
    locationsTotal?: number | undefined;
    needsLegalReview: boolean;
    observation: Segment[];
    /** The page the finding is about; missing on a finding about the site as a whole. */
    page?: string | undefined;
    recommendation: Segment[];
    ruleId: string;
    severity: Severity;
    state: FindingState;
    stepKey: string;
    title: Segment[];
}

/**
 * Why a rule did not run, when the report knows how to help. A rule names it with the value `reasonId`; the value
 * `consentTool` may carry a hint about the tool it thought it saw.
 */
type NotTestedReasonId = "banner-not-recognised";

const BANNER_NOT_RECOGNISED: NotTestedReasonId = "banner-not-recognised";

interface NotTestedItem {
    /** The addresses a row of the exposed-files probe could not judge, when it names them: what an earlier check found about exactly these stays open. */
    addresses?: string[] | undefined;
    /** The consent-tool hint of the scan, cut to one short line. */
    consentTool: string | undefined;
    group: Group;
    /** A key of its own, since one rule may report several results that did not run. */
    id: string;
    /** The rule's observation: why nothing was tested or why the rule does not apply. */
    reason: Segment[];
    /** The code of the reason, when the rule gave one (`NotRunReason`). A page or a program can act on it without reading the text. */
    reasonCode: string | undefined;
    reasonId: NotTestedReasonId | undefined;
    ruleId: string;
    state: "not-applicable" | "not-tested";
    title: Segment[];
}

interface ReportGroup {
    findings: ReportFinding[];
    group: Group;
}

interface ReportStep {
    /** The display ids of the findings that carry this step's key, in report order. */
    findingIds: string[];
    key: string;
    text: string;
    title: string;
}

interface ReportNote {
    group: Group;
    text: string;
}

interface ReportCounts {
    high: number;
    low: number;
    medium: number;
    ok: number;
    /** High, medium and low. Findings that are fine and tests that did not run are not part of it. */
    total: number;
}

interface ReportModel {
    /**
     * The countries whose own rules were on when the report was made (`BuildOptions.area`). Missing when none was: a report of a
     * German site, and one of a site of another area while no country flag was on.
     */
    areaRules?: ReadonlyArray<CountryArea> | undefined;
    counts: ReportCounts;
    /** The highest findings for page one. */
    cover: { items: ReportFinding[]; more: number };
    /** The groups that have any result, in report order: what the check covered. */
    coveredGroups: Group[];
    /**
     * True when the report was made for a Swiss site whose owner said it is offered to people in the EU or observes them, so that the GDPR rules ran
     * too (`BuildOptions.area`). Missing otherwise. A reader takes the rules as they were then, whatever the setting is now.
     */
    euTarget?: true | undefined;
    /** Findings that are fine, in report order. */
    fine: ReportFinding[];
    /** Findings to fix, grouped; a group without findings is absent. */
    groups: ReportGroup[];
    /** The legal area the report was made for, when it is not Germany. Missing means Germany: every report made before the setting existed. */
    legalArea?: CountryArea | undefined;
    locale: Locale;
    /** What a reader needs to know about how a group of rules works, for the groups that have a result. */
    notes: ReportNote[];
    notTested: NotTestedItem[];
    /** How much of the site the check read. Missing in a report made before the check chose pages from the site's page list. */
    pages?: PageCounts | undefined;
    pagesChecked: number | undefined;
    /** The date of the last change to the rules, as YYYY-MM-DD. */
    rulesAsOf: string;
    /** The version of the rule set; two reports with the same version used the same rules. */
    rulesVersion: number;
    /** The date of the scan, as YYYY-MM-DD. */
    scannedOn: string;
    /** What the start page loaded before and after each consent choice the browser captured. Missing when the browser step did not run. */
    consentStates?: ReportedConsentState[] | undefined;
    /** The legal page addresses the site's owner named, when this check read them in place of the page a link chose. Missing otherwise. */
    ownerLegalPages?: LegalPageOverrides | undefined;
    /** The privacy policy compared with the services the start page called; missing when no browser measured the start page. */
    policyServices?: PolicyServicesReport | undefined;
    /** The third-party hosts the start page called before any click, by service. Missing in a check that has no browser (the command line). */
    services?: ReportedServices | undefined;
    site: string;
    sources: Basis[];
    steps: ReportStep[];
}

/** What the model needs from a rule: its id, its messages and its fix recipe. A full `RuleDefinition` fits. */
interface RuleMessages {
    fix?: FixRecipe | undefined;
    id: string;
    messages: Record<Locale, MessageSet>;
}

const localizeFix = (fix: FixRecipe, locale: Locale): ReportFix => {
    return {
        change: fix.change[locale],
        examples: (fix.examples ?? []).map((example) => {
            return { code: example.code, language: example.language, note: example.note?.[locale] };
        }),
        location: fix.location,
        requiresHumanReview: fix.requiresHumanReview === true,
        verify: fix.verify[locale],
    };
};

interface BuildOptions {
    /**
     * What the rules that ran stand for (`effectiveArea`, `rules/area-decisions.ts`): the stamp of the report (`ReportModel.legalArea`, `areaRules`, `euTarget`)
     * and the countries whose own rules word it. Leave out for a report without an area, so a German report has no key for any of them.
     */
    area?: EffectiveArea | undefined;
    /** What the start page loaded before and after each consent choice; left out when the browser step did not run. */
    consentStates?: ReportedConsentState[] | undefined;
    locale: Locale;
    /** The legal page addresses the site's owner named, when this check read them; left out otherwise. */
    ownerLegalPages?: LegalPageOverrides | undefined;
    /** The privacy policy compared with the measured services; left out when no browser measured the start page. */
    policyServices?: PolicyServicesReport | undefined;
    pages?: PageCounts | undefined;
    pagesChecked?: number | undefined;
    /** Where finding messages come from; every finding's rule id must be in the list. */
    rules: ReadonlyArray<RuleMessages>;
    scannedOn: string;
    /** The third-party hosts the start page called before any click, by service. Left out of a check that has no browser (the command line). */
    services?: ReportedServices | undefined;
    site: string;
    /** Defaults to the report's own priority list in `steps.ts`. */
    steps?: ReadonlyArray<StepDefinition> | undefined;
}

interface Indexed {
    finding: Finding;
    index: number;
}

/** The notes the rule groups carry: how far their results reach, plus the notes of `countries`, the country rules that are on for the report's own area. */
const notesFor = (groups: ReadonlyArray<Group>, locale: Locale, countries: ReadonlyArray<CountryArea> = []): ReportNote[] => {
    const present = new Set(groups);

    return GROUP_ORDER.filter((group) => present.has(group)).flatMap((group) =>
        [...(GROUP_NOTES[group] ?? []), ...countries.flatMap((country) => COUNTRY_NOTES[country]?.[group] ?? [])].map((note): ReportNote => {
            return { group, text: note[locale] };
        }),
    );
};

const groupRank = (group: Group): number => GROUP_ORDER.indexOf(group);

const compareFindings = (a: Indexed, b: Indexed): number =>
    groupRank(a.finding.group) - groupRank(b.finding.group) ||
    SEVERITY_ORDER[a.finding.severity] - SEVERITY_ORDER[b.finding.severity] ||
    a.finding.ruleId.localeCompare(b.finding.ruleId) ||
    a.index - b.index;

const compareNotTested = (a: Indexed, b: Indexed): number =>
    groupRank(a.finding.group) - groupRank(b.finding.group) || a.finding.ruleId.localeCompare(b.finding.ruleId) || a.index - b.index;

const compareSources = (a: Basis, b: Basis): number => SOURCE_ORDER[a.kind] - SOURCE_ORDER[b.kind] || a.reference.localeCompare(b.reference);

/** A finding is fine when its severity or its state says so; the report never lists it as something to fix. */
const isFine = (finding: Finding): boolean => finding.severity === "ok" || finding.state === "ok";

/** Sorts a list the caller owns, in place and returns it. The project's TypeScript library has no `toSorted`. */
const sortInPlace = <T>(list: T[], compare: (a: T, b: T) => number): T[] => {
    list.sort(compare);

    return list;
};

/**
 * The basis with the reference in the report's language. A source with a reference of its own for the language shows it;
 * a statute or guidance without an English one is shown with its locator words in English and its abbreviations explained.
 */
const basisIn = ({ referenceDe, referenceEn, ...basis }: Basis, locale: Locale): Basis => {
    if (locale === "de") {
        return referenceDe === undefined ? basis : { ...basis, reference: referenceDe };
    }

    if (referenceEn !== undefined) {
        return { ...basis, reference: referenceEn };
    }

    return basis.kind === "statute" || basis.kind === "guidance" ? { ...basis, reference: englishReference(basis.reference) } : basis;
};

/** The sources of all findings, each once. When two findings read the same source on different days, the later date stays. */
const collectSources = (findings: ReadonlyArray<Finding>, locale: Locale): Basis[] => {
    const sources: Basis[] = [];
    const positions = new Map<string, number>();

    for (const { basis } of findings) {
        for (const source of basis) {
            const entry = basisIn(source, locale);
            const key = `${entry.kind}|${entry.reference}|${entry.url ?? ""}`;
            const position = positions.get(key);
            const known = position === undefined ? undefined : sources[position];

            if (position === undefined) {
                positions.set(key, sources.length);
                sources.push(entry);
            } else if (known && (entry.readOn ?? "") > (known.readOn ?? "")) {
                sources[position] = entry;
            }
        }
    }

    return sortInPlace(sources, compareSources);
};

const buildReport = (ruleFindings: ReadonlyArray<Finding>, options: BuildOptions): ReportModel => {
    const {
        area,
        consentStates,
        locale,
        ownerLegalPages,
        pages,
        pagesChecked,
        policyServices,
        rules,
        scannedOn,
        services,
        site,
        steps = defaultSteps,
    } = options;
    // The country rules that are on for the report's own area: only then are the sources and sentences worded by the country (`rules/area-wording.ts`).
    const countries = area?.countries ?? [];
    const findings =
        countries.length === 0 ? ruleFindings : ruleFindings.map((finding): Finding => ({ ...finding, basis: basisFor(finding.basis, countries) }));
    const messagesByRule = new Map(rules.map((rule) => [rule.id, wordedMessages(rule.messages[locale], locale, countries)]));
    const fixByRule = new Map(rules.flatMap((rule) => (rule.fix ? [[rule.id, localizeFix(rule.fix, locale)] as const] : [])));

    const messagesFor = (ruleId: string): MessageSet => {
        const messages = messagesByRule.get(ruleId);

        if (!messages) {
            throw new Error(`The report has no messages for the rule ${ruleId}`);
        }

        return messages;
    };

    const indexed = findings.map((finding, index): Indexed => {
        return { finding, index };
    });
    const shown = sortInPlace(
        indexed.filter(({ finding }) => !NOT_RUN_STATES.has(finding.state)),
        compareFindings,
    );
    const notRun = sortInPlace(
        indexed.filter(({ finding }) => NOT_RUN_STATES.has(finding.state)),
        compareNotTested,
    );

    const counters = new Map<Group, number>();
    const reportFindings = shown.map(({ finding }): ReportFinding => {
        const number = (counters.get(finding.group) ?? 0) + 1;
        const messages = messagesFor(finding.ruleId);

        counters.set(finding.group, number);

        const isFineFinding = isFine(finding);

        return {
            basis: finding.basis.map((entry) => basisIn(entry, locale)),
            ...(finding.comparedWith !== undefined && { comparedWith: finding.comparedWith }),
            fix: isFineFinding ? undefined : fixByRule.get(finding.ruleId),
            group: finding.group,
            id: `${ID_PREFIX[finding.group]}${String(number)}`,
            kind: finding.kind,
            ...(finding.listedAs !== undefined && { listedAs: finding.listedAs }),
            ...(finding.locations !== undefined && { locations: finding.locations, locationsTotal: finding.locationsTotal ?? finding.locations.length }),
            needsLegalReview: finding.needsLegalReview,
            observation: formatMessage(messages.observation, finding.values),
            ...(finding.page !== undefined && { page: finding.page }),
            recommendation: formatMessage(messages.recommendation, finding.values),
            ruleId: finding.ruleId,
            severity: isFineFinding ? "ok" : finding.severity,
            state: finding.state,
            stepKey: finding.stepKey,
            title: formatMessage(messages.title, finding.values),
        };
    });

    const problems = reportFindings.filter(({ severity }) => severity !== "ok");
    const fine = reportFindings.filter(({ severity }) => severity === "ok");
    const high = problems.filter(({ severity }) => severity === "high");
    const countOf = (severity: Severity): number => reportFindings.filter((finding) => finding.severity === severity).length;

    const coveredGroups = GROUP_ORDER.filter((group) => findings.some((finding) => finding.group === group));

    return {
        ...(area !== undefined && area.areaRules.length > 0 && { areaRules: area.areaRules }),
        counts: { high: countOf("high"), low: countOf("low"), medium: countOf("medium"), ok: fine.length, total: problems.length },
        cover: { items: high.slice(0, COVER_LIMIT), more: Math.max(0, high.length - COVER_LIMIT) },
        coveredGroups,
        ...(area?.euTarget !== undefined && { euTarget: area.euTarget }),
        ...(consentStates !== undefined && { consentStates }),
        fine,
        groups: GROUP_ORDER.map((group) => {
            return { findings: problems.filter((finding) => finding.group === group), group };
        }).filter((entry) => entry.findings.length > 0),
        ...(area?.legalArea !== undefined && { legalArea: area.legalArea }),
        locale,
        notes: notesFor(coveredGroups, locale, countries),
        ...(ownerLegalPages !== undefined && { ownerLegalPages }),
        ...(policyServices !== undefined && { policyServices }),
        notTested: notRun.map(({ finding }, position): NotTestedItem => {
            const messages = messagesFor(finding.ruleId);

            const { addresses, consentTool, reason: reasonCode, reasonId } = finding.values;

            return {
                ...(typeof addresses === "string" && addresses !== "" && { addresses: addresses.split("\n") }),
                consentTool: typeof consentTool === "string" ? truncateQuote(consentTool) : undefined,
                group: finding.group,
                id: `NT${String(position + 1)}`,
                // A rule that names a reason code gets the shared text for it; one that does not, and a note on the method, write their own observation.
                reason:
                    typeof reasonCode === "string" && reasonCode !== METHOD_NOTE
                        ? [{ kind: "text", value: notRunReason(reasonCode, locale, finding.values) }]
                        : formatMessage(messages.observation, finding.values),
                reasonCode: typeof reasonCode === "string" ? reasonCode : undefined,
                reasonId: reasonId === BANNER_NOT_RECOGNISED ? BANNER_NOT_RECOGNISED : undefined,
                ruleId: finding.ruleId,
                state: finding.state === "not-applicable" ? "not-applicable" : "not-tested",
                title: formatMessage(messages.title, finding.values),
            };
        }),
        pages,
        pagesChecked,
        rulesAsOf: RULES_AS_OF,
        rulesVersion: RULES_VERSION,
        scannedOn,
        ...(services !== undefined && { services }),
        site,
        // A rule left out for another country's law rests on nothing this report says, so a country's report does not list its source.
        sources: collectSources(countries.length === 0 ? findings : findings.filter((finding) => finding.state !== "not-applicable"), locale),
        steps: steps
            .map((step): ReportStep => {
                return {
                    findingIds: problems.filter((finding) => finding.stepKey === step.key).map((finding) => finding.id),
                    key: step.key,
                    text: step.text[locale],
                    title: step.title[locale],
                };
            })
            .filter((step) => step.findingIds.length > 0),
    };
};

export type {
    BuildOptions,
    NotTestedItem,
    NotTestedReasonId,
    ReportCounts,
    ReportFinding,
    ReportFix,
    ReportGroup,
    ReportModel,
    ReportNote,
    ReportStep,
    RuleMessages,
};
export { BANNER_NOT_RECOGNISED, buildReport, COVER_LIMIT, GROUP_ORDER };
