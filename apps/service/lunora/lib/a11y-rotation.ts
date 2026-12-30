/**
 * The accessibility rotation of a site: the pages the browser scan reads beyond the authority's sample, over several checks.
 *
 * A check reads the sample's pages (the engine picks them, ten at most) and then a batch of the rotation's. The rotation is a record
 * of pages (`site_a11y_pages`) with when each was last tried and last scanned. While the record holds fewer pages than the plan's
 * rotation size, a check admits pages of the site's page list it has no row for; once it is full, a check reads the pages tried longest
 * ago. The sample's pages are in the record too, marked, and refreshed by every check: they are never chosen for a batch and do not count
 * against the plan's size.
 *
 * What a check scanned is told by the engine (`a11yScanned` of its inventory), not by what the service asked for: a page of a batch that
 * the engine could not join to the sample's scan was not scanned. A finding that names its places only is kept open until a check scans
 * one of them (`isSettled`), or until none of them is in the record any more.
 */
import type { Doc, Id, MutationCtx, QueryCtx } from "#lunora/_generated/server.js";

import type { CheckHeader } from "./check-header.js";
import type { EngineA11yPage, Fetch } from "./engine.js";
import type { EngineShot } from "./shot-image.js";
import { MAX_SHOTS_PER_RUN } from "./shot-image.js";
import { BATCH_TIMEOUT_MS, callEngineAccessibility, MAX_BATCH_ADDRESSES } from "./engine.js";
import { pageKey } from "./page-key.js";
import { MAX_STORED_ADDRESS } from "./page-list.js";

/** Pages a batch reads side by side. */
export const BATCH_TABS = 3;
/** The service's own time for the batches of a check: no batch is started that could not finish inside it. The engine call for the check itself follows. */
const BATCHES_BUDGET_MS = 240_000;
/** The most rows a site's record holds: the largest plan's rotation, the sample's pages, and room. */
const MAX_RECORD_ROWS = 560;
/** Page list rows read beyond the ones the record holds, to find pages it has no row for when some rows are missed or too long. */
const LIST_SLACK = 50;
/** Unique page keys looked up in the page list per batched read when a check finishes. */
const LISTED_LOOKUP_CHUNK = 200;
/** Failed attempts in a row (the engine answered, the page was not scanned) after which a page rests. A page gets an attempt once per cycle of the rotation, so three is three cycles. */
export const MAX_FAILURES = 3;
/** How long a page rests: it leaves the batches, holds no slot of the rotation, and is shown as not reachable. After that one attempt decides: a scan brings it back, a failure rests it again. */
export const REST_MS = 30 * 86_400_000;
/** The most pages that rest at once, so the record stays within `MAX_RECORD_ROWS` (the largest rotation, the sample's pages and these). Further failing pages stay in the rotation, at their last failure but one. */
const MAX_RESTING = 50;
/**
 * The reasons a page the browser started on was not scanned that are the page's own and last: it answered with an error status or no document, is
 * not a web page, does not answer in time, is refused by the guard, is served from an address that is not public, or ends on another site. The other reasons say nothing of the page (the batch ran out of time,
 * a challenge page answered, the browser or the capacity was missing) and never count as a failure.
 */
const PAGE_REASONS: ReadonlySet<unknown> = new Set(["address-not-public", "blocked", "error", "not-a-page", "site-differs", "timeout"]);

export interface RecordedPage {
    /** Failed attempts in a row; missing is none. */
    failures?: number | undefined;
    isSample: boolean;
    key: string;
    lastAttemptedAt: number;
    url: string;
}

/** Whether a page rests at `now`: it failed `MAX_FAILURES` times in a row and its last attempt is less than `REST_MS` ago. */
export const isResting = (row: { failures?: number | undefined; lastAttemptedAt: number }, now: number): boolean => (row.failures ?? 0) >= MAX_FAILURES && row.lastAttemptedAt + REST_MS > now;

/** The site of an address as the engine tells it (`hostWithoutWww`): the host in lower case without `www.`, or nothing when it is not an address. */
const siteOf = (address: string): string | undefined => (URL.canParse(address) ? new URL(address).hostname.toLowerCase().replace(/^www\./, "") : undefined);

/** Whether an address is on the site of `origin`, as the engine's `/accessibility` route asks it: that route refuses a whole batch for one address that is not. */
const isOnSiteOf = (address: string, origin: string): boolean => siteOf(address) !== undefined && siteOf(address) === siteOf(origin);

export interface Rotation {
    /** Pages one check reads beyond the sample. */
    perRun: number;
    /** Pages the record holds beyond the sample's. */
    size: number;
}

/**
 * The addresses of the next batch: pages the record has no row for first, while it has room, then the pages tried longest ago (the oldest
 * `lastAttemptedAt`, then by key, so the same record gives the same batch). The sample's pages are never in it, and neither are pages that rest
 * (they hold no slot either). `fresh` is the pages of the page list without a row, in a fixed order.
 */
export const chooseBatch = (record: ReadonlyArray<RecordedPage>, fresh: ReadonlyArray<{ url: string }>, { perRun, size }: Rotation, now: number = Date.now()): string[] => {
    const members = record.filter((row) => !row.isSample && !isResting(row, now));
    const admitted = fresh.slice(0, Math.min(perRun, Math.max(0, size - members.length)));
    // eslint-disable-next-line unicorn/no-array-sort -- the lib target has no toSorted; the array is a copy
    const oldest = [...members].sort((a, b) => a.lastAttemptedAt - b.lastAttemptedAt || a.key.localeCompare(b.key, "en")).slice(0, perRun - admitted.length);

    return [...admitted, ...oldest].map((row) => row.url);
};

/** The record of a site: its rows, the sample's included. */
export const rotationRecord = async (ctx: QueryCtx, siteId: Id<"sites">): Promise<Doc<"site_a11y_pages">[]> =>
    ctx.db
        .query("site_a11y_pages")
        .withIndex("bySiteKey", (q) => q.eq("siteId", siteId))
        .take(MAX_RECORD_ROWS);

/** What the record says of the site's accessibility pages. */
export interface Coverage {
    /** The pages of the record that have a scan date, the sample's included. */
    scanned: number;
    /** The pages of the site's page list the rotation can cover: the list's size, at most the plan's `a11yPages`. Left out when the pages do not rotate or the list cannot back a figure. */
    total?: number;
    /** Pages that rest: they failed in the browser at several checks in a row and are left out for a while. Left out when none. */
    unreachable?: number;
    /** Pages of the page list that are on another site than the website's own (a start page that redirects elsewhere brings its navigation in under the new host): the browser scan never reads them. */
    offSite?: number;
}

/**
 * The coverage of a record, or nothing for an empty one. A page that was tried and never scanned has no scan date. `total` is only given for
 * pages that rotate (the record holds a page beyond the sample's) and a page list that is known and holds at least what was scanned: a record
 * measured against itself would read as the whole site once it is full.
 */
export const coverageOf = (
    record: ReadonlyArray<{ failures?: number | undefined; isSample: boolean; lastAttemptedAt?: number; lastScannedAt: number }>,
    { cap, known, offSite = 0 }: { cap: number; known: number | undefined; offSite?: number },
    now: number = Date.now(),
): Coverage | undefined => {
    if (record.length === 0) {
        return offSite > 0 ? { offSite, scanned: 0 } : undefined;
    }

    // A page that rests is not counted as scanned, though an earlier check did, and is not part of what the rotation can cover.
    const resting = record.filter((row) => isResting({ failures: row.failures, lastAttemptedAt: row.lastAttemptedAt ?? 0 }, now)).length;
    const scanned = record.filter((row) => row.lastScannedAt > 0 && !isResting({ failures: row.failures, lastAttemptedAt: row.lastAttemptedAt ?? 0 }, now)).length;
    const total = Math.max(0, Math.min(known ?? 0, cap) - resting);
    const rest = { ...(offSite > 0 && { offSite }), ...(resting > 0 && { unreachable: resting }) };

    return record.some((row) => !row.isSample) && total >= scanned && total > 0 ? { ...rest, scanned, total } : { ...rest, scanned };
};

/**
 * The rows of a site's page list that may be on its own site: the keys are the host and the path, so these are the ones from the host up to the
 * first character past the path or query (`@`). A few rows of a host that merely starts with this one come with them; callers filter each row.
 */
const onSiteRows = async (ctx: QueryCtx, siteId: Id<"sites">, origin: string, limit: number): Promise<Doc<"site_inventory">[]> => {
    const host = siteOf(origin) ?? "";

    return ctx.db
        .query("site_inventory")
        .withIndex("bySiteKey", (q) => q.eq("siteId", siteId).gte("key", host).lt("key", `${host}@`))
        .take(limit);
};

/** The most rows read on each side of the site's own part of the page list to count the pages of other sites. A side that fills it is not counted to the end. */
const OFF_SITE_READ = 200;

/**
 * The coverage of a site's record, for the site page. `address` is the site's own: pages of the list on another site are counted from the rows
 * before and after the site's own part of the list (at most `OFF_SITE_READ` each, so the figure is a floor for a list that is mostly another site's),
 * told apart because the browser scan never reads them, and left out of the total. A host that only starts like the site's own
 * (`host.attacker.test`, `host-shop.test`, `host.` with a trailing dot) sorts inside the site's part of the list, between the keys `host` and
 * `host@`. A page of the site's own has the key `host`, or the host followed by `/` or `?`, so the bands around those two characters hold the others and are counted too.
 */
export const coverageFor = async (ctx: QueryCtx, siteId: Id<"sites">, list: { address: string; cap: number; known: number | undefined }): Promise<Coverage | undefined> => {
    const host = siteOf(list.address) ?? "";
    const band = async (from: string | undefined, to: string, isFromOpen = false): Promise<Doc<"site_inventory">[]> =>
        ctx.db
            .query("site_inventory")
            .withIndex("bySiteKey", (q) => {
                const bySite = q.eq("siteId", siteId);

                if (from === undefined) {
                    return bySite.lt("key", to);
                }

                return (isFromOpen ? bySite.gt("key", from) : bySite.gte("key", from)).lt("key", to);
            })
            .take(OFF_SITE_READ);
    const bands = await Promise.all([
        band(undefined, host),
        band(host, `${host}/`, true),
        band(`${host}0`, `${host}?`),
        ctx.db
            .query("site_inventory")
            .withIndex("bySiteKey", (q) => q.eq("siteId", siteId).gte("key", `${host}@`))
            .take(OFF_SITE_READ),
    ]);
    const offSite = bands.reduce((sum, rows) => sum + rows.length, 0);
    const isCounted = bands.every((rows) => rows.length < OFF_SITE_READ);

    return coverageOf(await rotationRecord(ctx, siteId), { cap: list.cap, known: isCounted && list.known !== undefined ? Math.max(0, list.known - offSite) : list.known, offSite }, ctx.now);
};

/** The addresses the next check reads in batches before its own scan; none when the plan reads none beyond the sample. */
export const batchFor = async (ctx: QueryCtx, siteId: Id<"sites">, origin: string, rotation: Rotation): Promise<string[]> => {
    if (rotation.perRun === 0) {
        return [];
    }

    // Never an address of another site: the engine refuses a whole batch for one, and a refused batch would lead the next one again.
    const record = (await rotationRecord(ctx, siteId)).filter((row) => isOnSiteOf(row.url, origin));
    const room = rotation.size - record.filter((row) => !row.isSample && !isResting(row, ctx.now)).length;
    const need = Math.min(rotation.perRun, Math.max(0, room));
    let fresh: { url: string }[] = [];

    if (need > 0) {
        const known = new Set(record.map((row) => row.key));
        // The page list is in the order of its keys, and the record fills from the front of the site's own part of it, so the pages it has no row for are within this many rows.
        const rows = await onSiteRows(ctx, siteId, origin, record.length + need + LIST_SLACK);

        fresh = rows.filter((row) => typeof row.missedAt !== "number" && !known.has(row.key) && row.url.length <= MAX_STORED_ADDRESS && isOnSiteOf(row.url, origin));
    }

    return chooseBatch(record, fresh, rotation, ctx.now);
};

/** What the batches of a check read: the addresses they started on and the pages they scanned, as the engine answered them. */
export interface BatchesRead {
    attempted: string[];
    /** The addresses of pages the engine could not scan for a reason of the page itself (`PAGE_REASONS`). */
    failed: string[];
    pages: EngineA11yPage[];
    /**
     * The pictures of the batches' pages, in the order of the batches, at most `MAX_SHOTS_PER_RUN` in all (held in memory until the check has said how many the
     * sample took). Empty unless pictures were asked for; a batch that got no answer adds none.
     */
    shots: EngineShot[];
    /** The addresses of batches that were asked for and got no usable answer (refused, failed, timed out): not read, but tried, so the rotation moves on. A batch left out for time is not here. */
    unanswered: string[];
}

const addressOfPage = (page: EngineA11yPage): string => (typeof page["url"] === "string" ? page["url"] : "");

/**
 * Whether the engine never started on a page: it came back as not scanned, is not among the addresses it started on, and was not left out for a reason of its
 * own (`page-not-read`: robots.txt closes it, which is a fact about the page). The batch's budget ran out first. Such a page makes no row in the report and stays
 * queued. Decided here, not by the engine, so it holds for an engine that answers every page of the batch as before.
 */
const isNeverStarted = (page: EngineA11yPage, started: ReadonlySet<string>): boolean => page["state"] === "not-scanned" && page["reason"] !== "page-not-read" && !started.has(pageKey(addressOfPage(page)));

/**
 * Reads the addresses in batches of up to `MAX_BATCH_ADDRESSES`, one after the other: the browser reads one batch at a time on a site. A batch that fails
 * is left out and the next one still runs; the pages of the failed one stay unscanned. No batch is started once another would not end in
 * the time the service gives the batches (the first always is). The pages come back in the order of their addresses, so the merged scan, and
 * with it which page a finding is named after, does not depend on which batch a page was in.
 */
export const readBatches = async (
    fetchFn: Fetch,
    { addresses, baseUrl, checkHeader, now = Date.now, origin, screenshots = false, secret }: { addresses: ReadonlyArray<string>; baseUrl: string | undefined; checkHeader?: CheckHeader | undefined; now?: () => number; origin: string; screenshots?: boolean; secret: string | undefined },
): Promise<BatchesRead> => {
    const attempted: string[] = [];
    const shots: EngineShot[] = [];
    const pages: EngineA11yPage[] = [];
    const unanswered: string[] = [];
    const failed: string[] = [];
    const startedAt = now();

    for (let from = 0; from < addresses.length; from += MAX_BATCH_ADDRESSES) {
        if (from > 0 && now() - startedAt + BATCH_TIMEOUT_MS > BATCHES_BUDGET_MS) {
            break;
        }

        const given = addresses.slice(from, from + MAX_BATCH_ADDRESSES);
        // eslint-disable-next-line no-await-in-loop -- one batch at a time: the browser of a site runs one scan at a time
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- see above
        const batch = await callEngineAccessibility(fetchFn, baseUrl, { ...(checkHeader === undefined ? {} : { checkHeader }), origin, pages: given, ...(screenshots && shots.length < MAX_SHOTS_PER_RUN ? { screenshots: true } : {}), tabs: BATCH_TABS }, secret);

        if (batch === undefined) {
            unanswered.push(...given);
        } else {
            const started = new Set(batch.attempted.map((address) => pageKey(address)));

            const kept = batch.pages.filter((page) => !isNeverStarted(page, started));

            attempted.push(...batch.attempted);
            pages.push(...kept);
            // A run keeps 30 pictures in all, whatever the sample takes of them: no more are held, and none is asked for once 30 are.
            shots.push(...(batch.shots ?? []).slice(0, MAX_SHOTS_PER_RUN - shots.length));
            failed.push(...kept.filter((page) => page["state"] === "not-scanned" && PAGE_REASONS.has(page["reason"])).map((page) => addressOfPage(page)));
        }
    }

    // eslint-disable-next-line unicorn/no-array-sort -- the lib target has no toSorted; the array is a copy
    return { attempted, failed, pages: [...pages].sort((a, b) => addressOfPage(a).localeCompare(addressOfPage(b), "en")), shots, unanswered };
};

export interface Scanned {
    /** The addresses the batches started on. */
    attempted: ReadonlyArray<string>;
    /** Of those, the pages that failed for a reason of their own (`BatchesRead.failed`): only these count a failure. The others get an attempt only. */
    failed?: ReadonlyArray<string>;
    /** The pages (as `pageKey`) that an open finding of the site still lists as a place: a sample page among them is not dropped, since nothing has shown that the finding is gone from it. */
    openPlaces?: ReadonlySet<string>;
    /** The record already read while settling this check, so the same rows are not loaded twice. */
    record?: ReadonlyArray<Doc<"site_a11y_pages">> | undefined;
    /** The pages the check scanned (`a11yScanned` of the engine's inventory): the sample's and the batches'. Missing when the browser scan did not run: nothing is then said of the sample's pages or of the pages the record holds. */
    scanned: ReadonlyArray<string> | undefined;
    /** Pages the record holds beyond the sample's. */
    size: number;
    /** The addresses of batches that got no answer (`BatchesRead.unanswered`): they are tried, so they go to the back of the rotation, and are not scanned. */
    unanswered?: ReadonlyArray<string>;
}

/**
 * Records what a check did, inside `runs.finish`: the pages it scanned get the time of the check, the ones the batches started on and
 * could not scan get an attempt only (they go to the back of the rotation), the sample's pages are marked and the marks of pages that are
 * no longer scanned as the sample are cleared with their rows, except the ones an open finding still lists as a place. A page that left the page list is dropped, and so are the oldest pages when
 * the plan holds fewer than the record does.
 */
export const markScanned = async (ctx: MutationCtx, site: Doc<"sites">, { attempted, failed = [], openPlaces = new Set(), record, scanned, size, unanswered = [] }: Scanned): Promise<void> => {
    const rows = new Map((record ?? (await rotationRecord(ctx, site._id))).map((row) => [row.key, row]));
    const asked = new Set(attempted.map((address) => pageKey(address)));
    const failedKeys = new Set(failed.map((address) => pageKey(address)));
    const touched = new Set<string>();
    const writes: Promise<unknown>[] = [];
    /** Pages beyond the sample's, not resting, that this check wrote. */
    let members = 0;
    /** The keys of the pages that rest: the ones that did at the start of the check and the ones this check puts to rest. */
    const resting = new Set([...rows.values()].filter((row) => isResting(row, ctx.now)).map((row) => row.key));

    /** `strike` is for a page the engine could not scan for a reason of the page itself: an attempt that says something about the page. */
    const write = (address: string, isScanned: boolean, strike = false): void => {
        const key = pageKey(address);

        if (address.length > MAX_STORED_ADDRESS || touched.has(key)) {
            return;
        }

        touched.add(key);

        const row = rows.get(key);
        const isSample = isScanned && !asked.has(key);
        let failures = isScanned ? 0 : Math.min(MAX_FAILURES, (row?.failures ?? 0) + (strike ? 1 : 0));

        // Only so many pages rest at once; the others stay in the rotation, one failure short of it.
        if (strike && failures >= MAX_FAILURES && !resting.has(key) && resting.size >= MAX_RESTING) {
            failures = MAX_FAILURES - 1;
        }

        if (failures >= MAX_FAILURES) {
            resting.add(key);
        } else {
            resting.delete(key);
        }

        members += isSample || resting.has(key) ? 0 : 1;

        if (row === undefined) {
            writes.push(ctx.db.insert("site_a11y_pages", { failures, isSample, key, lastAttemptedAt: ctx.now, lastScannedAt: isScanned ? ctx.now : 0, organizationId: site.organizationId, siteId: site._id, url: address }));
        } else {
            writes.push(ctx.db.patch("site_a11y_pages", row._id, { failures, isSample, lastAttemptedAt: ctx.now, ...(isScanned ? { lastScannedAt: ctx.now } : {}), url: address }));
        }
    };

    for (const address of scanned ?? []) {
        write(address, true);
    }

    for (const address of scanned === undefined ? [] : attempted) {
        write(address, false, failedKeys.has(pageKey(address)));
    }

    for (const address of unanswered) {
        write(address, false);
    }

    // Without the list of scanned pages only the attempts above are written: the sample's pages and the rest of the record stay as they are.
    if (scanned === undefined) {
        await Promise.all(writes);

        return;
    }

    const untouched = [...rows.values()].filter((row) => !touched.has(row.key));
    const listedKeys = [...new Set(untouched.filter((row) => !row.isSample && row.url.length <= MAX_STORED_ADDRESS).map((row) => pageKey(row.url)))];
    const listed = new Set<string>();

    for (let from = 0; from < listedKeys.length; from += LISTED_LOOKUP_CHUNK) {
        const chunk = listedKeys.slice(from, from + LISTED_LOOKUP_CHUNK);
        // eslint-disable-next-line no-await-in-loop -- chunks are read in order so a mutation's reads stay one batch at a time
        const { page } = await ctx.db.site_inventory.findMany({ limit: chunk.length, where: { key: { in: chunk }, siteId: site._id } });

        for (const row of page) {
            listed.add(row.key);
        }
    }

    // The sample's pages that this check did not scan as the sample leave the record, unless an open finding still lists one as a place (its row is what keeps the finding open until a check scans the page, and it holds no slot of the rotation); the others leave it when their page left the page list.
    const stale = untouched.map((row) => (row.isSample ? !openPlaces.has(row.key) : row.url.length > MAX_STORED_ADDRESS || !listed.has(pageKey(row.url))));
    const gone = untouched.filter((_row, index) => stale[index]);
    // Over the plan's size (a downgrade): the oldest of the pages this check left alone go. The pages it wrote are the newest. A page that rests holds no slot and stays: with its row gone it would come back as a new page with no failures.
    // eslint-disable-next-line unicorn/no-array-sort -- the lib target has no toSorted; the array is a copy
    const kept = untouched.filter((row, index) => !stale[index] && !row.isSample && !resting.has(row.key)).sort((a, b) => a.lastAttemptedAt - b.lastAttemptedAt);
    const over = kept.slice(0, Math.max(0, members + kept.length - size));

    writes.push(...[...gone, ...over].map(async (row) => ctx.db.delete("site_a11y_pages", row._id)));
    await Promise.all(writes);
};

/** Deletes up to `limit` rows of a site's record; returns how many. For `runs.eraseSiteRuns`. */
export const eraseRecord = async (ctx: MutationCtx, siteId: Id<"sites">, limit: number): Promise<number> => {
    const rows = await ctx.db
        .query("site_a11y_pages")
        .withIndex("bySiteKey", (q) => q.eq("siteId", siteId))
        .take(limit);

    await Promise.all(rows.map(async (row) => ctx.db.delete("site_a11y_pages", row._id)));

    return rows.length;
};
