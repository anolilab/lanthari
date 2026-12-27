import { plainValues } from "@/lib/site-check/a11y/plain";
import { criteriaOfRule } from "@/lib/site-check/a11y/coverage";
import type { A11yImpact, A11yPage, A11yPass, A11yRuleResult, AccessibilityScan } from "@/lib/site-check/a11y/types";
import { placeSelector } from "@/lib/site-check/a11y/types";
import { truncateQuote } from "@/lib/site-check/message";
import type { Basis, FindingLocation, MessageValues, RuleResult, Severity } from "@/lib/site-check/types";

/** What the accessibility rules share: sorting axe results into classes, merging them across pages, and the sources. */

const READ_ON = "2026-11-27";

/** The source of the standard the check uses as its baseline. The BFSG and its ordinance name none (see the baseline line). */
const WCAG_BASIS: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "WCAG 2.1 Success Criteria at level A and AA, which EN 301 549 V3.2.1 clause 9 takes over",
    referenceDe: "WCAG 2.1, Erfolgskriterien der Stufen A und AA, die EN 301 549 V3.2.1 in Abschnitt 9 übernimmt",
    url: "https://www.w3.org/TR/WCAG21/",
};

/** The 2.2-only criteria come from the newer recommendation. */
const WCAG22_BASIS: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "WCAG 2.2 Success Criteria 2.5.8 and the other level A and AA criteria that WCAG 2.1 does not have",
    referenceDe: "WCAG 2.2, Erfolgskriterium 2.5.8 und die übrigen Kriterien der Stufen A und AA, die WCAG 2.1 nicht hat",
    url: "https://www.w3.org/TR/WCAG22/",
};

const AXE_BASIS: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "axe-core API documentation, result types and tags",
    referenceDe: "axe-core, API-Dokumentation zu Ergebnistypen und Tags",
    url: "https://github.com/dequelabs/axe-core/blob/develop/doc/API.md",
};

const BFSG_URL = "https://www.gesetze-im-internet.de/bfsg/BJNR297010021.html";

/** BFSG § 3 Abs. 1 with BFSGV § 12 Nr. 3: the duty that technical findings bear on. The statute names no standard. */
const SERVICE_BASIS: Basis = {
    kind: "statute",
    readOn: READ_ON,
    reference: "BFSG § 3 Abs. 1 mit BFSGV § 12 Nr. 3",
    url: BFSG_URL,
};

/** BFSG § 14 Abs. 1 Nr. 2 with Anlage 3 Nr. 1: the accessibility information. */
const INFORMATION_BASIS: Basis = {
    kind: "statute",
    readOn: READ_ON,
    reference: "BFSG § 14 Abs. 1 Nr. 2, Anlage 3 Nr. 1 d)",
    url: BFSG_URL,
};

/** BFSG Anlage 3 Nr. 1 c): the description of how the service meets the accessibility requirements. Read again on 2026-12-21, with the whole of Anlage 3. */
const INFORMATION_REQUIREMENTS_BASIS: Basis = {
    kind: "statute",
    readOn: "2026-12-21",
    reference: "BFSG § 14 Abs. 1 Nr. 2, Anlage 3 Nr. 1 c)",
    url: "https://www.gesetze-im-internet.de/bfsg/anlage_3.html",
};

/** BFSG § 32 (the consumer's application to the market-surveillance authority) and § 34 (the application for conciliation under § 16 BGG), read on 2026-12-21: the routes against a private provider. */
const bfsgRoute = (section: "§ 32" | "§ 34", paragraphs: string): Basis => {
    return {
        kind: "statute",
        readOn: "2026-12-21",
        reference: `BFSG ${section} ${paragraphs}`,
        url: `https://www.gesetze-im-internet.de/bfsg/__${section.slice(2)}.html`,
    };
};

/**
 * BGG § 12b Abs. 2: what the statement of a federal public body has to hold. It is a duty of those bodies, not of a provider under the BFSG: Anlage 3 of
 * the BFSG lists no such parts. The rules that use it say so, and take it as a model that a statement of a private provider may follow.
 */
const bggModel = (item: "Nr. 1" | "Nr. 2" | "Nr. 3", de: string, en: string): Basis => {
    return {
        kind: "guidance",
        readOn: "2026-12-21",
        reference: `BGG § 12b Abs. 2 ${item}`,
        referenceDe: `BGG § 12b Abs. 2 ${item} (Pflicht öffentlicher Stellen des Bundes, hier als Muster: ${de})`,
        referenceEn: `BGG § 12b para. 2 ${item} (a duty of federal public bodies, used here as a model: ${en})`,
        url: "https://www.gesetze-im-internet.de/bgg/__12b.html",
    };
};

const SEVERITY_BY_IMPACT: Record<A11yImpact, Severity> = { critical: "high", minor: "low", moderate: "medium", serious: "high" };
const IMPACT_ORDER: ReadonlyArray<A11yImpact> = ["critical", "serious", "moderate", "minor"];

type PassName = "baseline" | "bestPractice" | "wcag22";

/** The most places one finding lists. The count of affected elements stays the real total. */
const MAX_LOCATIONS = 25;

interface Merged {
    criteria: string;
    id: string;
    impact: A11yImpact | undefined;
    /** Every element the scan kept for the rule, by page and position, at most `MAX_LOCATIONS`. Not part of the observation's code spans, so not part of the key. */
    locations: FindingLocation[];
    nodes: number;
    pages: number;
    selector: string;
    snippet: string;
    url: string;
}

const rank = (impact: A11yImpact | undefined): number => (impact === undefined ? IMPACT_ORDER.length : IMPACT_ORDER.indexOf(impact));

const worse = (a: A11yImpact | undefined, b: A11yImpact | undefined): A11yImpact | undefined => (rank(b) < rank(a) ? b : a);

/** The scanned pages' results of one pass, with the page they came from. */
const passOf = (page: A11yPage, pass: PassName): A11yPass | undefined => (page.state === "scanned" ? page[pass] : undefined);

interface Entry {
    page: A11yPage;
    result: A11yRuleResult;
}

const entriesOf = (scan: AccessibilityScan, pass: PassName, kind: "incomplete" | "violations"): Entry[] =>
    scan.pages.flatMap((page) =>
        (passOf(page, pass)?.[kind] ?? []).map((result) => {
            return { page, result };
        }),
    );

/** The elements of an entry as places. The scan cut them already; a hand-written scan may not have. The selector is not cleaned further: axe writes attribute selectors that a copy must keep. */
const locationsOf = ({ page, result }: Entry): FindingLocation[] =>
    result.nodes.map((node) => {
        const snippet = truncateQuote(node.snippet);

        return { page: page.url, selector: placeSelector(node), ...(snippet === "" ? {} : { snippet }) };
    });

/**
 * Merges the entries of one axe rule across pages: one row per rule, the worst impact, the first page and element. The first
 * element's fields are what the observation prints and so what the key is made of; `locations` lists the rest beside them.
 */
const merge = (scan: AccessibilityScan, entries: ReadonlyArray<Entry>): Merged[] => {
    /** A row while it is being built: the places with the index of their page, and the pages seen. */
    type Row = Merged & { places: { at: number; location: FindingLocation }[]; urls: Set<string> };

    const rows: Row[] = [];
    const rowsById = new Map<string, Row>();
    const rulesById = new Map<string, AccessibilityScan["rules"][number]>();

    for (const rule of scan.rules) {
        if (!rulesById.has(rule.id)) {
            rulesById.set(rule.id, rule);
        }
    }

    for (const entry of entries) {
        const { page, result } = entry;
        const known = rulesById.get(result.id);
        const existing = rowsById.get(result.id);
        const row = existing ?? {
            criteria: known === undefined ? "" : criteriaOfRule(known).join(", "),
            id: result.id,
            impact: undefined,
            locations: [],
            nodes: 0,
            pages: 0,
            places: [],
            selector: result.nodes[0]?.selector ?? "",
            snippet: result.nodes[0]?.snippet ?? "",
            url: page.url,
            urls: new Set<string>(),
        };

        row.impact = worse(row.impact, result.impact);
        row.nodes += result.nodeCount;
        row.urls.add(page.url);
        row.pages = row.urls.size;

        const at = scan.pages.indexOf(page);

        for (const location of locationsOf(entry)) {
            row.places.push({ at, location });
        }

        if (existing === undefined) {
            rows.push(row);
            rowsById.set(row.id, row);
        }
    }

    for (const row of rows) {
        // The best-practice rows join several passes, so their entries are not in page order: sort by page, keeping the position (the sort is stable), then cut.
        // eslint-disable-next-line unicorn/no-array-sort -- the lib target has no toSorted; the array is a copy
        const byPage = [...row.places].sort((a, b) => a.at - b.at);

        row.locations = byPage.slice(0, MAX_LOCATIONS).map(({ location }) => location);
    }

    // eslint-disable-next-line unicorn/no-array-sort -- the lib target has no toSorted; the array is a copy
    const ordered = [...rows].sort((a, b) => rank(a.impact) - rank(b.impact) || a.id.localeCompare(b.id));

    return ordered;
};

/** True when axe's own metadata ties the rule to a WCAG criterion of the data file. A rule it does not know is not WCAG. */
const isWcagRule = (scan: AccessibilityScan, id: string): boolean => {
    const known = scan.rules.find((rule) => rule.id === id);

    return known !== undefined && criteriaOfRule(known).length > 0;
};

/** Results of rules tied to a WCAG criterion, in one pass and one result type. Only these may be called measured. */
const wcagRows = (scan: AccessibilityScan, pass: "baseline" | "wcag22", kind: "incomplete" | "violations"): Merged[] =>
    merge(
        scan,
        entriesOf(scan, pass, kind).filter(({ result }) => isWcagRule(scan, result.id)),
    );

/** Results that are not tied to a criterion: the best-practice pass, and any rule the metadata does not tie to WCAG. */
const bestPracticeRows = (scan: AccessibilityScan): Merged[] =>
    merge(scan, [
        ...entriesOf(scan, "bestPractice", "violations"),
        ...entriesOf(scan, "bestPractice", "incomplete"),
        ...(["baseline", "wcag22"] as const).flatMap((pass) =>
            (["violations", "incomplete"] as const).flatMap((kind) => entriesOf(scan, pass, kind).filter(({ result }) => !isWcagRule(scan, result.id))),
        ),
    ]);

/**
 * The page, element and snippet an observation names first stand in plain text, not in code spans: what the finding is about is the axe rule (the
 * one code span, so the key is `ruleId|axeRule`), and which page or element came first depends on which pages a check scanned. A backtick in them would open a
 * code span in the exported text and put a piece of the page into the key, so it is printed as a quote.
 */
const inPlainText = (text: string): string => text.replaceAll("`", "'");

const valuesOf = (row: Merged): MessageValues => {
    return {
        axeRule: row.id,
        criteria: row.criteria,
        nodes: row.nodes,
        pages: row.pages,
        selector: inPlainText(row.selector),
        snippet: inPlainText(row.snippet),
        url: inPlainText(row.url),
        ...plainValues(row.id),
    };
};

/** A result for a row; a measured result takes its severity from axe's impact for the rule, capped for the 2.2 group. */
const resultOf = (row: Merged, state: RuleResult["state"], severity?: Severity): RuleResult => {
    return {
        ...(row.locations.length > 0 && { locations: row.locations, locationsTotal: Math.max(row.nodes, row.locations.length) }),
        severity,
        state,
        values: valuesOf(row),
    };
};

const severityOf = (impact: A11yImpact | undefined, cap?: Severity): Severity => {
    const severity = impact === undefined ? "medium" : SEVERITY_BY_IMPACT[impact];

    return cap === "medium" && severity === "high" ? "medium" : severity;
};

export {
    AXE_BASIS,
    bestPracticeRows,
    bfsgRoute,
    bggModel,
    INFORMATION_BASIS,
    INFORMATION_REQUIREMENTS_BASIS,
    MAX_LOCATIONS,
    resultOf,
    SERVICE_BASIS,
    severityOf,
    WCAG_BASIS,
    WCAG22_BASIS,
    wcagRows,
};
