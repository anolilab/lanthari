import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Resolver, Transport, TransportRequest, TransportResponse } from "@/lib/site-check/fetch.server";
import { withHostLedger } from "@/lib/site-check/host-ledger";
import { createTimeline, withTimeline } from "@/lib/site-check/timeline";
import type { CheckInput } from "@/server/engine-server";
import { afterBrowserSteps, CHECK_LIMIT_MS, parseInput } from "@/server/engine-server";

/**
 * The files for AI assistants in a whole check, over a fake transport (no request leaves the process, no real site is asked): a check of a verified domain asks three more requests after the exposed
 * files and shows the group `ai`; the free check, and a request without the flag, send none of them and show no row of the group, neither a finding nor "not tested", in any legal area.
 */

const ORIGIN = "https://example.test";
const resolve: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];
const START = `<!doctype html><html lang="de"><head><title>Muster</title><meta name="robots" content="noindex"></head><body><h1>Start</h1><a href="/impressum">Impressum</a></body></html>`;
const AGENT_PATHS = [
    "/.well-known/agent-card.json",
    "/.well-known/agent-skills/index.json",
    "/.well-known/ai-catalog.json",
    "/.well-known/api-catalog",
    "/.well-known/oauth-authorization-server",
    "/.well-known/oauth-protected-resource",
];
const AI_PATHS = new Set(["/llms.txt", "/.well-known/tdmrep.json", ...AGENT_PATHS]);
const EXPOSED_PATHS = new Set([
    "/.git/HEAD",
    "/.svn/entries",
    "/.env",
    "/wp-config.php.bak",
    "/backup.zip",
    "/dump.sql",
    "/.DS_Store",
    "/uploads/",
    "/backup/",
    "/backups/",
    "/.well-known/security.txt",
    "/security.txt",
]);

const serve = (): { requests: TransportRequest[]; transport: Transport } => {
    const requests: TransportRequest[] = [];
    const transport: Transport = async (request) => {
        requests.push(request);

        const { pathname } = request.url;
        const isStart = pathname === "/";
        const wantsMarkdown = request.headers["accept"] === "text/markdown";
        const response: TransportResponse = {
            body: (async function* body() {
                yield Buffer.from(isStart && !wantsMarkdown ? START : pathname === "/llms.txt" ? "# Muster\n" : "");
            })(),
            headers: { "content-type": isStart && !wantsMarkdown ? "text/html; charset=utf-8" : "text/plain" },
            status: isStart || pathname === "/llms.txt" ? 200 : 404,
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

type Row = { group?: string; reasonCode?: string; ruleId: string; state?: string };

const check = async (body: Record<string, unknown>, startedAt = Date.now()) => {
    const server = serve();
    const result = await withHostLedger(async () =>
        withTimeline(createTimeline(), async () =>
            afterBrowserSteps(ORIGIN, inputOf(body), startedAt, { skipped: {}, tickets: {} }, { resolve, transport: server.transport }),
        ),
    );
    const report = result.report as { findings: Row[]; fine: Row[]; notTested: Row[] };
    const aiRows = [...report.findings, ...report.fine, ...report.notTested].filter((row) => row.ruleId.startsWith("ai-") || row.group === "ai");

    return { aiRows, report, requests: server.requests };
};

const aiRequests = (requests: TransportRequest[]): TransportRequest[] =>
    requests.filter((request) => AI_PATHS.has(request.url.pathname) || request.headers["accept"] === "text/markdown");

describe("a check that is not of a verified domain", () => {
    beforeEach(() => {
        vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it.each(["de", "at", "ch"])(
        "sends none of the requests and shows no row of the group ai, neither a finding nor not tested, for a free check of a %s site",
        async (area) => {
            const { aiRows, requests } = await check({ area, areaRules: area === "de" ? undefined : [area], exposedFiles: true, respectRobots: true });

            expect(aiRequests(requests)).toStrictEqual([]);
            expect(aiRows).toStrictEqual([]);
        },
    );

    it("sends none of them for a request without the flag either", async () => {
        const { aiRows, requests } = await check({});

        expect(aiRequests(requests)).toStrictEqual([]);
        expect(aiRows).toStrictEqual([]);
    });
});

describe("a check of a verified domain", () => {
    beforeEach(() => {
        vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("asks nine more requests of a site that is no shop after the exposed files, the start page with the Accept header for Markdown among them, and in all at most 21", async () => {
        const { requests } = await check({ exposedFiles: true });
        const ai = aiRequests(requests);
        const exposed = requests.filter((request) => EXPOSED_PATHS.has(request.url.pathname));
        const lastOther = Math.max(
            ...requests.map((request, index) =>
                EXPOSED_PATHS.has(request.url.pathname) || AI_PATHS.has(request.url.pathname) || request.headers["accept"] === "text/markdown" ? -1 : index,
            ),
        );

        expect(ai.map((request) => request.url.pathname).sort()).toStrictEqual(["/", "/.well-known/tdmrep.json", "/llms.txt", ...AGENT_PATHS].sort());
        expect(ai.length + exposed.length).toBeLessThanOrEqual(21);
        expect(requests.indexOf(exposed[0] as TransportRequest)).toBeGreaterThan(lastOther);
        // The files for AI come after the exposed files have all been asked.
        expect(Math.min(...ai.map((request) => requests.indexOf(request)))).toBeGreaterThan(Math.max(...exposed.map((request) => requests.indexOf(request))));
    });

    it("shows the group: a start page that says noindex, the llms.txt as information, and the text of the start page as not tested without a browser", async () => {
        const { aiRows } = await check({ exposedFiles: true });

        expect(aiRows.map((row) => `${row.ruleId} ${row.state ?? "found"}`).sort()).toEqual(
            expect.arrayContaining(["ai-page-not-quotable found", "ai-text-needs-script not-tested"]),
        );
        expect(aiRows.some((row) => row.ruleId === "ai-llms-txt")).toBe(true);
    });

    it("says not tested, once, for a probe that had no time left, and sends no request", async () => {
        const { aiRows, requests } = await check({ exposedFiles: true }, Date.now() - CHECK_LIMIT_MS);

        expect(aiRequests(requests).filter((request) => AI_PATHS.has(request.url.pathname))).toStrictEqual([]);
        expect(aiRows.filter((row) => row.state === "not-tested" && row.reasonCode === "deadline").map((row) => row.ruleId)).toStrictEqual(["ai-llms-txt"]);
    });
});
