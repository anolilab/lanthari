/**
 * The stored report JSON, read for display. The engine's schema is versioned (`schemaVersion`); anything unknown is
 * shown as little as possible rather than guessed at.
 */
import type { EngineFinding, EngineReport } from "./findings.js";
import { gaps, parseEngineReport } from "./findings.js";
import type { CountryArea } from "./legal-area.js";
import { reportArea } from "./legal-area.js";
import type { ReportPolicyServices } from "./policy-services.js";
import { readPolicyServices } from "./policy-services.js";

export type { ReportPolicyService, ReportPolicyServices } from "./policy-services.js";
import type { ShotImage } from "./shot-image.js";
import { readImage } from "./shot-image.js";

export interface ReportBasis {
    kind?: string;
    reference?: string;
    url?: string;
}

/** A finding's fix recipe as the engine sends it (`fix` in the JSON report); text only. */
export interface ReportFix {
    change: string;
    examples: { code: string; language: string; note?: string }[];
    location: string;
    requiresHumanReview: boolean;
    verify: string;
}

/** The legal page addresses the site's owner named, when the check used them. */
export interface ReportOwnerLegalPages {
    imprint?: string;
    privacy?: string;
}

/** What a service does, as the engine's vendor registry words it; a word the page does not know is read as `other`. */
export const SERVICE_ROLES = ["advertising", "analytics", "cdn", "chatbot", "consent", "fonts", "maps", "other", "payment", "security", "social", "video"] as const;

export type ServiceRole = (typeof SERVICE_ROLES)[number];

/** One service the engine named behind hosts the start page called. */
export interface ReportServiceItem {
    hosts: string[];
    name: string;
    role: ServiceRole;
}

/** What the start page loaded before and after one consent choice the browser captured (`consentStates` of the JSON report). */
export interface ReportConsentState {
    after: ReportServices;
    before: ReportServices;
    state: "accept" | "gpc" | "none" | "reject";
}

/** The third-party hosts the start page called before any click in the cookie banner, by service (`services` of the JSON report). */
export interface ReportServices {
    /** Embedded frames (a video, a map, a widget) the page asked for and the check did not load. */
    framed: string[];
    known: ReportServiceItem[];
    /** False when the browser step did not run: the lists then say nothing about the site. */
    measured: boolean;
    /** Unknown hosts left out by the engine's limit. */
    moreUnknown: number;
    /** Hosts the engine's vendor list does not know. Not findings. */
    unknown: string[];
}

/** One element of a finding: the page it is on, its selector and the start of its markup. Text from the checked website. */
export interface ReportLocation {
    /** The picture of the element (`lib/shots.ts`): its id and size, never its bytes. Missing in a check made without pictures and in every report before them. */
    image?: ShotImage;
    page: string;
    selector: string;
    snippet?: string;
}

export interface ReportFinding extends EngineFinding {
    basis?: ReportBasis[];
    fix?: ReportFix;
    kind?: string;
    /** Where the finding happened, by page and position; the engine sends at most 25. It is no part of the finding's key. */
    locations?: ReportLocation[];
    /** How many places the finding has in all; more than `locations` holds when the engine's list is cut. */
    locationsTotal?: number;
    needsLegalReview?: boolean;
    recommendation?: string;
}

/** One step of the engine's action list: what to do, and the ids of the findings it covers. */
export interface ReportStep {
    findingIds: string[];
    key: string;
    text: string;
    title: string;
}

/** A rule left out of a report because the law it rests on does not bind the site's legal area (`law-elsewhere`), by its title as the engine words it. */
export interface ReportLeftOut {
    ruleId: string;
    title: string;
}

export interface ReportView {
    /** The countries whose own rules were on when the report was made; empty for a German report and one made while no country flag was on. */
    areaRules: CountryArea[];
    /** True when the GDPR rules ran for a Swiss site because its owner said it is offered to people in the EU or observes them; the engine writes it into the report. */
    euTarget?: true;
    /** What the start page loaded before and after each consent choice the browser captured; missing in older reports and when the browser step did not run. */
    consentStates?: ReportConsentState[];
    /** The engine's own totals: the same numbers the run, the website list and the overview show. `ok` is the number of checks that found nothing. */
    counts: { high: number; low: number; medium: number; ok?: number };
    findings: ReportFinding[];
    /**
     * The observations of the group on AI assistants that need nothing (the engine's "fine" list): the report shows them in that group's section, so a site whose rules there all found
     * nothing still sees what was looked at. The access of the AI crawlers by the robots.txt (`seo-ai-crawlers`, information only and shown nowhere else) is among them. Other groups' fine rows are not read.
     */
    fineAi: ReportFinding[];
    /**
     * The legal area the report was made for, when it is not Germany; the engine writes it into the report. Missing for a German report and for
     * every report stored before the engine wrote it, which are read as German whatever their rows say.
     */
    legalArea?: CountryArea;
    /** The rules left out because their law does not bind `legalArea`, named. Empty without `legalArea`. */
    leftOut: ReportLeftOut[];
    /** The engine's words for why they were left out, as stored; missing when none was. */
    leftOutReason?: string;
    /** Legal page addresses the owner named and this check used instead of the page a link chose; missing in older reports and when none was named. */
    ownerLegalPages?: ReportOwnerLegalPages;
    /** The privacy policy compared with the services the start page called; missing in older reports and without a browser measurement. */
    policyServices?: ReportPolicyServices;
    /** The addresses of the pages read behind the stored login in this check, for the coverage text; empty when none were. */
    loggedInPages: string[];
    groups: { findings: ReportFinding[]; group: string }[];
    notApplicable: number;
    notTested: EngineReport["notTested"];
    pagesChecked: number;
    rulesAsOf?: string;
    rulesVersion: number;
    scannedOn: string;
    /** The services the start page called before any click; absent in a report made before the engine sent them. */
    services: ReportServices | undefined;
    site?: string;
    /** The engine's action list in order of priority; empty in a report made before the engine sent it. */
    steps: ReportStep[];
}

/** When the check ran that last saw a finding carried over into this report (`lunora/carried.ts`), if it is one. */
export const carriedAtOf = (finding: ReportFinding): number | undefined => {
    const mark = finding["carried"];
    const at = typeof mark === "object" && mark !== null ? (mark as { lastSeenAt?: unknown }).lastSeenAt : undefined;

    return typeof at === "number" ? at : undefined;
};

const SEVERITY_ORDER: Record<string, number> = { high: 0, medium: 1, low: 2 };

const MAX_FIX_TEXT = 2000;
const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= MAX_FIX_TEXT;

/** The recipe when it has the shape the engine writes; anything else is dropped, not guessed at. Reports before it have none. */
export const readFix = (value: unknown): ReportFix | undefined => {
    if (typeof value !== "object" || value === null) {
        return undefined;
    }

    const { change, examples, location, requiresHumanReview, verify } = value as Record<string, unknown>;

    if (!isText(change) || !isText(verify) || typeof location !== "string") {
        return undefined;
    }

    const usable = (Array.isArray(examples) ? examples : [])
        .slice(0, 2)
        .filter((example): example is { code: string; language: string; note?: unknown } => typeof example === "object" && example !== null && isText((example as { code?: unknown }).code) && typeof (example as { language?: unknown }).language === "string")
        .map((example) => ({ code: example.code, language: example.language, ...(isText(example.note) ? { note: example.note } : {}) }));

    return { change, examples: usable, location, requiresHumanReview: requiresHumanReview === true, verify };
};

const MAX_LOCATIONS = 25;
const MAX_LOCATION_TEXT = 300;
const MAX_LOCATION_PAGE = 2048;
const MAX_LOCATIONS_TOTAL = 1_000_000;

/**
 * The places of a finding when they have the shape the engine writes, cut again here (they are text from the checked website, and a
 * stored report may come from any engine version): a place that does not have a page and a selector is left out, and so is the
 * list when nothing is left. The total is the engine's count, never less than what is listed. Reports before the field have none.
 */
export const readLocations = (value: unknown, total: unknown): { locations: ReportLocation[]; locationsTotal: number } | undefined => {
    if (!Array.isArray(value)) {
        return undefined;
    }

    const locations: ReportLocation[] = [];

    for (const entry of value.slice(0, MAX_LOCATIONS) as unknown[]) {
        const { image, page, selector, snippet } = (typeof entry === "object" && entry !== null ? entry : {}) as Record<string, unknown>;
        const picture = readImage(image);

        if (typeof page === "string" && page !== "" && typeof selector === "string" && selector !== "") {
            locations.push({
                ...(picture === undefined ? {} : { image: picture }),
                page: page.slice(0, MAX_LOCATION_PAGE),
                selector: selector.slice(0, MAX_LOCATION_TEXT),
                ...(typeof snippet === "string" && snippet !== "" ? { snippet: snippet.slice(0, MAX_LOCATION_TEXT) } : {}),
            });
        }
    }

    if (locations.length === 0) {
        return undefined;
    }

    const known = typeof total === "number" && Number.isSafeInteger(total) ? Math.min(total, MAX_LOCATIONS_TOTAL) : 0;

    return { locations, locationsTotal: Math.max(known, locations.length) };
};

/** The pages the report says were read behind the login: the `a11y-logged-in-read` entry among the observations that are fine. */
const loggedInPagesOf = (report: EngineReport): string[] => {
    const fine = Array.isArray(report["fine"]) ? (report["fine"] as unknown[]) : [];
    const entry = fine.find((candidate) => typeof candidate === "object" && candidate !== null && (candidate as { ruleId?: unknown }).ruleId === "a11y-logged-in-read") as { observation?: unknown } | undefined;
    const list = typeof entry?.observation === "string" ? /`([^`]+)`/.exec(entry.observation)?.[1] : undefined;

    return list === undefined ? [] : list.split(", ").filter((page) => page !== "").slice(0, 10);
};

const MAX_LIST = 40;
const MAX_TEXT = 253;

const isName = (value: unknown): value is string => typeof value === "string" && value.length > 0;

const textsOf = (value: unknown): string[] | undefined =>
    Array.isArray(value) && value.every((entry) => isName(entry)) ? value.slice(0, MAX_LIST).map((entry: string) => entry.slice(0, MAX_TEXT)) : undefined;

/**
 * The engine's overview of called services, read defensively and capped: anything that is not the shape, or a report made before
 * the field existed, gives `undefined`, and the page then shows no section.
 */
export const readServices = (value: unknown): ReportServices | undefined => {
    if (typeof value !== "object" || value === null) {
        return undefined;
    }

    const { framed, known, measured, moreUnknown, unknown } = value as Record<string, unknown>;
    const unknownHosts = textsOf(unknown);
    const framedHosts = framed === undefined ? [] : textsOf(framed);

    if (typeof measured !== "boolean" || !Array.isArray(known) || unknownHosts === undefined || framedHosts === undefined) {
        return undefined;
    }

    const items: ReportServiceItem[] = [];

    for (const entry of known.slice(0, MAX_LIST) as unknown[]) {
        const item = (typeof entry === "object" && entry !== null ? entry : {}) as Record<string, unknown>;
        const hosts = textsOf(item["hosts"]);

        if (!isName(item["name"]) || hosts === undefined) {
            return undefined;
        }

        const role = SERVICE_ROLES.find((word) => word === item["role"]) ?? "other";

        items.push({ hosts, name: item["name"].slice(0, MAX_TEXT), role });
    }

    return { framed: framedHosts, known: items, measured, moreUnknown: typeof moreUnknown === "number" && Number.isSafeInteger(moreUnknown) && moreUnknown > 0 ? moreUnknown : 0, unknown: unknownHosts };
};

const CONSENT_STATES = ["none", "reject", "accept", "gpc"] as const;

/** The before/after service lists of the consent states, read defensively; an older report or a malformed entry gives no section. */
export const readConsentStates = (value: unknown): ReportConsentState[] | undefined => {
    if (!Array.isArray(value)) {
        return undefined;
    }

    const states: ReportConsentState[] = [];

    for (const candidate of value.slice(0, CONSENT_STATES.length) as unknown[]) {
        const entry = (typeof candidate === "object" && candidate !== null ? candidate : {}) as Record<string, unknown>;
        const state = CONSENT_STATES.find((word) => word === entry["state"]);
        const before = readServices(entry["before"]);
        const after = readServices(entry["after"]);

        if (state === undefined || before === undefined || after === undefined) {
            return undefined;
        }

        states.push({ after, before, state });
    }

    return states.length > 0 ? states : undefined;
};

const MAX_OWNER_PAGE = 2048;

/** The legal page addresses the owner named, read defensively and cut; a value that is not their shape is dropped and an empty result is undefined. */
export const readOwnerLegalPages = (value: unknown): ReportOwnerLegalPages | undefined => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return undefined;
    }

    const { imprint, privacy } = value as Record<string, unknown>;
    const ownerLegalPages: ReportOwnerLegalPages = {};

    for (const [kind, raw] of [
        ["imprint", imprint],
        ["privacy", privacy],
    ] as const) {
        if (typeof raw === "string" && raw !== "") {
            ownerLegalPages[kind] = raw.slice(0, MAX_OWNER_PAGE);
        }
    }

    return Object.keys(ownerLegalPages).length > 0 ? ownerLegalPages : undefined;
};

const MAX_LEFT_OUT = 200;

const MAX_LEFT_OUT_REASON = 600;

/**
 * The rules the report names as left out for the law of another area (`law-elsewhere`), each once and cut to a list a page can show, and the
 * engine's wording of why (the same for all of them: it names the area), as stored.
 */
const readLeftOut = (notTested: EngineReport["notTested"]): { reason: string | undefined; rules: ReportLeftOut[] } => {
    const seen = new Set<string>();
    const rules: ReportLeftOut[] = [];
    let reason: string | undefined;

    for (const entry of notTested) {
        if (entry.reasonCode === "law-elsewhere" && entry.state === "not-applicable" && isName(entry.ruleId) && isName(entry.title) && !seen.has(entry.ruleId)) {
            seen.add(entry.ruleId);
            rules.push({ ruleId: entry.ruleId, title: entry.title.slice(0, MAX_TEXT) });
            reason ??= isName(entry.reason) ? entry.reason.slice(0, MAX_LEFT_OUT_REASON) : undefined;
        }
    }

    return { reason, rules: rules.slice(0, MAX_LEFT_OUT) };
};

const MAX_STEPS = 30;
const MAX_STEP_TEXT = 600;

/** The action list when it has the shape the engine writes; a step that does not is left out, and an absent list is empty. */
export const readSteps = (value: unknown): ReportStep[] => {
    if (!Array.isArray(value)) {
        return [];
    }

    const steps: ReportStep[] = [];

    for (const entry of value.slice(0, MAX_STEPS) as unknown[]) {
        const step = (typeof entry === "object" && entry !== null ? entry : {}) as Record<string, unknown>;
        const ids = textsOf(step["findingIds"]);

        if (isName(step["key"]) && isName(step["title"]) && isName(step["text"]) && ids !== undefined) {
            steps.push({ findingIds: ids, key: step["key"], text: step["text"].slice(0, MAX_STEP_TEXT), title: step["title"].slice(0, MAX_TEXT) });
        }
    }

    return steps;
};

export const readReport = (json: string): ReportView | undefined => {
    let value: unknown;

    try {
        value = JSON.parse(json);
    } catch {
        return undefined;
    }

    return readReportValue(value);
};

/** The report from an already parsed value, so a reader that also needs raw members (the locale) parses the JSON once. */
export const readReportValue = (value: unknown): ReportView | undefined => {
    const report = parseEngineReport(value);

    if (report === undefined) {
        return undefined;
    }

    const findings = (report.findings as ReportFinding[]).map((finding) => {
        const fix = readFix(finding.fix);
        // The raw fields are overwritten: what the page and the API pass on is what was read, not what the stored JSON said.
        const { locations: rawLocations, locationsTotal: rawTotal, ...rest } = finding;
        const places = readLocations(rawLocations, rawTotal);

        return { ...rest, ...places, fix };
    }).sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3));
    const groups = [...new Set(findings.map((finding) => finding.group))].map((group) => ({ findings: findings.filter((finding) => finding.group === group), group }));

    const fine = Array.isArray(report["fine"]) ? (report["fine"] as ReportFinding[]) : [];
    // The free check has no row of the group, and so no section for the crawler access to be shown in.
    const hasAi = [...fine, ...findings].some((finding) => finding.group === "ai");
    const fineAi = hasAi ? fine.filter((finding) => finding.group === "ai" || finding.ruleId === "seo-ai-crawlers").slice(0, 20) : [];
    const { area: legalArea, areaRules, euTarget } = reportArea(report);
    const { reason: leftOutReason, rules: leftOut } = legalArea === undefined ? { reason: undefined, rules: [] } : readLeftOut(report.notTested);
    const ownerLegalPages = readOwnerLegalPages(report["ownerLegalPages"]);
    const policyServices = readPolicyServices(report["policyServices"]);
    const consentStates = readConsentStates(report["consentStates"]);

    return {
        areaRules: legalArea === undefined ? [] : areaRules,
        counts: { high: report.counts.high, low: report.counts.low, medium: report.counts.medium, ...(typeof report.counts.ok === "number" ? { ok: report.counts.ok } : {}) },
        ...(legalArea === "ch" && euTarget ? { euTarget: true as const } : {}),
        findings,
        fineAi,
        groups,
        ...(legalArea === undefined ? {} : { legalArea }),
        leftOut,
        ...(leftOutReason === undefined ? {} : { leftOutReason }),
        loggedInPages: loggedInPagesOf(report),
        // The rules named as left out for the area's law are shown by name and are no part of this count.
        notApplicable: report.notTested.length - gaps(report).length - leftOut.length,
        notTested: gaps(report),
        ...(consentStates === undefined ? {} : { consentStates }),
        ...(ownerLegalPages === undefined ? {} : { ownerLegalPages }),
        ...(policyServices === undefined ? {} : { policyServices }),
        pagesChecked: report.pagesChecked,
        rulesAsOf: typeof report["rulesAsOf"] === "string" ? report["rulesAsOf"] : undefined,
        rulesVersion: report.rulesVersion,
        scannedOn: report.scannedOn,
        services: readServices(report["services"]),
        site: typeof report["site"] === "string" ? report["site"] : undefined,
        steps: readSteps(report["steps"]),
    };
};
