/**
 * What a finished check makes of a site's findings, in one place: which findings of the check before are settled by the pages this
 * check read, which are carried over, and which are closed because their page left the page list. `runs.finish` only stores it.
 *
 * The rule, per page (decision 6 of the plan): a finding is fixed only when its page was read in this check and the finding is gone;
 * a finding on a page that was not read is carried over with the check that last saw it, however the rules changed; only a page that
 * a whole sitemap does not list any more has its findings closed. A check that got no usable page list judged no page.
 */
import type { Doc, MutationCtx, QueryCtx } from "#lunora/_generated/server.js";

import type { EngineReport, Settled, StoredFinding } from "./findings.js";
import { agentRulesNotJudged, aiRulesNotRun, rulesWithoutFacts, shopFileKeys, shopFilesNotAsked, unjudgedSiblings } from "./rule-families.js";
import { gaps, isElsewhereReport, isRuleJudged, isSettled, judgedOtherSite, LOGIN_JUDGED_RULES, listedAddress, placesCutKeys, settleRun, storedFindings, unreadProbeKeys, untestedProbe } from "./findings.js";
import { rotationRecord } from "./a11y-rotation.js";
import { areaRulesSwitchedOff, reportArea } from "./legal-area.js";
import { pageKey } from "./page-key.js";
import { isListed } from "./page-list.js";

/** What the engine said of the pages a check read: the ones it could judge, and how the list it found was made. */
export interface CheckedPages {
    /** The pages the accessibility scan scanned. Missing when the scan did not run, and from an engine older than the field (see `scannedPagesOf`). */
    a11yScanned?: ReadonlyArray<string> | undefined;
    judged: ReadonlyArray<string>;
    /** For the rules that read a browser result of their own, the pages that result judged. A rule that is not here settles by `judged`. */
    ruleJudged?: Readonly<Record<string, ReadonlyArray<string>>> | undefined;
    source: "links" | "sitemap";
    truncated: boolean;
}

/**
 * The key of `ruleJudged` an engine from before `a11yScanned` listed the scanned pages under. It is no rule. Read for one release, for an older
 * engine and for a `finish` call an action started before the field was sent; the code that reads it goes once no such action is left.
 */
const LEGACY_SCANNED_KEY = "a11y-scanned";

/** The pages the accessibility scan scanned, or `undefined` when it did not run: the field of their own first, then the key an older engine used. */
export const scannedPagesOf = (pages: Pick<CheckedPages, "a11yScanned" | "ruleJudged"> | undefined): ReadonlyArray<string> | undefined => pages?.a11yScanned ?? pages?.ruleJudged?.[LEGACY_SCANNED_KEY];

const toStored = (finding: Doc<"runs">["findings"][number]): StoredFinding => {
    const { lastSeenRunId, ...rest } = finding;

    return { ...rest, ...(lastSeenRunId === undefined ? {} : { lastSeenRunId: String(lastSeenRunId) }) };
};

/** The finished check before `run` that has findings to compare with, if any. */
export const previousRun = async (ctx: QueryCtx, run: Doc<"runs">): Promise<Doc<"runs"> | undefined> => {
    const recent = await ctx.db
        .query("runs")
        .withIndex("bySite", (q) => q.eq("siteId", run.siteId))
        .order("desc")
        .take(10);

    const site = await ctx.db.get("sites", run.siteId);
    // A check that judged nothing (its address led to another website) holds only what it carried over: the one before it is the one to compare with.
    // So is a check made before the engine refused such an address, which followed the redirect and judged another website's pages: its findings are not the site's, and no check of the site can settle them.
    return recent.find(
        (candidate) =>
            candidate._id !== run._id &&
            (candidate.state === "complete" || candidate.state === "partial") &&
            candidate.rulesVersion !== undefined &&
            candidate.notJudged !== true &&
            (site === null || !judgedOtherSite(candidate.findings, site.host)),
    );
};

export interface SiteSettlement extends Settled {
    /** The accessibility rotation record read while settling, so `markScanned` need not load it again. */
    a11yRecord: Doc<"site_a11y_pages">[];
    /** This check's own findings, as the report has them: without the carried ones. */
    own: StoredFinding[];
    /** The check the findings were compared with; undefined for the first check of a site. */
    previous: Doc<"runs"> | undefined;
}

/** Settles a finished check against the one before it. `pages` is missing when the engine sent no usable page list. */
export const settleSite = async (ctx: MutationCtx | QueryCtx, run: Doc<"runs">, report: EngineReport, pages: CheckedPages | undefined): Promise<SiteSettlement> => {
    const own = storedFindings(report);
    const previous = await previousRun(ctx, run);
    const before = previous?.rulesVersion === undefined ? undefined : { at: previous.finishedAt ?? previous.startedAt, findings: previous.findings.map((entry) => toStored(entry)), rulesVersion: previous.rulesVersion, runId: String(previous._id) };
    // No page list, no judged page: a finding about a page then stays as it was.
    // Each address and its `pageKey`, so a finding stored under another spelling of the same page (a language variant) is still settled by it (`isSettled`).
    const withKeys = (list: ReadonlyArray<string>): Set<string> => new Set(list.flatMap((address) => [address, pageKey(address)]));
    const judged = withKeys(pages?.judged ?? []);
    const ruleJudged = new Map(Object.entries(pages?.ruleJudged ?? {}).map(([rule, list]) => [rule, withKeys(list)]));
    // Only a whole sitemap says a page is gone: a list that was cut, or made from links, says nothing about what is not in it.
    const isWhole = pages !== undefined && !pages.truncated && pages.source === "sitemap";
    const present = new Set(own.map((finding) => finding.key));
    // Rules that could not be tested because the stored login did not work: what they found before stays, whatever it names.
    // A check that judged nothing settles nothing: every rule of the check before counts as unread, so its findings stay as they were, a page's as well as the site's.
    const isElsewhere = isElsewhereReport(report);
    const unreadRules = isElsewhere ? new Set((before?.findings ?? []).map((entry) => entry.ruleId)) : new Set(report.notTested.filter((entry) => typeof entry.reasonCode === "string" && entry.reasonCode.startsWith("login-")).map((entry) => entry.ruleId));
    // The exposed-files probe: a check that did not run it (not a verified check, the time, another host) tested none of those files, and a check that could not judge some of them (a firewall,
    // a rate limit, a server error) tested those: what was found before about them stays, and is not closed as fixed. An address that answers 403 or 404 now is judged and closes.
    const untestedProbeFiles = untestedProbe(report.notTested);

    for (const ruleId of untestedProbeFiles.rules) {
        unreadRules.add(ruleId);
    }

    // The rules that share a lookup or a handshake with a rule that is "not tested" in this check were not judged either, whether or not a row says so. So are the rules whose "not applicable" row says the facts they need were missing.
    for (const ruleId of unjudgedSiblings(gaps(report).map((entry) => entry.ruleId), own.map((finding) => finding.ruleId), rulesWithoutFacts(report.notTested))) {
        unreadRules.add(ruleId);
    }

    // A rule of the group `ai` that says "not tested" (the probe did not run, a request could not be judged, no browser result for the start page) judged nothing: what it found before stays open.
    for (const entry of report.notTested) {
        if (entry.state !== "not-applicable" && entry.ruleId.startsWith("ai-")) {
            unreadRules.add(entry.ruleId);
        }
    }

    for (const ruleId of aiRulesNotRun(report)) {
        unreadRules.add(ruleId);
    }

    // The probe as a whole did not run: the rules about the files for agents judged nothing, though only `ai-llms-txt` says it.
    for (const ruleId of agentRulesNotJudged(report.notTested)) {
        unreadRules.add(ruleId);
    }

    const unreadKeys = unreadProbeKeys(before?.findings ?? [], untestedProbeFiles);

    // The files of the two commerce protocols are asked for only when the check recognised a shop. A check that did not (the site's pages changed, or the shop detection did not hold) did not look at them: a finding about
    // one of them stays open, as the check proves nothing about a file it never asked for.
    if (shopFilesNotAsked(report.notTested)) {
        for (const key of shopFileKeys(before?.findings ?? [])) {
            unreadKeys.add(key);
        }
    }

    // Rules the site's legal area no longer asks for (the engine's `law-elsewhere`): their findings close as "no longer applies". Any other not-applicable reason keeps the old behaviour.
    // So are the rules of one country whose rules were not on in this check: the engine skips those without a row, so only the report's `areaRules` says it.
    const lawElsewhere = isElsewhere ? new Set<string>() : new Set([...report.notTested.filter((entry) => entry.state === "not-applicable" && entry.reasonCode === "law-elsewhere").map((entry) => entry.ruleId), ...areaRulesSwitchedOff(reportArea(report).areaRules)]);
    // A finding of a probe rule is about a page the accessibility step picked (a legal page from the footer, say), and a finding behind a login is about a page the owner listed, which a sitemap never lists: not being on the list says nothing about either, so only the browser's own judging settles it.
    const unread = before === undefined || !isWhole ? [] : [...new Set(before.findings.filter((entry) => !present.has(entry.key) && !isRuleJudged(entry.ruleId) && !unreadRules.has(entry.ruleId) && !lawElsewhere.has(entry.ruleId) && !isSettled(entry, judged, ruleJudged)).map((entry) => listedAddress(entry) ?? ""))].filter((address) => address !== "");
    const listed = await Promise.all(unread.map(async (address) => ((await isListed(ctx, run.siteId, address)) ? undefined : address)));
    const gone = new Set(listed.filter((address): address is string => address !== undefined));
    // A finding behind a login is about a page the owner listed: with no login stored, or the page off its list, no check reads it any more, and it closes the way a page that left the page list does. A login that is stored but failed, was skipped or paused is not that: it stays.
    const login = await ctx.db
        .query("site_logins")
        .withIndex("bySite", (q) => q.eq("siteId", run.siteId))
        .first();
    const listedPaths = new Set(login?.paths ?? []);
    // A finding that names its places only (an axe rule over several pages) is settled place by place (`settleRun`): a place that is neither scanned in this check nor in the rotation's record (its page left the page list, and the record when `markScanned` dropped it) is dropped from it, and the finding closes when none is left. The record is read before this check's `markScanned`, so a page that dies now drops out one check later. A check whose browser scan did not run scanned none.
    const a11yScanned = new Set((scannedPagesOf(pages) ?? []).map((address) => pageKey(address)));
    const a11yRecordRows = await rotationRecord(ctx, run.siteId);
    const a11yRecord = a11yRecordRows.map((row) => ({ key: row.key, lastScannedAt: row.lastScannedAt, url: row.url }));
    const a11yInRotation = new Set([...a11yScanned, ...a11yRecord.map((row) => row.key)]);
    const noLongerChecked = (finding: StoredFinding): boolean =>
        !isElsewhere &&
        LOGIN_JUDGED_RULES.has(finding.ruleId) && (finding.page === undefined || !URL.canParse(finding.page) || !listedPaths.has(finding.page.slice(new URL(finding.page).origin.length)));
    const settled = settleRun(before, { findings: own, placesCut: placesCutKeys(report), rulesVersion: report.rulesVersion }, { a11y: { inRotation: a11yInRotation, record: a11yRecord, scanned: a11yScanned }, isListed: (address) => !gone.has(address), judged, lawElsewhere, noLongerChecked, ruleJudged, unreadKeys, unreadRules });

    return { ...settled, a11yRecord: a11yRecordRows, own, previous };
};
