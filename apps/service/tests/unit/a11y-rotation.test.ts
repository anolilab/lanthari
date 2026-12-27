import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as alerts from "../../lunora/alerts";
import * as inventory from "../../lunora/inventory";
import * as metrics from "../../lunora/metrics";
import type { RecordedPage } from "../../lunora/lib/a11y-rotation";
import { chooseBatch, coverageOf, readBatches } from "../../lunora/lib/a11y-rotation";
import { callEngineAccessibility, MAX_BATCH_ADDRESSES } from "../../lunora/lib/engine";
import type { A11yScan, SettleInput, StoredFinding } from "../../lunora/lib/findings";
import { changeBetween, placesCutKeys, settleRun, storedFindings } from "../../lunora/lib/findings";
import * as privacy from "../../lunora/privacy";
import * as referrals from "../../lunora/referrals";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as trials from "../../lunora/trials";
import * as verification from "../../lunora/verification";
import { report } from "../support/report";

/*
 * The accessibility rotation: the pages the browser scan reads beyond the sample, over several checks. The service keeps a record of
 * when each page was last tried, sends the next batch to the engine before the check, takes the pages the engine scanned into the record,
 * and keeps a finding that names its places only open until a check scans one of them.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const HOST = "kunde.example.de";
const url = (path: string): string => `https://${HOST}${path}`;
const START = url("/");
const page = (index: number): string => url(`/a/${String(index).padStart(2, "0")}`);
const pages = (from: number, to: number): string[] => Array.from({ length: to - from }, (_value, index) => page(from + index));

describe("the next batch", () => {
    const row = (index: number, lastAttemptedAt: number, isSample = false): RecordedPage => {
        return { isSample, key: `${HOST}/a/${String(index).padStart(2, "0")}`, lastAttemptedAt, url: page(index) };
    };
    const fresh = pages(50, 60).map((address) => {
        return { url: address };
    });

    it("admits the pages the record has no row for first while it has room, then takes the ones tried longest ago", () => {
        const record = [row(1, 300), row(2, 100), row(3, 200)];

        expect(chooseBatch(record, fresh, { perRun: 5, size: 5 })).toStrictEqual([page(50), page(51), page(2), page(3), page(1)]);
        expect(chooseBatch(record, fresh, { perRun: 2, size: 10 })).toStrictEqual([page(50), page(51)]);
    });

    it("reads the pages tried longest ago once the record is full, and admits no page beyond the plan's size", () => {
        const record = [row(1, 300), row(2, 100), row(3, 200)];

        expect(chooseBatch(record, fresh, { perRun: 2, size: 3 })).toStrictEqual([page(2), page(3)]);
        // A plan that shrank under the record: still no new page, and the oldest first.
        expect(chooseBatch(record, fresh, { perRun: 1, size: 2 })).toStrictEqual([page(2)]);
    });

    it("breaks a tie by the address, so the same record gives the same batch", () => {
        expect(chooseBatch([row(9, 100), row(4, 100), row(7, 100)], [], { perRun: 2, size: 9 })).toStrictEqual([page(4), page(7)]);
    });

    it("never chooses a page of the sample, and does not count it against the plan's size", () => {
        const record = [row(1, 10, true), row(2, 20), row(3, 30)];

        // The sample's page is no member: two members fill a size of two, and one more fits in a size of three.
        expect(chooseBatch(record, fresh, { perRun: 3, size: 2 })).toStrictEqual([page(2), page(3)]);
        expect(chooseBatch(record, fresh, { perRun: 3, size: 3 })).toStrictEqual([page(50), page(2), page(3)]);
    });

    it("reads nothing when the plan reads nothing beyond the sample, and no more pages than the record can hold", () => {
        expect(chooseBatch([row(1, 1)], fresh, { perRun: 0, size: 0 })).toStrictEqual([]);
        expect(chooseBatch([], fresh, { perRun: 30, size: 4 })).toStrictEqual([page(50), page(51), page(52), page(53)]);
    });
});

describe("the next batch when pages rest", () => {
    const DAY_MS = 86_400_000;
    const NOW = 100 * DAY_MS;
    const row = (index: number, lastAttemptedAt: number, failures?: number): RecordedPage => {
        return { failures, isSample: false, key: `${HOST}/a/${String(index).padStart(2, "0")}`, lastAttemptedAt, url: page(index) };
    };

    it("leaves a page with three failures in a row out while it rests, and does not count it against the plan's size", () => {
        const record = [row(1, NOW - DAY_MS, 3), row(2, NOW - 2 * DAY_MS), row(3, NOW - 3 * DAY_MS, 2)];
        const fresh = [{ url: page(50) }, { url: page(51) }];

        expect(chooseBatch(record, fresh, { perRun: 3, size: 3 }, NOW)).toStrictEqual([page(50), page(3), page(2)]);
    });

    it("takes the page again once its rest is over", () => {
        const record = [row(1, NOW - 40 * DAY_MS, 3), row(2, NOW - DAY_MS)];

        expect(chooseBatch(record, [], { perRun: 2, size: 5 }, NOW)).toStrictEqual([page(1), page(2)]);
    });
});

describe("the coverage of a record", () => {
    const scanned = (isSample: boolean): { isSample: boolean; lastScannedAt: number } => {
        return { isSample, lastScannedAt: 4 };
    };
    const tried = { isSample: false, lastScannedAt: 0 };

    it("counts the pages with a scan date, the sample's included, against the pages of the site's page list", () => {
        expect(coverageOf([scanned(true), scanned(false), tried], { cap: 100, known: 41 })).toStrictEqual({ scanned: 2, total: 41 });
    });

    it("measures against the plan's size when the page list is longer", () => {
        expect(coverageOf([scanned(true), scanned(false)], { cap: 10, known: 400 })).toStrictEqual({ scanned: 2, total: 10 });
    });

    it("has nothing to say about a site that has no record yet", () => {
        expect(coverageOf([], { cap: 100, known: 41 })).toBeUndefined();
    });

    it("gives no total for pages that do not rotate, so a plan without rotation is not given a figure for the site", () => {
        expect(coverageOf([scanned(true)], { cap: 10, known: 41 })).toStrictEqual({ scanned: 1 });
    });

    it("gives no total when the page list is unknown, empty, or smaller than what was scanned", () => {
        const record = [scanned(true), scanned(false), scanned(false)];

        expect(coverageOf(record, { cap: 100, known: undefined })).toStrictEqual({ scanned: 3 });
        expect(coverageOf(record, { cap: 100, known: 0 })).toStrictEqual({ scanned: 3 });
        expect(coverageOf(record, { cap: 100, known: 2 })).toStrictEqual({ scanned: 3 });
        // Cut by the plan under what was scanned (a downgrade).
        expect(coverageOf(record, { cap: 2, known: 41 })).toStrictEqual({ scanned: 3 });
    });
});

describe("a finding that names its places only", () => {
    const KEY = "a11y-violation|image-alt";
    const at = (...places: string[]): StoredFinding => {
        return { group: "accessibility", key: KEY, places, ruleId: "a11y-violation", severity: "medium", title: "Alternativtexte" };
    };
    const none: StoredFinding = { group: "accessibility", key: "a11y-info-page-missing", ruleId: "a11y-info-page-missing", severity: "medium", title: "Erklärung" };
    const keys = (...addresses: string[]): Set<string> => new Set(addresses.map((address) => address.replace("https://", "")));
    const input = (scanned: ReadonlySet<string> | undefined, { a11yInRotation, a11yRecord, ...rest }: Partial<SettleInput> & { a11yInRotation?: ReadonlySet<string>; a11yRecord?: A11yScan["record"] } = {}): SettleInput => {
        return { a11y: scanned === undefined ? undefined : { inRotation: a11yInRotation, record: a11yRecord, scanned }, judged: new Set<string>(), ...rest };
    };
    const before = (...findings: StoredFinding[]) => {
        return { at: 1, findings, rulesVersion: 3, runId: "r1" };
    };
    const now = { findings: [], rulesVersion: 3 };
    const nowWith = (...findings: StoredFinding[]) => {
        return { findings, rulesVersion: 3 };
    };

    /*
     * One rule and one kind of violation are one finding across pages and across checks: its key is the rule and the axe rule, never the page that
     * failed first. Its places are the pages that fail, merged across checks. A check that scans only some of them can say nothing about the rest, so:
     *
     * - a place the check scanned is kept only while it still fails (it is among the finding's places now); one that passes is dropped;
     * - a place the check did not scan is kept, as it was, unless it is no longer in the rotation (its page left the page list or the record);
     * - the finding is fixed only when no place is left, carried (with the places that are left) when the check shows it nowhere and some are;
     * - when the engine cut the finding's list of elements, a scanned place that is not listed may still fail, so it is kept.
     */

    it("is fixed only when the check scanned every one of its places and the finding is gone", () => {
        const result = settleRun(before(at(page(1), page(2))), now, input(keys(page(1), page(2))));

        expect(result.diff).toMatchObject({ fixed: [KEY], unchanged: 0 });
        expect(result.findings).toStrictEqual([]);
    });

    it("stays open, with the pages not scanned, when the check scanned one of its places that passes and not the others", () => {
        const result = settleRun(before(at(page(1), page(2))), now, input(keys(page(1))));

        expect(result.diff).toMatchObject({ carried: 1, fixed: [], unchanged: 1 });
        expect(result.findings.map((finding) => [finding.key, finding.places, finding.lastSeenRunId])).toStrictEqual([[KEY, [page(2)], "r1"]]);
        expect(result.carriedKeys).toStrictEqual(new Set([KEY]));
    });

    it("is carried whole, counted as unchanged and not fixed, when the check scanned none of its places", () => {
        const result = settleRun(before(at(page(1), page(2))), now, input(keys(page(9))));

        expect(result.diff).toMatchObject({ carried: 1, fixed: [], unchanged: 1 });
        expect(result.findings.map((finding) => [finding.key, finding.places, finding.lastSeenRunId])).toStrictEqual([[KEY, [page(1), page(2)], "r1"]]);
    });

    it("is one finding over the batches of different checks: the pages of an earlier check that this one did not scan are kept beside the ones it found", () => {
        const result = settleRun(before(at(page(3), page(7))), nowWith(at(page(35))), input(keys(page(0), page(35))));

        expect(result.diff).toMatchObject({ fixed: [], new: [], unchanged: 1 });
        expect(result.findings.map((finding) => [finding.key, finding.places])).toStrictEqual([[KEY, [page(35), page(3), page(7)]]]);
        expect(result.counts).toMatchObject({ medium: 1 });
    });

    it("drops the pages of an earlier check that this one scanned and found clean, and keeps the finding for the ones that still fail", () => {
        const result = settleRun(before(at(page(0), page(25))), nowWith(at(page(25))), input(keys(page(0), page(25))));

        expect(result.findings.map((finding) => finding.places)).toStrictEqual([[page(25)]]);
        expect(result.diff).toMatchObject({ fixed: [], new: [], unchanged: 1 });
    });

    it("keeps a scanned place that is not listed when the engine cut the list of elements: it may still fail", () => {
        const result = settleRun(before(at(page(0), page(25))), { ...nowWith(at(page(25))), placesCut: new Set([KEY]) }, input(keys(page(0), page(25))));

        expect(result.findings.map((finding) => finding.places)).toStrictEqual([[page(25), page(0)]]);
        expect(result.findings[0]).not.toHaveProperty("placesCut");
    });

    it("drops a place that is no longer in the rotation, and closes the finding when none is left, instead of carrying it for ever", () => {
        const rotation = (...addresses: string[]) => input(keys(page(9)), { a11yInRotation: keys(page(9), ...addresses) });

        const left = settleRun(before(at(page(1), page(2))), now, rotation(page(2)));

        expect(left.findings.map((finding) => finding.places)).toStrictEqual([[page(2)]]);
        expect(left.diff).toMatchObject({ carried: 1, fixed: [] });

        const closed = settleRun(before(at(page(1))), now, rotation());

        expect(closed.diff).toMatchObject({ fixed: [KEY] });
        expect(closed.findings).toStrictEqual([]);

        const present = settleRun(before(at(page(1), page(2))), nowWith(at(page(5))), input(keys(page(5), page(9)), { a11yInRotation: keys(page(5), page(9), page(2)) }));

        expect(present.findings.map((finding) => finding.places)).toStrictEqual([[page(5), page(2)]]);
    });

    it("keeps at most 100 places of the merged list, the pages found now first", () => {
        const result = settleRun(before(at(...pages(100, 180))), nowWith(at(...pages(0, 25))), input(keys(page(0))));

        expect(result.findings[0]?.places).toHaveLength(100);
        expect(result.findings[0]?.places?.slice(0, 25)).toStrictEqual(pages(0, 25));
    });

    describe("over more pages than the merged list keeps", () => {
        /** The rotation's record as `settleSite` reads it before the check: every page of `0..200` with the time it was last scanned. */
        const record = (lastScannedAt: (index: number) => number) => Array.from({ length: 200 }, (_value, index) => ({ key: [...keys(page(index))][0] as string, lastScannedAt: lastScannedAt(index), url: page(index) }));
        const overflowed = () => settleRun(before(at(...pages(100, 200))), nowWith(at(...pages(0, 25))), input(keys(...pages(0, 25))));

        it("forgets the pages beyond the limit and remembers that it did", () => {
            const result = overflowed();

            expect(result.findings[0]?.places).toHaveLength(100);
            expect(result.findings[0]?.places).not.toContain(page(199));
            expect(result.findings[0]?.placesForgotten).toBe(true);
        });

        it("is not fixed when the pages it remembers pass but the ones it forgot were not scanned since, and keeps those open", () => {
            const first = overflowed();
            const second = settleRun({ at: 2, findings: first.findings, rulesVersion: 3, runId: "r2" }, now, input(keys(...pages(0, 175)), { a11yRecord: record(() => 1) }));

            expect(second.diff.fixed).toStrictEqual([]);
            expect(second.diff).toMatchObject({ carried: 1, unchanged: 1 });
            expect(second.findings[0]?.places).toStrictEqual(pages(175, 200));
        });

        it("does not report the finding as new when it fails on a forgotten page again", () => {
            const first = overflowed();
            const second = settleRun({ at: 2, findings: first.findings, rulesVersion: 3, runId: "r2" }, now, input(keys(...pages(0, 175)), { a11yRecord: record(() => 1) }));
            const third = settleRun({ at: 3, findings: second.findings, rulesVersion: 3, runId: "r3" }, nowWith(at(page(180))), input(keys(page(180))));

            expect(third.diff).toMatchObject({ fixed: [], new: [] });
        });

        it("is fixed once the forgotten pages are scanned and pass", () => {
            const first = overflowed();
            const second = settleRun({ at: 2, findings: first.findings, rulesVersion: 3, runId: "r2" }, now, input(keys(...pages(0, 175)), { a11yRecord: record(() => 1) }));
            const partly = settleRun({ at: 3, findings: second.findings, rulesVersion: 3, runId: "r3" }, now, input(keys(...pages(175, 190)), { a11yRecord: record((index) => (index < 175 ? 3 : 1)) }));

            expect(partly.diff).toMatchObject({ carried: 1, fixed: [] });
            expect(partly.findings[0]?.places).toStrictEqual(pages(190, 200));

            const done = settleRun({ at: 4, findings: partly.findings, rulesVersion: 3, runId: "r4" }, now, input(keys(...pages(190, 200)), { a11yRecord: record((index) => (index < 175 ? 3 : index < 190 ? 4 : 1)) }));

            expect(done.diff.fixed).toStrictEqual([KEY]);
            expect(done.findings).toStrictEqual([]);
        });

        it("is fixed as before when no place was ever forgotten", () => {
            const result = settleRun(before(at(page(1))), now, input(keys(page(1)), { a11yRecord: record(() => 1) }));

            expect(result.diff.fixed).toStrictEqual([KEY]);
        });
    });

    it("keeps today's behaviour for a finding with no places, and for a check that does not say which pages it scanned", () => {
        expect(settleRun(before(none), now, input(keys(page(9)))).diff.fixed).toStrictEqual(["a11y-info-page-missing"]);
        expect(settleRun(before(at(page(1))), now, input(undefined)).diff.fixed).toStrictEqual([KEY]);
    });

    it("tells a place by its normalised address, however the finding wrote it", () => {
        expect(settleRun(before(at("https://www.kunde.example.de/a/01/")), now, input(keys(page(1)))).diff.fixed).toStrictEqual([KEY]);
        expect(settleRun(before(at(page(1), page(2))), now, input(keys(page(1)))).diff.fixed).toStrictEqual([]);
    });

    it("counts every place as scanned when two finished checks are compared, where each side already holds what its check showed", () => {
        expect(changeBetween(before(at(page(1))), now).fixed).toStrictEqual([KEY]);
    });

    it("names, by key, the findings whose list of places the engine cut, and never stores it on a finding", () => {
        const base = report({
            findings: [
                { observation: "Die Regel `image-alt` meldet Elemente.", ruleId: "a11y-violation", severity: "medium" },
                { observation: "Die Regel `color-contrast` meldet Elemente.", ruleId: "a11y-violation", severity: "medium" },
                { observation: "Die Regel `label` meldet Elemente.", ruleId: "a11y-violation", severity: "medium" },
            ],
        });
        const places = [{ page: page(1), selector: "img" }];
        // The first lists fewer elements than it has, the second all of them, and the third is about a page of its own.
        const extra = [{ anchor: "cut", locationsTotal: 40 }, { anchor: "whole", locationsTotal: 1 }, { anchor: "paged", locationsTotal: 40, page: page(3) }];
        const withLocations = { ...base, findings: base.findings.map((entry, index) => ({ ...entry, locations: places, ...extra[index] })) };

        expect([...placesCutKeys(withLocations)]).toStrictEqual(["cut"]);
        expect(storedFindings(withLocations).some((entry) => "placesCut" in entry)).toBe(false);
    });

    it("keeps the pages of the finding's places, each once and at most 25, and none for a finding with a page", () => {
        const base = report({ findings: [{ observation: "Die Regel `image-alt` meldet Elemente.", ruleId: "a11y-violation", severity: "medium" }] });
        const places = [...pages(0, 30), page(0)].map((address) => {
            return { page: address, selector: "img" };
        });
        const withPlaces = { ...base, findings: [{ ...base.findings[0]!, locations: places }] };
        const withPage = { ...base, findings: [{ ...base.findings[0]!, locations: places, page: page(3) }] };

        expect(storedFindings(withPlaces)[0]?.places).toStrictEqual(pages(0, 25));
        expect(storedFindings(withPage)[0]).not.toHaveProperty("places");
        expect(storedFindings(base)[0]).not.toHaveProperty("places");
    });
});

describe("the engine's batch route", () => {
    const answerWith = (body: unknown, init?: ResponseInit) => vi.fn(async () => Response.json(body, init));

    it("sends the addresses and the tabs, signed, and hands back the addresses it started on and the pages as they came", async () => {
        const fetchFn = answerWith({ attempted: [page(1)], ms: 5, pages: [{ role: "rotation", state: "scanned", url: page(1) }] });
        const batch = await callEngineAccessibility(fetchFn, "http://engine.test/", { origin: START, pages: [page(1)], tabs: 3 }, "secret");

        expect(batch).toStrictEqual({ attempted: [page(1)], pages: [{ role: "rotation", state: "scanned", url: page(1) }] });

        const [target, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];

        expect(target).toBe("http://engine.test/accessibility");
        expect(JSON.parse(String(init.body))).toStrictEqual({ origin: START, pages: [page(1)], tabs: 3 });
        expect((init.headers as Record<string, string>)["x-engine-signature"]).toMatch(/^v1=[0-9a-f]{64}$/);
    });

    it("is undefined, never an error, for a refusal, an error answer, a wrong shape and a failed request", async () => {
        const call = async (fetchFn: Parameters<typeof callEngineAccessibility>[0]) => callEngineAccessibility(fetchFn, "http://engine.test", { origin: START, pages: [page(1)] }, undefined);

        expect(await call(answerWith({ error: "browser_unavailable" }))).toBeUndefined();
        expect(await call(answerWith({ attempted: [page(1)], pages: [] }, { status: 502 }))).toBeUndefined();
        expect(await call(answerWith({ attempted: "no", pages: [] }))).toBeUndefined();
        expect(await call(answerWith({ attempted: [], pages: Array.from({ length: 61 }, () => ({ url: page(1) })) }))).toBeUndefined();
        expect(await call(async () => Promise.reject(new Error("down")))).toBeUndefined();
        expect(await callEngineAccessibility(answerWith({}), undefined, { origin: START, pages: [page(1)] }, undefined)).toBeUndefined();
    });

    it("reads the addresses in batches of 60, skips a batch that failed, and orders the pages by address whatever batch they came in", async () => {
        const seen: string[][] = [];
        const fetchFn = vi.fn(async (_input: string, init?: RequestInit) => {
            const { pages: asked } = JSON.parse(String(init?.body)) as { pages: string[] };

            seen.push(asked);

            return seen.length === 1 ? Response.json({ error: "browser_unavailable" }) : Response.json({ attempted: asked, ms: 1, pages: asked.map((address) => ({ role: "rotation", state: "scanned", url: address })) });
        });
        const read = await readBatches(fetchFn, { addresses: pages(0, 90), baseUrl: "http://engine.test", origin: START, secret: undefined });

        expect(seen.map((batch) => batch.length)).toStrictEqual([MAX_BATCH_ADDRESSES, 30]);
        expect(read.attempted).toStrictEqual(pages(60, 90));
        expect(read.pages.map((entry) => entry["url"])).toStrictEqual(pages(60, 90));
        // The first batch got no answer: its addresses were tried, though not started on.
        expect(read.unanswered).toStrictEqual(pages(0, 60));
    });

    it("hands the check only the pages the engine started on, or refused to read: a page the budget never reached makes no row", async () => {
        // 60 pages, 30 reached: 28 scanned, 2 failed in the browser; 29 never started (the budget ran out) and one that robots.txt closed.
        const answer = [
            ...pages(0, 28).map((address) => ({ role: "rotation", state: "scanned", url: address })),
            ...pages(28, 30).map((address) => ({ reason: "timeout", role: "rotation", state: "not-scanned", url: address })),
            ...pages(30, 59).map((address) => ({ reason: "deadline", role: "rotation", state: "not-scanned", url: address })),
            { reason: "page-not-read", role: "rotation", state: "not-scanned", url: page(59) },
        ];
        const fetchFn = answerWith({ attempted: pages(0, 30), ms: 1, pages: answer });
        const read = await readBatches(fetchFn, { addresses: pages(0, 60), baseUrl: "http://engine.test", origin: START, secret: undefined });

        expect(read.attempted).toStrictEqual(pages(0, 30));
        expect(read.failed).toStrictEqual(pages(28, 30));
        expect(read.pages.filter((entry) => entry["state"] === "not-scanned").map((entry) => [entry["url"], entry["reason"]])).toStrictEqual([...pages(28, 30).map((address) => [address, "timeout"]), [page(59), "page-not-read"]]);
        expect(read.pages).toHaveLength(31);
    });

    it("counts no failure for a page that a worker's error left unreached: the reason `error` is the page's own only when the page was started on", async () => {
        const answer = [
            { reason: "error", role: "rotation", state: "not-scanned", url: page(0) },
            { reason: "error", role: "rotation", state: "not-scanned", url: page(1) },
        ];
        const fetchFn = answerWith({ attempted: [page(0)], ms: 1, pages: answer });
        const read = await readBatches(fetchFn, { addresses: pages(0, 2), baseUrl: "http://engine.test", origin: START, secret: undefined });

        expect(read.failed).toStrictEqual([page(0)]);
        expect(read.pages.map((entry) => entry["url"])).toStrictEqual([page(0)]);
    });

    it("tells a page that was started on by its address as the record keys it, not by how the engine wrote it", async () => {
        const fetchFn = answerWith({ attempted: [`https://www.${HOST}/a/00/`], ms: 1, pages: [{ reason: "deadline", role: "rotation", state: "not-scanned", url: page(0) }] });
        const read = await readBatches(fetchFn, { addresses: [page(0)], baseUrl: "http://engine.test", origin: START, secret: undefined });

        expect(read.pages).toHaveLength(1);
    });

    it("starts no further batch when another would not end inside the time the service gives the batches, but always the first", async () => {
        let clock = 0;
        const fetchFn = vi.fn(async (_input: string, init?: RequestInit) => {
            const { pages: asked } = JSON.parse(String(init?.body)) as { pages: string[] };

            clock += 200_000;

            return Response.json({ attempted: asked, ms: 1, pages: [] });
        });
        const read = await readBatches(fetchFn, { addresses: pages(0, 90), baseUrl: "http://engine.test", origin: START, now: () => clock, secret: undefined });

        expect(fetchFn).toHaveBeenCalledTimes(1);
        expect(read.attempted).toStrictEqual(pages(0, 60));
        // The batch that was left out for time was never asked for: it is not unanswered either.
        expect(read.unanswered).toStrictEqual([]);
    });
});

/** The website as the fake engine knows it: its page list, and which accessibility finding is on which pages. */
interface World {
    /** The batches the service asked for, in order. */
    batches: { pages: string[]; tabs?: number }[];
    /** The batches (counted from 1) the engine answers with an error. */
    failing: Set<number>;
    /** The pages of batches each check carried, in order. */
    joined: string[][];
    listed: string[];
    /** Pages the browser could not scan: a batch starts on them and scans nothing. */
    lost: Set<string>;
    /** Pages that answer a batch with a challenge page: not scanned, for a reason that is not the page's own. */
    challenged: Set<string>;
    /** Without the list of scanned pages (the browser scan did not run). */
    legacyScanList: boolean;
    noScanList: boolean;
    /** Pages the check's own selection scans besides the start page (the sample): they are in no batch. */
    sample: string[];
    /** Pages a batch never started on, because its time ran out first: not among the addresses the engine answers as attempted. */
    unreached: Set<string>;
    /** A finding by anchor: the pages it is on; none is a finding about the site as a whole. */
    violations: { anchor: string; pages: string[] }[];
}

const world: World = { batches: [], challenged: new Set(), failing: new Set(), joined: [], listed: [], legacyScanList: false, lost: new Set(), noScanList: false, sample: [], unreached: new Set(), violations: [] };

const answerCheck = (body: { a11yPages?: { state: string; url: string }[] }) => {
    const joined = (body.a11yPages ?? []).filter((entry) => entry.state === "scanned").map((entry) => entry.url);
    const scanned = [START, ...world.sample, ...joined];
    const found = world.violations.flatMap((violation) => {
        const places = violation.pages.filter((address) => scanned.includes(address));

        return violation.pages.length === 0 || places.length > 0 ? [{ anchor: violation.anchor, places }] : [];
    });
    const base = report({ findings: found.map((entry) => ({ observation: `Die Regel \`${entry.anchor}\` meldet Elemente.`, ruleId: "a11y-violation", severity: "medium" })) });

    world.joined.push((body.a11yPages ?? []).map((entry) => entry.url));

    return {
        inventory: {
            ...(world.noScanList || world.legacyScanList ? {} : { a11yScanned: scanned }),
            attempted: [START],
            judged: [START],
            read: [START],
            // An engine from before the list had a field of its own put it under a key of `ruleJudged`.
            ruleJudged: world.legacyScanList ? { "a11y-scanned": scanned } : {},
            source: "sitemap",
            truncated: false,
            urls: world.listed.map((address) => {
                return { section: "/", url: address };
            }),
        },
        ms: 5,
        report: {
            ...base,
            findings: base.findings.map((finding, index) => {
                const entry = found[index]!;

                return { ...finding, anchor: entry.anchor, ...(entry.places.length === 0 ? {} : { locations: entry.places.map((address) => ({ page: address, selector: "img" })) }) };
            }),
        },
    };
};

const tokens = new Map<string, string>();

const network = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target = new URL(String(input));

    if (target.hostname === "engine.test") {
        const body = JSON.parse(String(init?.body)) as { a11yPages?: { state: string; url: string }[]; origin?: string; pages?: string[]; tabs?: number };

        if (target.pathname === "/accessibility") {
            world.batches.push({ pages: body.pages ?? [], ...(body.tabs === undefined ? {} : { tabs: body.tabs }) });

            // As the engine's route does: one address of another site refuses the whole batch.
            if ((body.pages ?? []).some((address) => new URL(address).hostname.replace(/^www\./, "") !== new URL(body.origin ?? "").hostname.replace(/^www\./, ""))) {
                return Response.json({ error: "bad_request" }, { status: 400 });
            }

            if (world.failing.has(world.batches.length)) {
                return Response.json({ error: "browser_unavailable" });
            }

            const asked = body.pages ?? [];

            if (world.unreached.size > 0) {
                // The budget ran out: the pages it never reached come back as not scanned for the time, and are not among the ones the engine started on.
                return Response.json({
                    attempted: asked.filter((address) => !world.unreached.has(address)),
                    ms: 1,
                    pages: asked.map((address) => (world.unreached.has(address) ? { reason: "deadline", role: "rotation", state: "not-scanned", url: address } : world.lost.has(address) ? { reason: "timeout", role: "rotation", state: "not-scanned", url: address } : { role: "rotation", state: "scanned", url: address })),
                });
            }

            return Response.json({ attempted: asked, ms: 1, pages: asked.map((address) => (world.lost.has(address) ? { reason: "timeout", role: "rotation", state: "not-scanned", url: address } : world.challenged.has(address) ? { reason: "challenge-page", role: "rotation", state: "not-scanned", url: address } : { role: "rotation", state: "scanned", url: address })) });
        }

        return Response.json(answerCheck(body));
    }

    if (target.hostname === "cloudflare-dns.com") {
        return Response.json({ Status: 0 });
    }

    const token = tokens.get(target.hostname);

    return target.pathname === "/" && token ? new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head></html>`, { headers: { "content-type": "text/html" } }) : new Response("nope", { status: 404 });
}) as typeof fetch;

const harness = () =>
    lunoraTest(schema, {
        env: { ENGINE_URL: "http://engine.test" },
        fetch: network,
        functions: {
            "alerts:deliverData": alerts.deliverData,
            "inventory:record": inventory.record,
            "metrics:increment": metrics.increment,
            "privacy:eraseOrganization": privacy.eraseOrganization,
            "referrals:noteHost": referrals.noteHost,
            "runs:eraseSiteRuns": runs.eraseSiteRuns,
            "runs:execute": runs.execute,
            "runs:fail": runs.fail,
            "runs:finish": runs.finish,
            "runs:runTarget": runs.runTarget,
            "runs:scheduled": runs.scheduled,
            "sites:recordVerification": sites.recordVerification,
            "sites:reserveCheck": sites.reserveCheck,
            "sites:verificationTarget": sites.verificationTarget,
            "trials:noteHost": trials.noteHost,
            "verification:recheck": verification.recheck,
        },
        shardKey: ORG,
    }).withIdentity(owner);

type Harness = ReturnType<typeof harness>;
let current: Harness | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T10:00:00Z"));
    tokens.clear();
    world.batches = [];
    world.failing = new Set();
    world.joined = [];
    world.listed = [START];
    world.lost = new Set();
    world.challenged = new Set();
    world.legacyScanList = false;
    world.noScanList = false;
    world.sample = [];
    world.unreached = new Set();
    world.violations = [];
});

afterEach(() => {
    current?.close();
    current = undefined;
    vi.useRealTimers();
});

const settle = async (t: Harness): Promise<void> => {
    for (let round = 0; round < 3; round += 1) {
        await t.scheduler.advance(1000);
    }
};

/** A verified site on a plan whose first check (it knows no page list yet, so it reads no batch) has run. */
const siteOn = async (plan: "agency" | "free" | "pro", listed: string[]) => {
    const t = (current = harness());

    world.listed = listed;
    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan }));

    const siteId = await t.mutation(sites.create, { address: HOST, cadence: plan === "free" ? "monthly" : plan === "pro" ? "weekly" : "daily", language: "de" });

    tokens.set(HOST, (await t.query(sites.get, { siteId })).site.verification.token);
    await t.action(verification.check, { siteId });
    await settle(t);

    return { siteId, t };
};

/**
 * Moves both clocks on. A function the scheduler runs (the check itself) reads `ctx.now` from the scheduler's clock, which starts at the harness's
 * creation and moves only with `scheduler.advance`; the mutation that starts it reads the faked `Date`. Moving only the second leaves the check's stamps seconds apart.
 */
const later = async (t: Harness, ms: number): Promise<void> => {
    vi.setSystemTime(Date.now() + ms);
    await t.scheduler.advance(ms);
};

/** The next check on request, an hour later, so that what each page was last tried at differs between checks. */
const check = async (t: Harness, siteId: Awaited<ReturnType<typeof siteOn>>["siteId"]): Promise<void> => {
    await later(t, 3_600_000);
    await t.mutation(runs.start, { siteId });
    await settle(t);
};

const latest = async (t: Harness, siteId: Awaited<ReturnType<typeof siteOn>>["siteId"]) => (await t.query(runs.list, { siteId }))[0]!;

const recordOf = async (t: Harness) =>
    t.run((ctx) => ctx.db.query("site_a11y_pages").collect());

const members = async (t: Harness): Promise<string[]> =>
    (await recordOf(t))
        .filter((row) => !row.isSample)
        .map((row) => row.url)
        .toSorted();

describe("a site's rotation over several checks", () => {
    it("reads no batch in the first check, which knows no page list, and records the pages the engine scanned as the sample's", async () => {
        const { t } = await siteOn("pro", [START, ...pages(0, 40)]);

        expect(world.batches).toStrictEqual([]);
        expect((await recordOf(t)).map((row) => [row.url, row.isSample])).toStrictEqual([[START, true]]);
    });

    it("sends the next batch to the engine before the check, with three tabs, and joins what it scanned to the check's scan", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 40)]);

        await check(t, siteId);

        expect(world.batches).toHaveLength(1);
        expect(world.batches[0]?.tabs).toBe(3);
        // The check carried the batch's pages, in the order of their addresses, though the batch holds them in the order of its choice.
        expect(world.joined.at(-1)).toStrictEqual(pages(0, 30));
        expect(await members(t)).toStrictEqual(pages(0, 30));
        expect((await latest(t, siteId)).state).toBe("complete");
    });

    it("reads pages never read first, then the ones tried longest ago, never the sample's page, and 30 a check on Pro", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 40)]);

        await check(t, siteId);
        await check(t, siteId);
        await check(t, siteId);

        const second = world.batches[1]!.pages.toSorted();
        const third = world.batches[2]!.pages.toSorted();

        // The second check: the ten pages the record had no row for, and the twenty first tried, in the order of their addresses.
        expect(second).toStrictEqual([...pages(0, 20), ...pages(30, 40)]);
        // The third: the ten the second did not touch (tried longest ago), then the twenty that were tried at the second check and the first, in the order of their addresses.
        expect(third).toStrictEqual(pages(20, 30).concat(pages(0, 20)).toSorted());
        expect(world.batches.flatMap((batch) => batch.pages)).not.toContain(START);
        expect(world.batches.every((batch) => batch.pages.length === 30)).toBe(true);
    });

    it("reads no batch on Free, which reads nothing beyond the sample, and no more pages than the plan's rotation holds on Pro", async () => {
        const free = await siteOn("free", [START, ...pages(0, 40)]);

        await check(free.t, free.siteId);
        expect(world.batches).toStrictEqual([]);
        current?.close();

        world.batches = [];

        const pro = await siteOn("pro", [START, ...pages(0, 120)]);

        for (let round = 0; round < 5; round += 1) {
            await check(pro.t, pro.siteId);
        }

        // Pro holds 90 pages beyond the sample: three checks fill it, the next ones read what was tried longest ago and admit no page beyond it.
        const filled = new Set(world.batches.slice(0, 3).flatMap((batch) => batch.pages));

        expect(filled.size).toBe(90);
        expect((await members(pro.t)).length).toBe(90);
        expect(world.batches.slice(3).flatMap((batch) => batch.pages).every((address) => filled.has(address))).toBe(true);
    });

    it("reads Agency's 90 pages in two batches, and goes on with the check when one of them failed, leaving its pages unscanned", async () => {
        const { siteId, t } = await siteOn("agency", [START, ...pages(0, 100)]);

        world.failing = new Set([1]);
        await check(t, siteId);

        expect(world.batches.map((batch) => batch.pages.length)).toStrictEqual([60, 30]);
        expect((await latest(t, siteId)).state).toBe("complete");
        // Only the second batch was joined and scanned; the first one's pages were tried, so they are in the record, unscanned, and no longer first in line.
        expect(world.joined.at(-1)).toStrictEqual(pages(60, 90));
        expect(await members(t)).toStrictEqual(pages(0, 90));
        expect((await recordOf(t)).filter((row) => !row.isSample && row.lastScannedAt > 0).map((row) => row.url).toSorted()).toStrictEqual(pages(60, 90));

        world.failing = new Set();
        await check(t, siteId);

        expect(world.batches.slice(2).flatMap((batch) => batch.pages)).toContain(page(90));
        expect(world.batches.slice(2)[0]?.pages).not.toStrictEqual(pages(0, 60));
    });

    it("sends the check without the pages of a batch that failed, and without any batch when all fail", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 40)]);

        world.failing = new Set([1]);
        await check(t, siteId);

        expect((await latest(t, siteId)).state).toBe("complete");
        expect(world.joined.at(-1)).toStrictEqual([]);
        // Nothing was scanned, but the pages were tried: they are in the record, unscanned.
        expect(await members(t)).toStrictEqual(pages(0, 30));
        expect((await recordOf(t)).filter((row) => row.lastScannedAt > 0).map((row) => row.url)).toStrictEqual([START]);
    });

    it("moves a page the browser cannot scan to the back of the rotation without recording it as scanned", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 40)]);

        world.lost = new Set([page(3)]);
        await check(t, siteId);

        const lost = (await recordOf(t)).find((row) => row.url === page(3));
        const read = (await recordOf(t)).find((row) => row.url === page(4));

        expect(lost?.lastScannedAt).toBe(0);
        // Tried at this check, like the page that was read.
        expect(lost?.lastAttemptedAt).toBe(read?.lastAttemptedAt);
        expect(lost?.lastAttemptedAt).toBeGreaterThan(Date.now() - 3_600_000);

        await check(t, siteId);

        // The second check stamps what it tries an hour after the first, as the helper says.
        expect((await recordOf(t)).find((row) => row.url === page(4))!.lastAttemptedAt - read!.lastAttemptedAt).toBeGreaterThanOrEqual(3_600_000);

        // Tried at the second check like the others, so it is not first in line again while the ones never read are.
        expect(world.batches[1]?.pages).toContain(page(30));
    });

    it("leaves the pages a batch never reached out of the check and queued: no row, no attempt, no failure, and first in line at the next check", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 40)]);

        await check(t, siteId);

        const before = new Map((await recordOf(t)).map((row) => [row.url, row]));
        // The second check's batch holds ten pages the record has no row for and the twenty tried longest ago; its budget runs out before it starts on
        // the ten new ones and on ten of the others, and one page it did start on fails for its own reason.
        const unreached = new Set([...pages(30, 40), ...pages(10, 20)]);

        world.unreached = unreached;
        world.lost = new Set([page(3)]);
        await check(t, siteId);

        const carried = world.joined.at(-1)!;

        expect(carried.filter((address) => unreached.has(address))).toStrictEqual([]);
        expect(carried).toStrictEqual(pages(0, 10));
        // The failed page is carried too: it gets its row.
        expect(carried).toContain(page(3));

        const after = new Map((await recordOf(t)).map((row) => [row.url, row]));

        // No row for a page never started on, and the row of one that has a row is as the check before left it (no attempt stamped, no failure counted).
        for (const address of pages(30, 40)) {
            expect(after.has(address)).toBe(false);
        }

        for (const address of pages(10, 20)) {
            expect(after.get(address)).toStrictEqual(before.get(address));
        }

        expect(after.get(page(3))?.failures).toBe(1);
        expect(after.get(page(4))?.lastAttemptedAt).toBeGreaterThan(before.get(page(4))!.lastAttemptedAt);
        // The counts follow what was scanned: the start page and the nine pages that were scanned of the ten it reached; the rest of the record is as it was.
        expect((await latest(t, siteId)).a11yScanned).toBe(10);
        expect((await t.query(sites.get, { siteId })).a11yCoverage).toStrictEqual({ scanned: 31, total: 41 });

        world.unreached = new Set();
        world.lost = new Set();
        await check(t, siteId);

        // The pages never started on lead the next batch (the new ones first, then the ones tried longest ago), and nothing else came before them.
        expect(world.batches.at(-1)!.pages).toStrictEqual([...pages(30, 40), ...pages(10, 30)]);
    });

    it("records nothing, and stamps no attempt, when the browser scan did not run", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 40)]);

        const before = await recordOf(t);

        world.noScanList = true;
        await check(t, siteId);

        expect(await recordOf(t)).toStrictEqual(before);
        expect(await members(t)).toStrictEqual([]);
    });

    it("reads the scanned pages from an older engine that lists them under a key of ruleJudged, as from the field of their own", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 40)]);

        world.legacyScanList = true;
        await check(t, siteId);

        // The start page and the thirty pages of the batch, as when the engine sends the field of their own.
        expect((await t.query(sites.get, { siteId })).a11yCoverage).toStrictEqual({ scanned: 31, total: 41 });
        expect((await latest(t, siteId)).a11yScanned).toBe(31);
    });

    it("tells the site's page how many of its pages were scanned, and each run how many pages its browser scan scanned", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 40)]);

        // The first check scanned the sample's page only: the pages do not rotate yet.
        expect((await t.query(sites.get, { siteId })).a11yCoverage).toStrictEqual({ scanned: 1 });
        expect((await latest(t, siteId)).a11yScanned).toBe(1);

        world.lost = new Set([page(3)]);
        await check(t, siteId);

        // The start page and thirty batch pages are in the record, one of them tried and not scanned, against the 41 pages the site has.
        expect((await t.query(sites.get, { siteId })).a11yCoverage).toStrictEqual({ scanned: 30, total: 41 });
        expect((await latest(t, siteId)).a11yScanned).toBe(30);
    });

    it("measures against the plan's pages when the site has more", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 120)]);

        await check(t, siteId);

        expect((await t.query(sites.get, { siteId })).a11yCoverage).toStrictEqual({ scanned: 31, total: 100 });
    });

    it("gives no total when the page list is empty or smaller than what was scanned", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 40)]);

        await check(t, siteId);

        const known = async (count: number): Promise<void> => {
            await t.run(async (ctx) => {
                const { pageList } = (await ctx.db.get("sites", siteId))!;

                await ctx.db.patch("sites", siteId, { pageList: { ...pageList!, known: count } });
            });
        };

        await known(0);
        expect((await t.query(sites.get, { siteId })).a11yCoverage).toStrictEqual({ scanned: 31 });
        await known(20);
        expect((await t.query(sites.get, { siteId })).a11yCoverage).toStrictEqual({ scanned: 31 });
    });

    it("keeps no figure for a run whose browser scan did not run, and none for a site that has no record", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 40)]);

        world.noScanList = true;
        await check(t, siteId);

        expect((await latest(t, siteId)).a11yScanned).toBeUndefined();

        await t.run((ctx) => ctx.runMutation(runs.eraseSiteRuns, { organizationId: ORG, siteId: siteId as never }));
        expect((await t.query(sites.get, { siteId })).a11yCoverage).toBeUndefined();
    });

    it("gives a plan with no rotation a record of the sample's page only", async () => {
        const { siteId, t } = await siteOn("free", [START, ...pages(0, 40)]);

        await check(t, siteId);

        expect((await t.query(sites.get, { siteId })).a11yCoverage).toStrictEqual({ scanned: 1 });
        expect((await latest(t, siteId)).a11yScanned).toBe(1);
    });

    it("records the pages of a plan's own sample as the sample's and nothing else: its pages are in no batch, so none is struck", async () => {
        const { siteId, t } = await siteOn("free", [START, ...pages(0, 40)]);

        world.sample = pages(0, 3);
        await check(t, siteId);

        expect(world.batches).toStrictEqual([]);
        expect((await recordOf(t)).map((row) => [row.url, row.isSample, row.lastScannedAt > 0, row.failures ?? 0]).toSorted()).toStrictEqual([START, ...pages(0, 3)].map((address) => [address, true, true, 0]).toSorted());
        expect((await t.query(sites.get, { siteId })).a11yCoverage).toStrictEqual({ scanned: 4 });
        expect((await latest(t, siteId)).a11yScanned).toBe(4);
    });

    it("deletes the record with the site's runs", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 40)]);

        await check(t, siteId);
        expect((await recordOf(t)).length).toBeGreaterThan(0);
        await t.run((ctx) => ctx.runMutation(runs.eraseSiteRuns, { organizationId: ORG, siteId: siteId as never }));
        expect(await recordOf(t)).toStrictEqual([]);
    });
});

describe("a site whose page list holds pages of another site", () => {
    /** What a start page that redirects to another domain leaves in the page list: the navigation pages under the new host, keyed before the site's own. */
    const elsewhere = (count: number): string[] => Array.from({ length: count }, (_value, index) => `https://aaa.example.org/n${String(index).padStart(2, "0")}`);
    const seen = (): string[] => world.batches.flatMap((batch) => batch.pages);

    it("never offers an address of another site, so the batches go on over the pages of the site itself", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...elsewhere(60), ...pages(0, 40)]);

        await check(t, siteId);
        await check(t, siteId);
        await check(t, siteId);

        expect(world.batches).toHaveLength(3);
        expect(seen().every((address) => address.startsWith(`https://${HOST}/`))).toBe(true);
        expect(await members(t)).toStrictEqual(pages(0, 40));
        expect((await latest(t, siteId)).state).toBe("complete");
    });

    it("takes www and the case of the host for the site, and a subdomain or a longer host for another", async () => {
        const mine = [`https://www.${HOST}/a/50`, `https://${HOST.toUpperCase()}/a/51`];
        const others = [`https://sub.${HOST}/a/52`, `https://${HOST}.evil.example/a/53`, `https://${HOST}-two.example/a/54`];
        const { siteId, t } = await siteOn("pro", [START, ...others, ...mine]);

        await check(t, siteId);

        expect(seen().toSorted()).toStrictEqual(mine.toSorted());
    });

    it("moves a batch the engine refused or failed to the back of the rotation, so it does not lead every later check", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 40)]);

        world.failing = new Set([1]);
        await check(t, siteId);

        const tried = (await recordOf(t)).filter((row) => !row.isSample);

        expect(tried).toHaveLength(30);
        expect(tried.every((row) => row.lastScannedAt === 0 && row.lastAttemptedAt > 0)).toBe(true);

        world.failing = new Set();
        await check(t, siteId);

        // The ten pages the record has no row for come first, then the pages tried longest ago: not the same thirty again.
        expect(world.batches[1]?.pages.toSorted()).toStrictEqual([...pages(0, 20), ...pages(30, 40)]);
        expect(await members(t)).toStrictEqual(pages(0, 40));
        expect((await recordOf(t)).filter((row) => row.lastScannedAt > 0 && !row.isSample)).toHaveLength(30);
    });

    it("stamps an attempt for every batch that got no answer, and only for those", async () => {
        const { siteId, t } = await siteOn("agency", [START, ...pages(0, 100)]);

        world.failing = new Set([1, 2]);
        await check(t, siteId);

        expect(world.batches.map((batch) => batch.pages.length)).toStrictEqual([60, 30]);
        expect((await recordOf(t)).filter((row) => !row.isSample)).toHaveLength(90);
    });

    it("tells how many pages of the list are on another site, and leaves them out of the total", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...elsewhere(5), ...pages(0, 40)]);

        await check(t, siteId);

        expect((await t.query(sites.get, { siteId })).a11yCoverage).toStrictEqual({ offSite: 5, scanned: 31, total: 41 });
    });

    it("counts pages of hosts that only look like the site's own, and not its www variant or its host in capitals", async () => {
        const lookalikes = [`https://${HOST}.attacker.test/a`, `https://${HOST}-shop.test/a`, `https://${HOST}9.test/a`, `https://${HOST}./a`, `https://${HOST}.attacker.test`, `https://www-${HOST}/a`, `https://${HOST.replace(".", "")}/a`];
        const same = [`https://www.${HOST}/a/x`, `https://KUNDE.example.de/a/y`, `http://${HOST}:8080/a/z`];
        const { siteId, t } = await siteOn("pro", [START, ...lookalikes, ...same, ...elsewhere(2), ...pages(0, 40)]);

        await check(t, siteId);

        expect((await t.query(sites.get, { siteId })).a11yCoverage).toMatchObject({ offSite: 9, total: 44 });
    });

    it("says so, and claims no coverage, for a site whose page list holds nothing of its own", async () => {
        const { siteId, t } = await siteOn("pro", elsewhere(5));

        await check(t, siteId);

        expect(world.batches).toStrictEqual([]);
        expect((await t.query(sites.get, { siteId })).a11yCoverage).toMatchObject({ offSite: 5 });
        expect((await t.query(sites.get, { siteId })).a11yCoverage?.total).toBeUndefined();
    });
});

describe("a page that stays in the sitemap but no longer answers", () => {
    const DEAD = page(3);
    const DAY_MS = 86_400_000;
    const small = [START, ...pages(0, 6)];
    const entry = async (t: Harness, address: string) => (await recordOf(t)).find((row) => row.url === address);

    it("leaves the batches after three failed attempts in a row, and shows as not reachable on the site's page", async () => {
        const { siteId, t } = await siteOn("pro", small);

        await check(t, siteId);
        world.lost = new Set([DEAD]);
        await check(t, siteId);
        await check(t, siteId);
        expect((await entry(t, DEAD))?.failures).toBe(2);
        expect(world.batches.at(-1)?.pages).toContain(DEAD);

        await check(t, siteId);
        expect((await entry(t, DEAD))?.failures).toBe(3);
        expect((await t.query(sites.get, { siteId })).a11yCoverage).toStrictEqual({ scanned: 6, total: 6, unreachable: 1 });

        await check(t, siteId);
        await check(t, siteId);

        expect(world.batches.at(-1)?.pages).not.toContain(DEAD);
        expect(world.batches.at(-1)?.pages.toSorted()).toStrictEqual(pages(0, 6).filter((address) => address !== DEAD));
        expect((await entry(t, DEAD))?.failures).toBe(3);
    });

    it("counts only failures in a row: a scan resets them, and a batch that got no answer adds none", async () => {
        const { siteId, t } = await siteOn("pro", small);

        await check(t, siteId);
        world.lost = new Set([DEAD]);
        await check(t, siteId);
        await check(t, siteId);
        world.lost = new Set();
        await check(t, siteId);
        expect((await entry(t, DEAD))?.failures).toBe(0);

        world.lost = new Set([DEAD]);
        await check(t, siteId);
        world.failing = new Set([world.batches.length + 1, world.batches.length + 2, world.batches.length + 3]);
        await check(t, siteId);
        await check(t, siteId);
        await check(t, siteId);
        expect((await entry(t, DEAD))?.failures).toBe(1);
    });

    it("counts no failure when the page was not scanned for a reason that is not its own, however often, and carries its finding", async () => {
        const { siteId, t } = await siteOn("pro", small);

        world.violations = [{ anchor: "image-alt", pages: [DEAD] }];
        await check(t, siteId);
        world.challenged = new Set(small);
        world.violations = [];

        for (let round = 0; round < 4; round += 1) {
            // eslint-disable-next-line no-await-in-loop -- one check after the other
            await check(t, siteId);
        }

        expect((await recordOf(t)).filter((row) => !row.isSample).map((row) => row.failures ?? 0)).toStrictEqual([0, 0, 0, 0, 0, 0]);
        expect((await t.query(sites.get, { siteId })).a11yCoverage?.unreachable).toBeUndefined();
        expect(world.batches.at(-1)?.pages).toContain(DEAD);
        expect((await latest(t, siteId)).findings.map((finding) => finding.key)).toStrictEqual(["image-alt"]);
    });

    /** The clock of the test database is its scheduler's, not the system's: a rest that is over is made by moving the page's last attempt back. */
    const age = async (t: Harness, address: string, ms: number): Promise<void> => {
        await t.run(async (ctx) => {
            const row = (await ctx.db.query("site_a11y_pages").collect()).find((entry) => entry.url === address)!;

            await ctx.db.patch("site_a11y_pages", row._id, { lastAttemptedAt: row.lastAttemptedAt - ms });
        });
    };

    it("is read again after a while, rests again at once when it still fails, and is back in the rotation once it scans", async () => {
        const { siteId, t } = await siteOn("pro", small);

        await check(t, siteId);
        world.lost = new Set([DEAD]);
        await check(t, siteId);
        await check(t, siteId);
        await check(t, siteId);
        await check(t, siteId);
        expect(world.batches.at(-1)?.pages).not.toContain(DEAD);

        await age(t, DEAD, 31 * DAY_MS);
        await check(t, siteId);
        expect(world.batches.at(-1)?.pages).toContain(DEAD);
        // Still dead: one failed attempt puts it to rest again.
        await check(t, siteId);
        expect(world.batches.at(-1)?.pages).not.toContain(DEAD);
        expect((await entry(t, DEAD))?.failures).toBe(3);

        await age(t, DEAD, 31 * DAY_MS);
        world.lost = new Set();
        await check(t, siteId);
        expect((await entry(t, DEAD))?.failures).toBe(0);
        expect((await t.query(sites.get, { siteId })).a11yCoverage?.unreachable).toBeUndefined();
    });

    it("holds no slot of the rotation while it rests, so a page the record has no row for is admitted although the record looks full", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 100)]);

        await check(t, siteId);
        // Ninety pages in the record, thirty of them at rest: the room is thirty pages, not none.
        await t.run(async (ctx) => {
            const site = (await ctx.db.query("sites").collect())[0]!;
            const now = (await ctx.db.query("site_a11y_pages").collect())[0]!.lastAttemptedAt;

            for (const address of pages(30, 90)) {
                await ctx.db.insert("site_a11y_pages", { failures: 0, isSample: false, key: address.replace("https://", ""), lastAttemptedAt: now - 10, lastScannedAt: now - 10, organizationId: ORG, siteId: site._id, url: address });
            }

            for (const row of (await ctx.db.query("site_a11y_pages").collect()).filter((entry) => pages(0, 30).includes(entry.url))) {
                await ctx.db.patch("site_a11y_pages", row._id, { failures: 3 });
            }
        });
        await check(t, siteId);

        const batch = world.batches.at(-1)!.pages;

        expect(batch).toStrictEqual(expect.arrayContaining(pages(90, 100)));
        expect(batch.some((address) => pages(0, 30).includes(address))).toBe(false);
    });

    it("keeps the row of a page that rests when the plan shrinks, so it does not come back as a new page with no failures", async () => {
        const { siteId, t } = await siteOn("pro", small);

        await check(t, siteId);
        await t.run(async (ctx) => {
            const row = (await ctx.db.query("site_a11y_pages").collect()).find((entry) => entry.url === DEAD)!;

            await ctx.db.patch("site_a11y_pages", row._id, { failures: 3 });
        });
        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 2, organizationId: ORG, plan: "free" }));
        await check(t, siteId);

        expect((await entry(t, DEAD))?.failures).toBe(3);
    });

    it("keeps a finding open while its only place rests: a page that does not answer cannot show the finding is gone", async () => {
        const { siteId, t } = await siteOn("pro", small);

        world.violations = [{ anchor: "image-alt", pages: [DEAD] }];
        await check(t, siteId);
        expect((await latest(t, siteId)).findings.map((finding) => finding.key)).toStrictEqual(["image-alt"]);

        world.lost = new Set([DEAD]);
        world.violations = [];
        await check(t, siteId);
        await check(t, siteId);
        await check(t, siteId);
        // The page rests from now on. It failed three times, whatever the reason (a timeout and a block count as well as a 404): nothing
        // proved the finding gone, so it is neither fixed nor dropped.
        await check(t, siteId);

        expect((await latest(t, siteId)).findings.map((finding) => finding.key)).toStrictEqual(["image-alt"]);
        expect((await latest(t, siteId)).diff?.fixed ?? []).toStrictEqual([]);
    });
});

describe("what the check does with a finding that is on pages only some checks scan", () => {
    const FINDING = "image-alt";
    const RULE = "a11y-violation|image-alt";

    it("carries a finding on an unscanned page, not fixed and not new again, until a check scans one of its pages and it is gone", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 40)]);

        world.violations = [{ anchor: FINDING, pages: [page(25)] }];
        await check(t, siteId);

        const found = await latest(t, siteId);

        expect(found.diff?.new).toStrictEqual([FINDING]);
        expect(found.findings.find((finding) => finding.key === FINDING)?.places).toStrictEqual([page(25)]);

        // Page 25 is not among the pages the third check reads: the finding is gone from the report, but nothing was proven about it.
        await check(t, siteId);

        const carried = await latest(t, siteId);

        expect(world.batches[1]?.pages).not.toContain(page(25));
        expect(carried.diff).toMatchObject({ carried: 1, fixed: [], new: [], unchanged: 1 });
        expect(carried.findings.find((finding) => finding.key === FINDING)).toMatchObject({ lastSeenRunId: found._id, places: [page(25)] });

        // The fourth reads page 25 again and the finding is fixed: only now is it called fixed.
        world.violations = [];
        await check(t, siteId);
        expect(world.batches[2]?.pages).toContain(page(25));
        expect((await latest(t, siteId)).diff).toMatchObject({ fixed: [FINDING], new: [] });
        expect((await latest(t, siteId)).findings).toStrictEqual([]);
    });

    it("is one finding over checks that scan other pages: the pages found earlier stay beside the new ones, and a page that passes is dropped", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 40)]);

        // The first check reads pages 0 to 29, the second 30 to 39 and 0 to 19, the third 20 to 29 and 0 to 19 again.
        world.violations = [{ anchor: RULE, pages: [page(22), page(27), page(35)] }];
        await check(t, siteId);
        expect((await latest(t, siteId)).findings.find((finding) => finding.key === RULE)?.places).toStrictEqual([page(22), page(27)]);

        await check(t, siteId);

        const second = await latest(t, siteId);

        expect(world.batches[1]?.pages).toContain(page(35));
        expect(second.diff).toMatchObject({ fixed: [], new: [], unchanged: 1 });
        expect(second.findings.filter((finding) => finding.ruleId === "a11y-violation").map((finding) => [finding.key, finding.places])).toStrictEqual([[RULE, [page(35), page(22), page(27)]]]);
        expect(second.counts.medium).toBe(1);

        // Page 22 is fixed. The third check reads 22 and 27: only 27 still fails, and 35 was not read.
        world.violations = [{ anchor: RULE, pages: [page(27), page(35)] }];
        await check(t, siteId);

        const third = await latest(t, siteId);

        expect(world.batches[2]?.pages).toContain(page(22));
        expect(third.diff).toMatchObject({ fixed: [], new: [], unchanged: 1 });
        expect(third.findings.find((finding) => finding.key === RULE)?.places).toStrictEqual([page(27), page(35)]);
    });

    it("keeps a finding open when one of its pages is fixed and another that still fails was not read, and does not raise it as new when that one is read again", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 40)]);

        world.violations = [{ anchor: RULE, pages: [START, page(25)] }];
        await check(t, siteId);
        expect((await latest(t, siteId)).findings.find((finding) => finding.key === RULE)?.places).toStrictEqual([START, page(25)]);

        // The start page is fixed. The second check reads it and not page 25, which still fails.
        world.violations = [{ anchor: RULE, pages: [page(25)] }];
        await check(t, siteId);

        const second = await latest(t, siteId);

        expect(world.batches[1]?.pages).not.toContain(page(25));
        expect(second.diff).toMatchObject({ carried: 1, fixed: [], new: [] });
        expect(second.findings.find((finding) => finding.key === RULE)).toMatchObject({ lastSeenRunId: (await t.query(runs.list, { siteId }))[1]!._id, places: [page(25)] });

        // Page 25 is read again and fails: the finding is as it was, not new.
        await check(t, siteId);
        expect(world.batches[2]?.pages).toContain(page(25));
        expect((await latest(t, siteId)).diff).toMatchObject({ fixed: [], new: [], unchanged: 1 });
        expect((await latest(t, siteId)).findings.find((finding) => finding.key === RULE)?.places).toStrictEqual([page(25)]);
    });

    it("keeps a finding that is still there on a page read again as it was, unchanged", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 40)]);

        world.violations = [{ anchor: FINDING, pages: [page(5)] }];
        await check(t, siteId);
        await check(t, siteId);

        expect((await latest(t, siteId)).diff).toMatchObject({ fixed: [], new: [], unchanged: 1 });
    });

    it("settles a finding about the site as a whole as before, whatever pages the check scanned", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 40)]);

        world.violations = [{ anchor: "a11y-info-page-missing", pages: [] }];
        await check(t, siteId);
        world.violations = [];
        await check(t, siteId);

        expect((await latest(t, siteId)).diff).toMatchObject({ fixed: ["a11y-info-page-missing"] });
    });

    it("keeps a finding that forgot some of its places open with the pages the rotation did not scan since, and fixes it once they are", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 40)]);

        world.violations = [{ anchor: FINDING, pages: [page(25)] }];
        await check(t, siteId);

        const forgot = async (patch: Record<string, unknown>, address: string): Promise<void> =>
            t.run(async (ctx) => {
                const row = (await ctx.db.query("site_a11y_pages").collect()).find((entry) => entry.url === address)!;

                await ctx.db.patch("site_a11y_pages", row._id, patch);
            });

        // The finding once held more pages than it keeps; page 35, which nothing scanned since, may be one of the forgotten.
        await t.run(async (ctx) => {
            const run = (await ctx.db.query("runs").collect()).at(-1)!;

            await ctx.db.patch("runs", run._id, { findings: run.findings.map((finding) => ({ ...finding, placesForgotten: true })) });
        });
        await check(t, siteId);
        await forgot({ lastScannedAt: 1 }, page(35));
        // The third check scans page 25 clean and does not list the finding.
        world.violations = [];
        await check(t, siteId);

        const open = await latest(t, siteId);

        expect(open.diff).toMatchObject({ carried: 1, fixed: [], new: [] });
        expect(open.findings.find((finding) => finding.key === FINDING)).toMatchObject({ placesForgotten: true, places: [page(35)] });

        // The fourth scans it as well: nothing is left to prove.
        await check(t, siteId);
        expect(world.batches.at(-1)?.pages).toContain(page(35));
        expect((await latest(t, siteId)).diff).toMatchObject({ fixed: [FINDING] });
    });

    it("closes a finding none of whose pages is scanned or still in the rotation, instead of carrying it for ever", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 40)]);

        world.violations = [{ anchor: FINDING, pages: [page(25)] }];
        await check(t, siteId);
        // The page left the page list and the record, as a page the sitemap no longer lists does.
        await t.run(async (ctx) => {
            const record = (await ctx.db.query("site_a11y_pages").collect()).find((row) => row.url === page(25))!;
            const row = (await ctx.db.query("site_inventory").collect()).find((entry) => entry.url === page(25))!;

            await ctx.db.delete("site_a11y_pages", record._id);
            await ctx.db.patch("site_inventory", row._id, { missedAt: 1 });
        });
        world.violations = [];
        await check(t, siteId);

        expect((await latest(t, siteId)).diff).toMatchObject({ fixed: [FINDING] });
        expect((await latest(t, siteId)).findings).toStrictEqual([]);
    });

    it.each(["free", "pro"] as const)("on %s: carries a finding whose only place is a page of the check's own sample while a check does not scan it, and fixes it only once one does and it passes", async (plan) => {
        const { siteId, t } = await siteOn(plan, [START, ...pages(0, 40)]);
        const SAMPLE_PAGE = page(35);

        world.sample = [SAMPLE_PAGE];
        world.violations = [{ anchor: FINDING, pages: [SAMPLE_PAGE] }];
        await check(t, siteId);
        expect((await latest(t, siteId)).findings.find((finding) => finding.key === FINDING)?.places).toStrictEqual([SAMPLE_PAGE]);

        // The next two checks do not scan the page (the engine picked other pages, or the page timed out); nothing re-scanned it.
        world.sample = [];
        world.lost = new Set([SAMPLE_PAGE]);

        for (const round of [1, 2]) {
            await check(t, siteId);

            expect((await latest(t, siteId)).diff, `check ${String(round)} after the page was last scanned`).toMatchObject({ fixed: [], new: [] });
            expect((await latest(t, siteId)).findings.map((finding) => finding.key)).toStrictEqual([FINDING]);
        }

        // A check that scans the page and finds it clean is what closes the finding (a month later: Free allows three checks on request a month).
        // Only the faked `Date` moves, which is what the monthly allowance reads: a scheduler that moved a month would also run the site's due checks by itself, before this one.
        vi.setSystemTime(Date.now() + 31 * 24 * 3_600_000);
        world.lost = new Set();
        world.sample = [SAMPLE_PAGE];
        world.violations = [];
        await check(t, siteId);
        expect((await latest(t, siteId)).diff).toMatchObject({ fixed: [FINDING] });
    });

    it("carries the finding when the check's browser scan did not run: no place was scanned", async () => {
        const { siteId, t } = await siteOn("pro", [START, ...pages(0, 40)]);

        world.violations = [{ anchor: FINDING, pages: [page(5)] }];
        await check(t, siteId);
        world.noScanList = true;
        world.violations = [];
        await check(t, siteId);

        expect((await latest(t, siteId)).diff).toMatchObject({ carried: 1, fixed: [], new: [] });
        expect((await latest(t, siteId)).findings.map((finding) => finding.key)).toStrictEqual([FINDING]);
    });
});
