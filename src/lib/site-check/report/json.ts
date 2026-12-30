import type { Segment } from "@/lib/site-check/message";
import { anchorOf, itemsOf, urlsOf } from "@/lib/site-check/report/anchor";
import type { NotTestedItem, ReportFinding, ReportFix, ReportModel } from "@/lib/site-check/report/model";
import type { Basis, FindingLocation, FindingState, Group, Locale, RuleKind, Severity } from "@/lib/site-check/types";

/**
 * The report as data, for a CI job or another program. The shape is versioned: a field is added without a new version,
 * and a field is renamed or removed only with one. Texts are plain strings, with code spans in backticks, never markup.
 */

const JSON_REPORT_VERSION = 1;

/** How to fix a finding, in the report's language (the rule's recipe). */
interface JsonFix {
    change: string;
    examples: { code: string; language: string; note?: string }[];
    location: ReportFix["location"];
    requiresHumanReview: boolean;
    verify: string;
}

interface JsonFinding {
    /**
     * The finding's stable name across runs and report languages: `ruleId`, or `ruleId|item|item` with the items it names
     * (`report/anchor.ts`). Added without a new schema version.
     */
    anchor: string;
    basis: Basis[];

    /**
     * The other pages the finding was compared with, at most 20: the pages that share its title. The finding is judged again
     * only when its page and these were read again. Only on a finding about a page. Added without a new schema version.
     */
    comparedWith?: string[] | undefined;
    /** How to fix it, when its rule has a recipe. Never on a fine finding. Added without a new schema version. */
    fix?: JsonFix | undefined;
    group: Group;
    id: string;
    /** What the finding names: the code spans of the observation, sorted and each once. Added without a new schema version. */
    items: string[];
    kind: RuleKind;
    /**
     * The address the finding's page was listed or requested under (a sitemap entry, a link), when it differs from `page`, which is
     * where the page ended up after its redirects. Only on a finding about a page. Added without a new schema version.
     */
    listedAs?: string | undefined;

    /**
     * Where the finding happened: the elements on their pages, at most 25, by page and position. They are no part of the
     * observation and so no part of `anchor`. Only on a finding that lists them. Added without a new schema version.
     */
    locations?: FindingLocation[] | undefined;
    /** How many places the finding has in all; larger than `locations.length` when the list is cut. Added without a new schema version. */
    locationsTotal?: number | undefined;
    needsLegalReview: boolean;
    observation: string;

    /**
     * The page the finding is about, as the address of the page read (`finalUrl`). A finding without it is about the site as a
     * whole and appears in every check. Only on a finding of a measured page. Added without a new schema version.
     */
    page?: string | undefined;
    recommendation: string;
    ruleId: string;
    severity: Severity;
    state: FindingState;
    stepKey: string;
    title: string;
    /** The items that are absolute http(s) addresses, then the pages of the finding's `locations`: the pages to look at. Added without a new schema version. */
    urls: string[];
}

interface JsonNotTested {
    /** The addresses a row of the exposed-files probe could not judge, when it names them. Added without a new schema version: a reader that does not know the field can ignore it. */
    addresses?: string[];
    group: Group;
    id: string;
    reason: string;

    /**
     * The code of the reason (`busy`, `rate-limited`, `too-large`, `browser-unavailable`, `no-shop` and others), `null` when the
     * rule gave none. Added without a new schema version: a reader that does not know the field can ignore it.
     */
    reasonCode: string | null;
    ruleId: string;
    state: "not-applicable" | "not-tested";
    title: string;
}

interface JsonReport {
    /**
     * The countries whose own rules were on when the report was made (`at`, `ch`). Missing when none was, and in every report made before the
     * flags existed. A reader of the report takes the rules as they were then, whatever is on now. Added without a new schema version.
     */
    areaRules?: ReportModel["areaRules"];
    counts: ReportModel["counts"];
    /** What the start page loaded before and after each consent choice the browser captured; missing without a browser step. */
    consentStates?: ReportModel["consentStates"];
    /**
     * True when the GDPR rules ran for a Swiss site because its owner said it is offered to people in the EU or observes them. Missing otherwise,
     * and in every report made before the setting existed. Added without a new schema version.
     */
    euTarget?: ReportModel["euTarget"];
    /** Findings to fix, most serious group and severity first, as in the report. */
    findings: JsonFinding[];
    /** Findings that are fine, in report order. */
    fine: JsonFinding[];
    /**
     * The legal area the site's owner stated when the report was made, when it is not Germany (`at`, `ch`): the law the rules were chosen for.
     * Missing means Germany, and so does every report made before the setting existed. Added without a new schema version.
     */
    legalArea?: ReportModel["legalArea"];
    locale: Locale;
    /** How far the results of a rule group reach, for the groups that have a result. */
    notes: ReportModel["notes"];
    notTested: JsonNotTested[];
    /** Legal page addresses the site's owner named, when this check read them; missing otherwise. */
    ownerLegalPages?: ReportModel["ownerLegalPages"];
    /** The privacy policy compared with the services the start page called; missing when no browser measured it. */
    policyServices?: ReportModel["policyServices"];

    /**
     * How much of the site the check read, as counts: the pages it knows of, the pages it read, the pages it chose but did not
     * get to and the sections of the site. Missing in a report made before the check chose pages from the site's page list.
     * Added without a new schema version.
     */
    pages?: ReportModel["pages"];
    pagesChecked: number | undefined;
    rulesAsOf: string;
    rulesVersion: number;
    scannedOn: string;
    schemaVersion: number;

    /**
     * The third-party hosts the start page called before any click in the cookie banner, by service, with the hosts the vendor registry
     * does not know listed apart, and the frames it asked for but did not load. `measured` is false when the browser step did not run or
     * the start page was not captured. Missing in a check that has no browser at all (the command line) and in a report made before
     * this field. Added without a new schema version.
     */
    services?: ReportModel["services"];
    site: string;

    /**
     * The sources of all findings, each once, in the report's order and language (the shape of `ReportModel["sources"]`).
     * Added without a new schema version: a reader of version 1 that does not know the field can ignore it.
     */
    sources: ReportModel["sources"];
    steps: ReportModel["steps"];
}

/** Text with code spans in backticks. */
const plain = (segments: Segment[]): string => segments.map((segment) => (segment.kind === "code" ? `\`${segment.value}\`` : segment.value)).join("");

const toJsonFix = (fix: ReportFix): JsonFix => {
    return {
        change: fix.change,
        examples: fix.examples.map((example) =>
            example.note === undefined
                ? { code: example.code, language: example.language }
                : { code: example.code, language: example.language, note: example.note },
        ),
        location: fix.location,
        requiresHumanReview: fix.requiresHumanReview,
        verify: fix.verify,
    };
};

const toJsonFinding = (finding: ReportFinding): JsonFinding => {
    const observation = plain(finding.observation);
    const items = itemsOf(observation);

    const base: JsonFinding = {
        anchor: anchorOf(finding.ruleId, observation),
        basis: finding.basis,
        group: finding.group,
        id: finding.id,
        items,
        kind: finding.kind,
        needsLegalReview: finding.needsLegalReview,
        observation,
        recommendation: plain(finding.recommendation),
        ruleId: finding.ruleId,
        severity: finding.severity,
        state: finding.state,
        stepKey: finding.stepKey,
        title: plain(finding.title),
        // The addresses in the observation's code spans, then the pages of the places: an axe rule names its first page in plain text, so its pages are the places'.
        urls: [...new Set([...urlsOf(items), ...urlsOf((finding.locations ?? []).map((location) => location.page))])],
    };

    // No key at all without a recipe, a page or a comparison: JSON drops an undefined value, and the export must read back as this object.
    return {
        ...base,
        ...(finding.comparedWith !== undefined && { comparedWith: finding.comparedWith }),
        ...(finding.fix !== undefined && { fix: toJsonFix(finding.fix) }),
        ...(finding.listedAs !== undefined && { listedAs: finding.listedAs }),
        ...(finding.locations !== undefined && { locations: finding.locations, locationsTotal: finding.locationsTotal ?? finding.locations.length }),
        ...(finding.page !== undefined && { page: finding.page }),
    };
};

const toJsonNotTested = (item: NotTestedItem): JsonNotTested => {
    return {
        ...(item.addresses !== undefined && { addresses: item.addresses }),
        group: item.group,
        id: item.id,
        reason: plain(item.reason),
        // JSON has no undefined: a missing code is written as null, so the key is always there and the text reads back as the report.
        // eslint-disable-next-line unicorn/no-null -- the JSON value for "none"
        reasonCode: item.reasonCode ?? null,
        ruleId: item.ruleId,
        state: item.state,
        title: plain(item.title),
    };
};

const toJsonReport = (model: ReportModel): JsonReport => {
    return {
        ...(model.areaRules !== undefined && { areaRules: model.areaRules }),
        counts: model.counts,
        ...(model.consentStates !== undefined && { consentStates: model.consentStates }),
        ...(model.euTarget !== undefined && { euTarget: model.euTarget }),
        findings: model.groups.flatMap((entry) => entry.findings.map((finding) => toJsonFinding(finding))),
        fine: model.fine.map((finding) => toJsonFinding(finding)),
        ...(model.legalArea !== undefined && { legalArea: model.legalArea }),
        locale: model.locale,
        notes: model.notes,
        notTested: model.notTested.map((item) => toJsonNotTested(item)),
        ...(model.ownerLegalPages !== undefined && { ownerLegalPages: model.ownerLegalPages }),
        ...(model.policyServices !== undefined && { policyServices: model.policyServices }),
        ...(model.pages !== undefined && { pages: model.pages }),
        pagesChecked: model.pagesChecked,
        rulesAsOf: model.rulesAsOf,
        rulesVersion: model.rulesVersion,
        scannedOn: model.scannedOn,
        schemaVersion: JSON_REPORT_VERSION,
        ...(model.services !== undefined && { services: model.services }),
        site: model.site,
        sources: model.sources,
        steps: model.steps,
    };
};

export type { JsonFinding, JsonFix, JsonNotTested, JsonReport };
export { JSON_REPORT_VERSION, toJsonReport };
