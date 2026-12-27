/**
 * The contract every rule module and the report build on. It is frozen: a change here is a change for all of them, so
 * it is made in one place and announced, never inside a rule module or the report.
 *
 * A rule looks at an input (HTTP responses for the search and technical rules) and returns results. A result carries
 * values for the placeholders in the rule's messages and never page content beyond the limits in `message.ts`.
 *
 * A rule's messages describe one outcome. A positive observation ("canonical on every page") is its own rule with the
 * severity `ok`, not a variant of the rule that reports the problem.
 */

import type { CountryArea, LegalArea } from "@/lib/site-check/legal-area";

type Locale = "de" | "en";

const LOCALES: ReadonlyArray<Locale> = ["de", "en"];

/** One group per rule plan, shown as a section of the report. */
type Group = "accessibility" | "ai" | "consent" | "legal-pages" | "performance" | "seo" | "shop" | "technical";

/** `ok` means nothing to fix; it is listed in the "already fine" section. */
type Severity = "high" | "low" | "medium" | "ok";

/** How the observation was made: proven by a request, suggested by a script, or a question for the site owner. */
type RuleKind = "heuristic" | "measured" | "owner-question";

/**
 * What came out of a rule. `not-tested` and `not-applicable` go to the "not tested" list with their reason, never into
 * the findings; `not-found-by-text-search` is worded as such, never as a verdict.
 */
type FindingState = "found" | "not-applicable" | "not-found-by-text-search" | "not-tested" | "ok" | "owner-question";

/** What a rule's severity rests on. `convention` means no primary source exists and the number is customary only. */
interface Basis {
    kind: "convention" | "guidance" | "note" | "statute";
    /** The date the source was read, as YYYY-MM-DD. */
    readOn?: string | undefined;
    /** The paragraph, section or page: "TDDDG § 25 Abs. 1", "Rz. 121-122", "Sitemaps documentation". */
    reference: string;

    /**
     * The reference in German, for a source that is English by origin (a W3C recommendation, a vendor's documentation) and
     * has a German report to appear in. Without it the German report shows `reference`.
     */
    referenceDe?: string | undefined;

    /**
     * The reference in English, for a source whose reference is a sentence and not a citation. A statute or guidance without
     * one is shown with the locator words turned into English and the abbreviations explained (`report/reference-en.ts`).
     */
    referenceEn?: string | undefined;
    url?: string | undefined;
}

/**
 * The text of one finding in one language. Templates use `{name}` for values and backticks for code spans; the
 * formatter in `message.ts` turns them into segments. Never HTML.
 */
interface MessageSet {
    observation: string;
    recommendation: string;
    title: string;
}

/** Values filled into message placeholders. They come from the scan and are untrusted text. */
type MessageValues = Record<string, number | string>;

/**
 * One place a finding happened: the page and the element on it. Page content, so the selector and the snippet are cut. It is
 * shown beside the observation and is not part of it, so it never enters the finding's key (`report/anchor.ts`).
 */
interface FindingLocation {
    /** The page the element is on, as `url` of the scanned page. */
    page: string;
    selector: string;
    /** The start of the element's markup; missing where the check reads selectors only. */
    snippet?: string | undefined;
}

/** What a rule's `evaluate` returns for one observation. */
interface RuleResult {
    /**
     * The other pages whose content this result also depends on, when it compares pages (the pages that share a title). The
     * service withholds "fixed" until the page and every one of these were read again.
     */
    comparedWith?: string[] | undefined;

    /** The places the observation names beyond its first one, capped; `locationsTotal` says how many there are in all. Never read by the key. */
    locations?: FindingLocation[] | undefined;
    /** How many places there are in all, when `locations` holds only some of them. */
    locationsTotal?: number | undefined;

    /**
     * The page this result is about, as `finalUrl` of the page read, when the result would be missing from a check that did not
     * read that page. A result without a page is about the site as a whole and appears in every check.
     */
    page?: string | undefined;
    /** Overrides the rule's severity for this result, for example `ok` for a positive observation. */
    severity?: Severity | undefined;
    state: FindingState;
    values: MessageValues;
}

/** Where a fix belongs, so a person or an agent with the site's code knows where to look. */
type FixLocation = "consent" | "content" | "hosting" | "html" | "legal" | "process" | "server";

/** A short, plain example of the change: HTML, an HTTP header, a generic server block. Never one framework's file. */
interface FixExample {
    code: string;
    language: string;
    note?: Record<Locale, string> | undefined;
}

/**
 * How to fix what a rule finds, for a person or a coding agent: static text in both languages, no placeholders, so it is the
 * same for every finding of the rule. Adding or editing a recipe changes no finding and does not bump the rules version.
 */
interface FixRecipe {
    /** What to change, in one or two sentences. Names the artifact (the `<head>`, a response header, the consent script). */
    change: Record<Locale, string>;
    /** Up to two examples, only where they remove ambiguity. */
    examples?: FixExample[] | undefined;
    location: FixLocation;
    /** The change needs a person who may decide it (a lawyer, a data-protection officer); an agent may draft, not approve. */
    requiresHumanReview?: boolean | undefined;
    /** How to confirm the change without Lanthari: something observable in the page, its source or its response. */
    verify: Record<Locale, string>;
}

interface RuleDefinition<Input> {
    /**
     * The legal areas the rule runs in; absent means the area decision of `rules/area-decisions.ts`, and a rule with none runs in
     * every area. A rule outside the site's area is reported as not applicable (`rules/run-rules.ts`).
     */
    appliesIn?: ReadonlyArray<LegalArea> | undefined;
    basis: Basis[];
    /**
     * The key of a text in `report/not-run.ts` (`LAW_ELSEWHERE_NOTES`) that words the "not applicable" row of this rule for a site outside its areas, when the generic
     * `law-elsewhere` text would say more than the check knows. The reason code stays `law-elsewhere`, so the settling of findings and the list of rules left out are unchanged.
     */
    elsewhereNote?: string | undefined;
    evaluate: (input: Input) => RuleResult[];
    /** How to fix a finding of this rule. Every rule that can report a finding has one (`rules/fix-coverage.test.ts`). */
    fix?: FixRecipe | undefined;
    group: Group;
    id: string;
    kind: RuleKind;
    messages: Record<Locale, MessageSet>;
    needsLegalReview: boolean;
    /**
     * Makes the rule an area-only one: a rule of the law of one country, which runs only when the site's legal area is in this list and the
     * area is also in the request's `areaRules` (the country's flag is on). In every other case it is skipped without a trace: no finding and
     * no "not applicable" row, so it is no part of the report, of the public rule counts (`rules/counts.ts`) or of `rules/area-decisions.ts`.
     * Set either this or `appliesIn`, never both.
     */
    onlyIn?: ReadonlyArray<CountryArea> | undefined;
    severity: Severity;
    /** The step in the report's priority list this rule belongs to; see `steps.ts`. */
    stepKey: string;
}

/** A result with its rule's fields attached, ready for the report. */
interface Finding {
    basis: Basis[];
    /** The pages this finding was compared with (`RuleResult.comparedWith`). */
    comparedWith?: string[] | undefined;
    group: Group;
    kind: RuleKind;
    /**
     * The address the page of this finding was listed or requested under (a sitemap entry, a link, a pinned path), when it differs
     * from `page`, which is where the page ended up after its redirects. The service's page list holds the listed address.
     */
    listedAs?: string | undefined;

    /** The places of the finding (`RuleResult.locations`). */
    locations?: FindingLocation[] | undefined;
    /** How many places there are in all (`RuleResult.locationsTotal`). */
    locationsTotal?: number | undefined;
    needsLegalReview: boolean;
    /** The page this finding is about (`RuleResult.page`). */
    page?: string | undefined;
    ruleId: string;
    severity: Severity;
    state: FindingState;
    stepKey: string;
    values: MessageValues;
}

/** One entry of the report's priority list. It appears only when a finding carries its key. */
interface StepDefinition {
    key: string;
    text: Record<Locale, string>;
    title: Record<Locale, string>;
}

const toFinding = <Input>(rule: RuleDefinition<Input>, result: RuleResult): Finding => {
    return {
        basis: rule.basis,
        ...(result.comparedWith !== undefined && { comparedWith: result.comparedWith }),
        group: rule.group,
        kind: rule.kind,
        ...(result.locations !== undefined &&
            result.locations.length > 0 && { locations: result.locations, locationsTotal: result.locationsTotal ?? result.locations.length }),
        needsLegalReview: rule.needsLegalReview,
        ...(result.page !== undefined && { page: result.page }),
        ruleId: rule.id,
        severity: result.severity ?? rule.severity,
        state: result.state,
        stepKey: rule.stepKey,
        values: result.values,
    };
};

export type {
    Basis,
    Finding,
    FindingLocation,
    FindingState,
    FixExample,
    FixLocation,
    FixRecipe,
    Group,
    Locale,
    MessageSet,
    MessageValues,
    RuleDefinition,
    RuleKind,
    RuleResult,
    Severity,
    StepDefinition,
};
export { LOCALES, toFinding };
