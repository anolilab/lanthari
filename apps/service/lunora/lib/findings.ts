/**
 * What a run keeps of the engine's report, and how two runs are compared.
 *
 * A finding is identified by its rule and the items it names (a URL, host or cookie in backticks in the
 * observation), so the same rule on a different page is a different finding and a changed number in the
 * wording is not. An axe rule is the exception: one rule and one kind of violation are one finding over every page and
 * every check (its key is the rule and the axe rule), and its pages are `places`, merged across checks (`settleRun`). The engine sends that name as `anchor`; for a report stored before it did, `findingKey`
 * computes the same one from the observation (the engine's `report/anchor.ts`; both test suites assert the
 * same fixtures).
 */
import { pageKey } from "./page-key.js";
import { isOnOtherSite } from "./registrable-domain.js";

export interface EngineFinding {
    /** The engine's stable name for the finding; absent in reports stored before the engine sent it. */
    anchor?: unknown;
    /** The address the finding's page was listed or requested under, when it differs from `page` (which is after redirects). */
    listedAs?: unknown;
    /** The page the finding is about (`finalUrl` of the page read); absent on a finding about the site and in older reports. */
    page?: unknown;
    group: string;
    id: string;
    observation: string;
    ruleId: string;
    severity: string;
    state: string;
    title: string;
    [key: string]: unknown;
}

export interface EngineReport {
    counts: { high: number; low: number; medium: number; ok: number; total: number };
    findings: EngineFinding[];
    /** `not-applicable` rules (a shop rule on a site that is no shop) are not gaps; `not-tested` ones are. */
    notTested: { addresses?: string[]; group: string; id: string; reason: string; reasonCode?: string | null; ruleId: string; state?: string; title: string }[];
    pagesChecked: number;
    rulesVersion: number;
    scannedOn: string;
    schemaVersion: number;
    [key: string]: unknown;
}

export type Severity = "high" | "medium" | "low";

export interface StoredFinding {
    /** The other pages a finding about one page was compared with (a title shared with them); at most 20. */
    comparedWith?: string[];
    group: string;
    key: string;
    /** Set on a finding carried over from an earlier check: when that check ran. */
    lastSeenAt?: number;
    /** Set on a finding carried over from an earlier check: the check that last saw it. */
    lastSeenRunId?: string;
    /** The address the finding's page was listed under (the sitemap's), where `page` is where it ended up after redirects. */
    listedAs?: string;
    /** The page the finding is about, as the engine names it; missing on a finding about the site as a whole. */
    page?: string;
    /**
     * The pages of a finding that has no page of its own but names its places (an axe rule merged over the scanned pages): the ones the latest
     * check listed, at most `MAX_PLACES`, and the ones of earlier checks it did not scan, at most `MAX_MERGED_PLACES` in all.
     * Such a finding is settled place by place (`settleRun`); without them it is settled as a finding about the site.
     */
    places?: string[];
    /**
     * Set when the finding's pages once outgrew `MAX_MERGED_PLACES` and some were forgotten: `places` is then not all of the pages that may still fail, so an empty list
     * does not prove it fixed. It holds while the finding stays open; the finding is fixed only when every page of the rotation was scanned since it was last listed.
     */
    placesForgotten?: boolean;
    ruleId: string;
    /** Set while the finding is carried over a change of rules: it was seen under the older rules, so its disappearance proves nothing. */
    rulesChanged?: boolean;
    severity: Severity;
    title: string;
}

const SEVERITIES: ReadonlySet<string> = new Set(["high", "medium", "low"]);

/** Items a finding names: the backticked strings of its observation, sorted and de-duplicated. */
export const itemsOf = (observation: string): string[] => [...new Set([...observation.matchAll(/`([^`]{1,300})`/g)].map((match) => match[1] as string))].sort();

export const findingKey = (finding: Pick<EngineFinding, "observation" | "ruleId">): string => {
    const items = itemsOf(finding.observation);

    return items.length === 0 ? finding.ruleId : `${finding.ruleId}|${items.join("|")}`;
};

/** The engine's anchor when it sent one, else the same name computed from the observation. */
export const anchorOf = (finding: Pick<EngineFinding, "anchor" | "observation" | "ruleId">): string =>
    typeof finding.anchor === "string" && finding.anchor !== "" ? finding.anchor : findingKey(finding);

const MAX_PAGE_LENGTH = 2048;
const MAX_COMPARED = 20;
/** The engine lists at most this many places for a finding (`MAX_LOCATIONS`); the pages among them are kept to the same number. */
const MAX_PLACES = 25;
/** The most pages a finding keeps once the places of earlier checks are merged into the latest one's. A page beyond it is forgotten: the finding is fixed once the others are. */
export const MAX_MERGED_PLACES = 100;

/**
 * The page a finding is about, when the engine named one. An address longer than the stored limit is cut, as the inventory's judged
 * addresses are, so the finding still belongs to its page and settles with it; dropping it would make the finding about the site
 * as a whole, which the next check that does not read the page would call fixed.
 */
const addressOf = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value.slice(0, MAX_PAGE_LENGTH) : undefined);

const pageOf = (finding: EngineFinding): string | undefined => addressOf(finding.page);

const comparedWithOf = (finding: EngineFinding): string[] | undefined => {
    const list = finding["comparedWith"];

    if (!Array.isArray(list)) {
        return undefined;
    }

    const pages = list
        .filter((entry): entry is string => typeof entry === "string")
        .map((entry) => entry.slice(0, MAX_PAGE_LENGTH))
        .slice(0, MAX_COMPARED);

    return pages.length === 0 ? undefined : pages;
};

/** The pages of the places a finding that has no page of its own names, in the order the engine lists them; undefined for a finding with a page or with none. */
const placesOf = (finding: EngineFinding): string[] | undefined => {
    const locations = finding["locations"];

    if (pageOf(finding) !== undefined || !Array.isArray(locations)) {
        return undefined;
    }

    const pages = [...new Set(locations.flatMap((location: unknown) => (typeof location === "object" && location !== null ? [addressOf((location as { page?: unknown }).page)] : [])).filter((page): page is string => page !== undefined))].slice(0, MAX_PLACES);

    return pages.length === 0 ? undefined : pages;
};

const isReal = (finding: EngineFinding): boolean => SEVERITIES.has(finding.severity);

/** The findings a diff and an alert care about: real observations with a severity, not questions or notes. */
export const storedFindings = (report: EngineReport): StoredFinding[] =>
    report.findings.filter((finding) => isReal(finding)).map((finding) => {
        const page = pageOf(finding);
        const comparedWith = page === undefined ? undefined : comparedWithOf(finding);
        const listedAs = page === undefined ? undefined : addressOf(finding.listedAs);
        const places = placesOf(finding);

        return {
            ...(comparedWith === undefined ? {} : { comparedWith }),
            group: finding.group,
            key: anchorOf(finding),
            ...(listedAs === undefined || listedAs === page ? {} : { listedAs }),
            ...(page === undefined ? {} : { page }),
            ...(places === undefined ? {} : { places }),
            ruleId: finding.ruleId,
            severity: finding.severity as Severity,
            title: finding.title,
        };
    });

/**
 * The keys of the findings of a check whose list of places the engine cut: it listed fewer elements than the finding has, so a page it scanned and did not list
 * may still fail. Known only of the check itself, never stored (`settleRun` reads it from `current.placesCut`).
 */
export const placesCutKeys = (report: EngineReport): Set<string> =>
    new Set(
        report.findings
            .filter((finding) => {
                const total = finding["locationsTotal"];

                return isReal(finding) && placesOf(finding) !== undefined && typeof total === "number" && Array.isArray(finding["locations"]) && total > finding["locations"].length;
            })
            .map((finding) => anchorOf(finding)),
    );

export interface RunDiff {
    /** Findings of earlier checks carried into this one because their page was not read again; counted in `unchanged` too. */
    carried?: number;
    /** The new findings whose page this check read for the first time. */
    firstRead?: string[];
    fixed: string[];
    new: string[];
    /** Keys of findings that were open and are closed because their rule no longer applies to the site (its legal area changed): not fixed, and no news. Absent when there are none, and in checks made before it existed. */
    noLongerApplies?: string[];
    /** The rule set changed between the two runs; new and fixed may come from the rules, not the site. */
    rulesChanged: boolean;
    unchanged: number;
}

/**
 * The pages a check could judge, as the engine lists them (`inventory.judged`). A check that got no usable list judged no page:
 * an empty set, so every finding about a page is carried and none is called fixed.
 */
export type Judged = ReadonlySet<string>;

/** The pages each probe rule judged in a check, by rule id (`inventory.ruleJudged` of the engine). */
export type RuleJudged = ReadonlyMap<string, Judged>;

/**
 * The rules over a browser probe: they read a result the engine's accessibility step made on its own pages, so which page they judged is told
 * per rule (`ruleJudged`). The same ids are `PROBE_OF_RULE` in the engine; a test compares them.
 */
export const PROBE_RULES: ReadonlySet<string> = new Set([
    "a11y-focus-hidden-element",
    "a11y-focus-not-visible",
    "a11y-focus-order-jump",
    "a11y-focus-order-visual",
    "a11y-focus-trap",
    "a11y-keyboard-unreachable",
    "a11y-reflow-horizontal-scroll",
    "a11y-text-spacing-clipped",
]);

/**
 * The rules over the pages behind a login: like the probe rules they judge pages of their own, the ones the logged-in step read, so which
 * page they judged is told per rule (`ruleJudged`). A finding of one is settled only by a check whose login worked and read its page; a
 * failed, skipped or paused login judges none. The same ids are `LOGIN_JUDGED_RULES` in the engine; a test compares them.
 */
export const LOGIN_JUDGED_RULES: ReadonlySet<string> = new Set(["a11y-logged-in-violation"]);

/**
 * The rules of the engine's exposed-files probe, in the two families the engine reports them in. The ids are those of the engine's rules; a test compares them.
 */
export const PROBE_FAMILIES: ReadonlyArray<ReadonlySet<string>> = [
    new Set(["technical-exposed-backup-file", "technical-exposed-config-file", "technical-exposed-directory-listing", "technical-exposed-repository"]),
    new Set(["technical-security-txt-contact-missing", "technical-security-txt-expired", "technical-security-txt-expires-missing", "technical-security-txt-missing", "technical-security-txt-ok"]),
];

export interface UntestedProbe {
    /** The addresses a row names as not judged: what an earlier check found about exactly these stays open. */
    addresses: Set<string>;
    /** The rules of a family whose row names no address (the probe did not run at all: a check that did not probe, the time, another host): every earlier finding of the family stays open. */
    rules: Set<string>;
}

/**
 * What a report left untested through the exposed-files probe. A row of a probe rule that is not "not applicable" says the probe could not judge something: it names the addresses
 * (`addresses`), and an earlier finding is kept only for those, so a path that answers 403 or 404 now (the fix the report itself recommends) closes its finding while a path
 * a firewall limited stays open. A row without addresses is the probe that did not run, and keeps the whole family.
 */
export const untestedProbe = (notTested: ReadonlyArray<{ addresses?: string[]; ruleId: string; state?: string }>): UntestedProbe => {
    const result: UntestedProbe = { addresses: new Set(), rules: new Set() };

    for (const entry of notTested) {
        const family = PROBE_FAMILIES.find((candidate) => candidate.has(entry.ruleId));

        if (family === undefined || entry.state === "not-applicable") {
            continue;
        }

        if (entry.addresses === undefined || entry.addresses.length === 0) {
            for (const ruleId of family) {
                result.rules.add(ruleId);
            }
        } else {
            for (const address of entry.addresses) {
                result.addresses.add(probeAddress(address));
            }
        }
    }

    return result;
};

/** Whether a rule is one of the exposed-files probe's. */
export const isProbeRule = (ruleId: string): boolean => PROBE_FAMILIES.some((family) => family.has(ruleId));

/**
 * An address as the probe compares it between checks: host without a leading `www.` and path, with no scheme and no port. The probe lands on the verified host or its `www.`
 * twin, and a site may move from HTTP to HTTPS or to another port between two checks, so the same file must keep the same key. Matching more than the same file only keeps a
 * finding open longer, which is the safe way to fail.
 */
export const probeAddress = (address: string): string => {
    if (!URL.canParse(address)) {
        return address;
    }

    const { hostname, pathname } = new URL(address);

    return `${hostname.toLowerCase().replace(/^www\./, "")}${pathname}`;
};

/** The address a finding of a probe rule is about: the item of its key (`ruleId|address`). Undefined for a finding of another rule. */
const probeAddressOf = (finding: Pick<StoredFinding, "key" | "ruleId">): string | undefined =>
    isProbeRule(finding.ruleId) && finding.key.startsWith(`${finding.ruleId}|`) ? probeAddress(finding.key.slice(finding.ruleId.length + 1)) : undefined;

/**
 * Whether a triage state is about something the probe did not test in this check: its rule has no address named (the probe did not run) or its address is one the probe
 * could not judge. Such a state is not proven fixed by this check, whatever the check before found. A state of a rule outside the probe is never unread by this.
 */
export const isUnreadProbeState = (row: { anchor: string; ruleId: string }, untested: UntestedProbe): boolean => {
    if (!isProbeRule(row.ruleId)) {
        return false;
    }

    const address = probeAddressOf({ key: row.anchor, ruleId: row.ruleId });

    return untested.rules.has(row.ruleId) || (address !== undefined && untested.addresses.has(address));
};

/** The keys of the earlier findings about an address the probe could not judge in this check, whichever of the two hosts (with or without `www.`) it was found on. */
export const unreadProbeKeys = (before: ReadonlyArray<Pick<StoredFinding, "key" | "ruleId">>, untested: UntestedProbe): Set<string> =>
    new Set(before.filter((finding) => {
        const address = probeAddressOf(finding);

        return address !== undefined && untested.addresses.has(address);
    }).map((finding) => finding.key));

/** Whether a finding is about a page behind the stored login: the screens and the report mark it so. */
export const isBehindLogin = (ruleId: string): boolean => LOGIN_JUDGED_RULES.has(ruleId);

/** Whether a rule judges its pages on its own, by `ruleJudged`, not by the page loader's list. */
export const isRuleJudged = (ruleId: string): boolean => PROBE_RULES.has(ruleId) || LOGIN_JUDGED_RULES.has(ruleId);

const EMPTY_PAGES: Judged = new Set();

/** The addresses the browser scan scanned in a check, by `pageKey`: what a finding that names its places only is settled by. */
export type ScannedPlaces = ReadonlySet<string>;

/**
 * Whether this check could settle a finding: it is about the site as a whole, or its page was judged and so was every page it
 * was compared with. A finding that cannot be settled is neither fixed nor gone; it stays as it was. (A finding with no page of its own that names
 * its places is settled place by place when the check says which pages it scanned: `settleRun`, not this.)
 */
export const isSettled = (finding: Pick<StoredFinding, "comparedWith" | "page" | "ruleId">, judged: Judged, ruleJudged?: RuleJudged, unreadRules?: ReadonlySet<string>): boolean => {
    // A rule the check could not test because the login did not work (the area it reads is behind it) settles nothing, about the site as a whole or about a page.
    if (unreadRules?.has(finding.ruleId) === true) {
        return false;
    }

    if (finding.page === undefined) {
        return true;
    }

    // A rule that reads a browser result of its own (the accessibility probes) is settled by the pages that result judged, never by the page loader's.
    // Such a rule with no list, or a page a probe left out (it timed out, or was not probed), judged nothing: its finding stays as it was.
    const pages = isRuleJudged(finding.ruleId) ? (ruleJudged?.get(finding.ruleId) ?? EMPTY_PAGES) : judged;

    // By the address as stored and by its `pageKey`: a finding made before a language parameter stopped making a page of its own is stored under
    // `…?locale=de`, while the check now names the page without it. Compared as written they never meet, and the finding is carried for ever.
    const isJudged = (address: string): boolean => pages.has(address) || pages.has(pageKey(address));

    return isJudged(finding.page) && (finding.comparedWith ?? []).every((other) => isJudged(other));
};

/**
 * Whether the report is the engine's answer for an address that leads to another website (the reason `other-site`): it read nothing there, ran no rule and
 * holds one "not tested" row, so it judged nothing. Whatever it does not list is not proven gone.
 */
export const isElsewhereReport = (report: Pick<EngineReport, "notTested">): boolean => report.notTested.some((entry) => entry.reasonCode === "other-site");

/** Whether a finding is about a page on another website than the site's `host`: its page, or, when it has none, its places. */
export const isAboutOtherSite = (finding: Pick<StoredFinding, "page" | "places">, host: string): boolean => (finding.page === undefined ? (finding.places ?? []) : [finding.page]).some((address) => isOnOtherSite(host, address));

/**
 * Whether the findings of a check are all about another website than the site's `host`: a check from before the engine refused an address that
 * leads elsewhere judged the sign-in page of another host and stored its findings as the site's own. It is no baseline for the site, and nothing
 * of it is the site's to carry. One finding on another host is not enough: a site's imprint may live on a host of its own, and the check still judged the site.
 */
export const judgedOtherSite = (findings: ReadonlyArray<Pick<StoredFinding, "page" | "places">>, host: string): boolean => {
    const addressed = findings.filter((finding) => finding.page !== undefined || (finding.places ?? []).length > 0);

    return addressed.length > 0 && addressed.every((finding) => isAboutOtherSite(finding, host));
};

/** The address a finding's page is on the page list under: where it was listed, else where it was found. */
export const listedAddress = (finding: Pick<StoredFinding, "listedAs" | "page">): string | undefined => finding.listedAs ?? finding.page;

/** What the browser scan of a check says of the pages it scanned, for a finding that names its places only. */
export interface A11yScan {
    /** The pages the rotation still holds, by `pageKey`: the pages the record has and the ones this check scanned. A place of a finding that is not among them (its page left the page list, or the record when the page was dropped from the rotation) is dropped from the finding. Without it every place is kept. */
    inRotation?: ScannedPlaces | undefined;
    /** The rotation's record as it was before this check: each page by `pageKey` with when it was last scanned. Without it a finding that forgot pages (`placesForgotten`) is fixed when its remembered places are. */
    record?: ReadonlyArray<{ key: string; lastScannedAt: number; url: string }> | undefined;
    /** The pages the browser scan scanned in this check. A finding that names its places only keeps the ones not scanned, and is fixed when none is left. */
    scanned: ScannedPlaces;
}

export interface SettleInput {
    /** What the browser scan says of its pages, when it says. Without it a finding that names its places only is settled as one about the site. */
    a11y?: A11yScan | undefined;
    /** Whether a page of the page list is still on it, by the address it was listed under; a finding about one that left it is closed. Without it none is. */
    isListed?: ((address: string) => boolean) | undefined;
    judged: Judged;
    /** Rules the engine reports as not applicable because the law of another area governs the site (`law-elsewhere`): their earlier findings close as "no longer applies", not as fixed. A rule that is not applicable for another reason (a shop rule on a site that is no shop) is not in it. */
    lawElsewhere?: ReadonlySet<string> | undefined;
    /** Whether a finding's check no longer applies to the site (its login was removed, or its page left the login's list): a finding that cannot be settled and is no longer checked is closed, not carried. */
    noLongerChecked?: ((finding: StoredFinding) => boolean) | undefined;
    /** The pages each probe rule judged. Without it a probe rule judged no page. */
    ruleJudged?: RuleJudged | undefined;
    /** Earlier findings, by key, about an address the exposed-files probe could not judge: they are carried over. */
    unreadKeys?: ReadonlySet<string> | undefined;
    /** Rules the check could not test because the stored login did not work: their earlier findings are carried over, whatever page they name. */
    unreadRules?: ReadonlySet<string> | undefined;
}

/** What a check shows of a site, and what the finding states must know of how it got there. */
export interface Settled {
    /** Anchors of findings carried over from an earlier check: nothing is proven about them. */
    carriedKeys: Set<string>;
    /** Severity counts of `findings`. */
    counts: { high: number; low: number; medium: number };
    diff: RunDiff;
    /** This check's findings, then the ones carried over from the check before. */
    findings: StoredFinding[];
    /** Anchors of the earlier check's findings that were about one page: a page's finding that is gone says nothing about another page's. */
    pagedAnchors: Set<string>;
    /** Anchors that are gone from a page read again but were seen under older rules: that they are gone proves nothing yet. */
    unprovenKeys: Set<string>;
}

const countsOf = (findings: ReadonlyArray<Pick<StoredFinding, "severity">>): Settled["counts"] => {
    return { high: findings.filter((finding) => finding.severity === "high").length, low: findings.filter((finding) => finding.severity === "low").length, medium: findings.filter((finding) => finding.severity === "medium").length };
};

/** The addresses once each, by `pageKey`, the first spelling kept. */
const distinctPages = (addresses: ReadonlyArray<string>): string[] => {
    const seen = new Set<string>();

    return addresses.filter((address) => {
        const key = pageKey(address);

        if (seen.has(key)) {
            return false;
        }

        seen.add(key);

        return true;
    });
};

/*
 * The places of a finding that names its places only (an axe rule over the pages the browser scanned) are its pages, merged across checks.
 * A check scans only some of them, so what it shows of the finding says nothing about the others:
 *
 * - the places this check lists are the ones that fail now; a place it scanned and does not list passes and is dropped, unless the engine cut
 *   its list of elements (`current.placesCut`: a place it scanned and did not list may still fail);
 * - a place it did not scan stays, as it was, unless the rotation no longer holds the page (`inRotation`: it left the page list, or it was dropped
 *   from the record), which is when a finding on a page that is gone stops being open;
 * - when the check lists no place, the finding is fixed only if none is left; else it stays open, carried, with the places that are left.
 *
 * The merged list is at most `MAX_MERGED_PLACES`, the places of this check first. A place beyond it is forgotten, and the finding says so (`placesForgotten`):
 * its remembered places passing then does not prove it fixed, so it stays open with the pages of the rotation that were not scanned since it was last listed
 * (`unscannedSince`), a list that only shrinks, until a check scanned them all.
 */
const remainingPlaces = (earlier: StoredFinding, a11y: A11yScan, keepScanned: boolean): string[] =>
    distinctPages(earlier.places ?? []).filter((place) => {
        const key = pageKey(place);
        const isScanned = a11y.scanned.has(key);

        return (!isScanned || keepScanned) && (isScanned || a11y.inRotation === undefined || a11y.inRotation.has(key));
    });

/**
 * The pages of the rotation's record that this check did not scan and that no check scanned after `since`: a forgotten place of a finding may be among them.
 * A page that was never scanned cannot have been a place, so it is not.
 */
const unscannedSince = (since: number, a11y: A11yScan): string[] =>
    (a11y.record ?? []).filter((row) => row.lastScannedAt > 0 && row.lastScannedAt <= since && !a11y.scanned.has(row.key) && (a11y.inRotation === undefined || a11y.inRotation.has(row.key))).map((row) => row.url);

/**
 * Settles the earlier findings that name their places only and are gone from the check, place by place: fixed when no place is left, else open with
 * the places that are. A finding that forgot places is not proven fixed by its remembered ones passing: it stays open with the pages that nothing scanned
 * since it was last listed.
 */
const settlePlaced = (placed: ReadonlyArray<StoredFinding>, a11y: A11yScan, listedAt: number): { fixed: StoredFinding[]; open: { finding: StoredFinding; places: string[] }[] } => {
    const fixed: StoredFinding[] = [];
    const open: { finding: StoredFinding; places: string[] }[] = [];

    for (const finding of placed) {
        const remaining = remainingPlaces(finding, a11y, false);
        const places = remaining.length === 0 && finding.placesForgotten === true ? unscannedSince(finding.lastSeenAt ?? listedAt, a11y).slice(0, MAX_MERGED_PLACES) : remaining;

        if (places.length === 0) {
            fixed.push(finding);
        } else {
            open.push({ finding, places });
        }
    }

    return { fixed, open };
};

/**
 * What a check shows of a site, judged per page. A finding of an earlier check is
 *
 * - fixed when the check could settle it (its page was read again) and it is gone;
 * - carried over, unchanged and with the check that last saw it, when its page was not read again, also over a change of rules
 *   (marked `rulesChanged`: it was seen under the older rules);
 * - closed when its page left the page list, or when it is behind a login that was removed or no longer lists its page.
 *
 * A finding that names its places only is settled place by place (see `settlePlaced`). A finding counts as new when it is present now and
 * was not in the check before. Carried findings are in the check before, so a finding on a page read again that it had when the page was last
 * read is not news, however many checks lay between and whatever the rules did. A finding that was seen under older rules and is gone when its
 * page is read again is not proven fixed.
 *
 * `current.placesCut` holds the keys of the findings whose list of places the engine cut; it is known of this check only.
 */
export const settleRun = (
    previous: { at: number; findings: readonly StoredFinding[]; rulesVersion: number; runId: string } | undefined,
    current: { findings: readonly StoredFinding[]; placesCut?: ReadonlySet<string> | undefined; rulesVersion: number },
    input: SettleInput,
): Settled => {
    if (previous === undefined) {
        const own = [...current.findings];

        return {
            carriedKeys: new Set(),
            counts: countsOf(own),
            diff: { fixed: [], new: own.map((finding) => finding.key), rulesChanged: false, unchanged: 0 },
            findings: own,
            pagedAnchors: new Set(),
            unprovenKeys: new Set(),
        };
    }

    const { a11y } = input;
    const rulesChanged = previous.rulesVersion !== current.rulesVersion;
    const byKey = new Map(previous.findings.map((finding) => [finding.key, finding]));
    const now = new Set(current.findings.map((finding) => finding.key));
    const absent = previous.findings.filter((finding) => !now.has(finding.key));
    // A rule the site's legal area no longer asks for did not run: its findings are neither fixed nor carried.
    const noLongerApplies = absent.filter((finding) => input.lawElsewhere?.has(finding.ruleId) === true);
    const isPlaced = (finding: StoredFinding): boolean => finding.page === undefined && finding.places !== undefined && input.unreadRules?.has(finding.ruleId) !== true;
    // The places the check lists are merged with the ones of the earlier checks it did not scan.
    const present = current.findings.map((finding): StoredFinding => {
        const earlier = byKey.get(finding.key);

        if (a11y === undefined || !isPlaced(finding) || finding.places === undefined || earlier === undefined) {
            return finding;
        }

        const merged = distinctPages([...finding.places, ...remainingPlaces(earlier, a11y, current.placesCut?.has(finding.key) === true)]);

        return { ...finding, places: merged.slice(0, MAX_MERGED_PLACES), ...(merged.length > MAX_MERGED_PLACES || earlier.placesForgotten === true ? { placesForgotten: true } : {}) };
    });
    // The earlier findings that are gone, apart from the ones that name their places only (settled place by place) and the others (settled when their page was judged).
    const placed: StoredFinding[] = [];
    const paged: StoredFinding[] = [];

    for (const finding of absent.filter((entry) => input.lawElsewhere?.has(entry.ruleId) !== true)) {
        (a11y !== undefined && isPlaced(finding) ? placed : paged).push(finding);
    }

    const settledPaged: StoredFinding[] = [];
    const unsettled: { finding: StoredFinding; places?: string[] }[] = [];

    for (const finding of paged) {
        if (input.unreadKeys?.has(finding.key) !== true && isSettled(finding, input.judged, input.ruleJudged, input.unreadRules)) {
            settledPaged.push(finding);
        } else {
            unsettled.push({ finding });
        }
    }

    const byPlace = a11y === undefined ? { fixed: [], open: [] } : settlePlaced(placed, a11y, previous.at);
    const settled = [...settledPaged, ...byPlace.fixed];

    unsettled.push(...byPlace.open);

    const isClosed = (finding: StoredFinding): boolean => {
        if (input.noLongerChecked?.(finding) === true) {
            return true;
        }

        const address = listedAddress(finding);

        return address !== undefined && input.isListed !== undefined && !input.isListed(address);
    };
    const closed: StoredFinding[] = [];
    const carried: StoredFinding[] = [];

    for (const { finding, places } of unsettled) {
        if (isClosed(finding)) {
            closed.push(finding);
        } else {
            carried.push({ ...finding, ...(places === undefined ? {} : { places }), lastSeenAt: finding.lastSeenAt ?? previous.at, lastSeenRunId: finding.lastSeenRunId ?? previous.runId, ...(rulesChanged || finding.rulesChanged === true ? { rulesChanged: true } : {}) });
        }
    }

    const findings = [...present, ...carried];

    return {
        carriedKeys: new Set(carried.map((finding) => finding.key)),
        counts: countsOf(findings),
        diff: {
            ...(carried.length > 0 && { carried: carried.length }),
            fixed: [...settled, ...closed].map((finding) => finding.key),
            ...(noLongerApplies.length > 0 && { noLongerApplies: noLongerApplies.map((finding) => finding.key) }),
            new: current.findings.filter((finding) => !byKey.has(finding.key)).map((finding) => finding.key),
            rulesChanged,
            unchanged: current.findings.filter((finding) => byKey.has(finding.key)).length + carried.length,
        },
        findings,
        pagedAnchors: new Set(previous.findings.filter((finding) => finding.page !== undefined).map((finding) => finding.key)),
        unprovenKeys: new Set(settled.filter((finding) => finding.rulesChanged === true).map((finding) => finding.key)),
    };
};

/**
 * How the findings two finished checks show differ, for a report that looks across checks (the monthly mail). Each side already
 * is what its check showed, carried findings included, so a finding that is not in the later one is gone, whatever page it is on.
 * `noLongerApplies` are the keys of findings a check in between closed because their rule no longer applies to the site (its legal area changed): they
 * are gone, but not fixed, and `fixed` leaves them out.
 */
export const changeBetween = (previous: { findings: readonly StoredFinding[]; rulesVersion: number }, current: { findings: readonly StoredFinding[]; rulesVersion: number }, noLongerApplies: ReadonlySet<string> = new Set()): RunDiff => {
    const judged = new Set(previous.findings.flatMap((finding) => (finding.page === undefined ? [] : [finding.page, ...(finding.comparedWith ?? [])])));
    const scanned = new Set(previous.findings.flatMap((finding) => (finding.places ?? []).map((place) => pageKey(place))));
    const diff = settleRun({ ...previous, at: 0, runId: "" }, current, { a11y: { scanned }, judged, ruleJudged: new Map([...PROBE_RULES, ...LOGIN_JUDGED_RULES].map((rule) => [rule, judged])) }).diff;
    const closed = diff.fixed.filter((key) => noLongerApplies.has(key));

    return closed.length === 0 ? diff : { ...diff, fixed: diff.fixed.filter((key) => !noLongerApplies.has(key)), noLongerApplies: closed };
};

/**
 * What a run could not do. Rules that do not apply to this site are not a gap in the run; every other entry is, and a
 * run with any is `partial`. (The engine also lists standing limits such as the WCAG coverage note here, so an
 * accessibility run stays partial until the engine separates "could not run" from "limit of the method".)
 */
export const gaps = (report: EngineReport): EngineReport["notTested"] => report.notTested.filter((entry) => entry.state !== "not-applicable");

const rank: Record<Severity, number> = { high: 3, low: 1, medium: 2 };

/** Whether `severity` is at or above the site's minimum alert severity. */
export const atLeast = (severity: Severity, minimum: Severity): boolean => rank[severity] >= rank[minimum];

/** Reads the engine's answer defensively: anything that is not the report shape is refused, never half-stored. */
export const parseEngineReport = (value: unknown): EngineReport | undefined => {
    if (typeof value !== "object" || value === null) {
        return undefined;
    }

    const report = value as Partial<EngineReport>;
    const counts = report.counts;

    if (
        !Array.isArray(report.findings) ||
        !Array.isArray(report.notTested) ||
        typeof report.rulesVersion !== "number" ||
        typeof report.schemaVersion !== "number" ||
        typeof report.pagesChecked !== "number" ||
        typeof counts !== "object" ||
        counts === null
    ) {
        return undefined;
    }

    return report as EngineReport;
};
