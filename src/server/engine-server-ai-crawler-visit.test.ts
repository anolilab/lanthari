import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VISITED_CRAWLERS } from "@/lib/site-check/data/ai-crawlers";
import type { Resolver, Transport, TransportRequest, TransportResponse } from "@/lib/site-check/fetch.server";
import { withHostLedger } from "@/lib/site-check/host-ledger";
import { createTimeline, withTimeline } from "@/lib/site-check/timeline";
import type { CheckInput } from "@/server/engine-server";
import { afterBrowserSteps, CHECK_LIMIT_MS, parseInput } from "@/server/engine-server";

/**
 * The visit under the names of AI crawlers in a whole check, over a fake transport (no request leaves the process, no real site is asked): a check of a verified domain makes it as its last step when
 * the service says it is due; the free check, a request without the flag and an engine that is not told make none. A request of the visit never carries the check's name.
 */

const ORIGIN = "https://example.test";
const resolve: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];
const START = `<!doctype html><html lang="de"><head><title>Muster</title></head><body><h1>Start</h1><a href="/impressum">Impressum</a></body></html>`;
const AGENTS = new Set(VISITED_CRAWLERS.map((crawler) => crawler.visit.userAgent));
const AT = Date.UTC(2026, 11, 23, 10);
const OUTCOMES = [
    { crawler: "OAI-SearchBot", outcome: "turned-away" },
    { crawler: "PerplexityBot", outcome: "let-in" },
];

const serve = (refuse?: (request: TransportRequest) => boolean): { requests: TransportRequest[]; transport: Transport } => {
    const requests: TransportRequest[] = [];
    const transport: Transport = async (request) => {
        requests.push(request);

        const isStart = request.url.pathname === "/";
        const isRefused = refuse?.(request) === true;
        const response: TransportResponse = {
            body: (async function* body() {
                yield Buffer.from(isStart && !isRefused ? START : "");
            })(),
            headers: { "content-type": "text/html; charset=utf-8" },
            status: isRefused ? 403 : isStart ? 200 : 404,
        };

        return response;
    };

    return { requests, transport };
};

const inputOf = (body: Record<string, unknown>): CheckInput => {
    const input = parseInput({ locale: "de", url: ORIGIN, ...body });

    if (input === undefined) {
        throw new Error("the test body is not an input");
    }

    return input;
};

type Row = { group?: string; observation?: string; ruleId: string; severity?: string; state?: string; values?: Record<string, unknown> };

const check = async (
    body: Record<string, unknown>,
    { refuse, startedAt = Date.now() }: { refuse?: (request: TransportRequest) => boolean; startedAt?: number } = {},
) => {
    const server = serve(refuse);
    const result = await withHostLedger(async () =>
        withTimeline(createTimeline(), async () =>
            afterBrowserSteps(ORIGIN, inputOf(body), startedAt, { skipped: {}, tickets: {} }, { resolve, transport: server.transport }),
        ),
    );
    const report = result.report as { fine: Row[]; findings: Row[]; notTested: Row[] };
    const visitRows = [...report.findings, ...report.fine, ...report.notTested].filter((row) => row.ruleId === "ai-crawler-visit");

    return { report, requests: server.requests, result, visitRows };
};

const named = (requests: TransportRequest[]): TransportRequest[] => requests.filter((request) => AGENTS.has(request.headers["user-agent"] ?? ""));

beforeEach(() => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("the input of the visit", () => {
    it("is kept for a check of a verified domain and read defensively: a time and the known outcomes, nothing else", () => {
        expect(inputOf({ crawlerVisit: { due: { at: AT }, last: { at: AT - 1000, outcomes: OUTCOMES } }, exposedFiles: true }).crawlerVisit).toEqual({
            due: { at: AT },
            last: { at: AT - 1000, outcomes: OUTCOMES },
        });
        expect(
            inputOf({
                crawlerVisit: {
                    last: { at: AT, outcomes: [...OUTCOMES, { crawler: "GPTBot", outcome: "let-in" }, { crawler: "OAI-SearchBot", outcome: "<b>" }] },
                },
                exposedFiles: true,
            }).crawlerVisit,
        ).toEqual({ last: { at: AT, outcomes: OUTCOMES } });
    });

    it("is dropped for a free check, for a request without the flag and for rubbish, which makes no visit and fails nothing", () => {
        const due = { due: { at: AT } };

        expect(inputOf({ crawlerVisit: due, exposedFiles: true, respectRobots: true })).not.toHaveProperty("crawlerVisit");
        expect(inputOf({ crawlerVisit: due })).not.toHaveProperty("crawlerVisit");
        expect(inputOf({ crawlerVisit: due, exposedFiles: false })).not.toHaveProperty("crawlerVisit");

        for (const rubbish of [
            "yes",
            5,
            true,
            [],
            {},
            { due: "now" },
            { due: { at: "now" } },
            { due: { at: -1 } },
            { due: { at: 1.5 } },
            { due: { at: 1e300 } },
            { last: { at: AT, outcomes: "x" } },
            { last: { at: AT, outcomes: [] } },
            { last: { outcomes: OUTCOMES } },
        ]) {
            expect(inputOf({ crawlerVisit: rubbish, exposedFiles: true }), JSON.stringify(rubbish)).not.toHaveProperty("crawlerVisit");
        }
    });
});

describe("a check that is not of a verified domain", () => {
    it.each(["de", "at", "ch"])("sends no request under a crawler's name and shows no row of the visit, for a free check of a %s site", async (area) => {
        const { requests, result, visitRows } = await check({
            area,
            areaRules: area === "de" ? undefined : [area],
            crawlerVisit: { due: { at: AT }, last: { at: AT, outcomes: OUTCOMES } },
            exposedFiles: true,
            respectRobots: true,
        });

        expect(named(requests)).toStrictEqual([]);
        expect(visitRows).toStrictEqual([]);
        expect(result.crawlerVisit).toBeUndefined();
    });

    it("sends none for a request without the flag", async () => {
        const { requests, result, visitRows } = await check({ crawlerVisit: { due: { at: AT } } });

        expect(named(requests)).toStrictEqual([]);
        expect(visitRows).toStrictEqual([]);
        expect(result.crawlerVisit).toBeUndefined();
    });
});

describe("a check of a verified domain", () => {
    it("makes no visit and shows no row when it is not told, which is an engine of today with a service of before", async () => {
        const { requests, result, visitRows } = await check({ exposedFiles: true });

        expect(named(requests)).toStrictEqual([]);
        expect(visitRows).toStrictEqual([]);
        expect(result.crawlerVisit).toBeUndefined();
    });

    it("shows the last result with its date and sends no request under a crawler's name when no visit is due", async () => {
        const { requests, result, visitRows } = await check({ crawlerVisit: { last: { at: AT, outcomes: OUTCOMES } }, exposedFiles: true });

        expect(named(requests)).toStrictEqual([]);
        expect(result.crawlerVisit).toBeUndefined();
        expect(visitRows).toMatchObject([{ severity: "ok", state: "ok", observation: expect.stringContaining("Am 23.12.2026") }]);
        expect(visitRows[0]?.observation).toContain("Abgewiesen: OAI-SearchBot.");
        expect(visitRows[0]?.observation).toContain("Eingelassen: PerplexityBot.");
    });

    it("makes the visit when it is due, after every other request of the check, and returns its outcomes for the service to keep, with one row and no gap", async () => {
        const { report, requests, result, visitRows } = await check({ crawlerVisit: { due: { at: AT } }, exposedFiles: true });
        const firstVisit = requests.indexOf(named(requests)[0] as TransportRequest);

        expect(named(requests)).toHaveLength(2);
        // Everything but the control and the crawlers' requests comes before the first of them, and the control is just before it.
        expect(requests.slice(firstVisit + 2).every((request) => AGENTS.has(request.headers["user-agent"] ?? ""))).toBe(true);
        expect(requests.length - firstVisit).toBeLessThanOrEqual(3);
        expect(result.crawlerVisit?.outcomes).toStrictEqual([
            { crawler: "OAI-SearchBot", outcome: "let-in" },
            { crawler: "PerplexityBot", outcome: "let-in" },
        ]);
        expect(result.crawlerVisit?.at).toBe(AT);
        expect(visitRows).toMatchObject([{ severity: "ok", state: "ok", observation: expect.stringContaining("Alle abgerufenen Namen wurden eingelassen.") }]);
        expect(report.notTested.some((row) => row.ruleId === "ai-crawler-visit")).toBe(false);
        expect(report.findings.some((row) => row.ruleId === "ai-crawler-visit")).toBe(false);
    });

    it("says turned away, as information, when the site answers a crawler's name with 403 and the check's own with 200", async () => {
        const { result, visitRows } = await check(
            { crawlerVisit: { due: { at: AT } }, exposedFiles: true },
            { refuse: (request) => (request.headers["user-agent"] ?? "").includes("OAI-SearchBot") },
        );

        expect(result.crawlerVisit?.outcomes).toStrictEqual([
            { crawler: "OAI-SearchBot", outcome: "turned-away" },
            { crawler: "PerplexityBot", outcome: "let-in" },
        ]);
        expect(visitRows).toMatchObject([{ severity: "ok", state: "ok", observation: expect.stringContaining("Abgewiesen: OAI-SearchBot.") }]);
    });

    it("makes no visit when the check has no time left, and says nothing of one", async () => {
        const { requests, result, visitRows } = await check(
            { crawlerVisit: { due: { at: AT } }, exposedFiles: true },
            { startedAt: Date.now() - CHECK_LIMIT_MS },
        );

        expect(named(requests)).toStrictEqual([]);
        expect(result.crawlerVisit).toBeUndefined();
        expect(visitRows).toStrictEqual([]);
    });
});
