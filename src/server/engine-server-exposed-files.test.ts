import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Resolver, Transport, TransportRequest, TransportResponse } from "@/lib/site-check/fetch.server";
import { withHostLedger } from "@/lib/site-check/host-ledger";
import { createTimeline, withTimeline } from "@/lib/site-check/timeline";
import type { CheckInput } from "@/server/engine-server";
import { PROBES_BUDGET_MS } from "@/lib/site-check/probe/ai-files.server";
import { afterBrowserSteps, AFTER_BROWSER_RESERVE_MS, budgetsAfterBrowser, CHECK_LIMIT_MS, parseInput, REPORT_RESERVE_MS } from "@/server/engine-server";

/**
 * The probe of fixed paths in a whole check, over a fake transport (no request leaves the process, no real site is asked): who may ask for it, when it runs, what it
 * reads, and that no byte of what it read is anywhere in what the check returns, writes into its timeline or logs.
 */

const ORIGIN = "https://example.test";
const SECRET = "FAKE-SECRET-4f2a9c1e-do-not-leak";
const resolve: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];
const START = `<!doctype html><html lang="de"><head><title>Muster</title></head><body><h1>Start</h1><a href="/impressum">Impressum</a></body></html>`;
const PROBE_PATHS = new Set([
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

interface Reply {
    body?: string;
    headers?: Record<string, string>;
    status?: number;
}

const serve = (answers: Record<string, Reply>): { requests: TransportRequest[]; transport: Transport } => {
    const requests: TransportRequest[] = [];
    const transport: Transport = async (request) => {
        requests.push(request);

        const { pathname } = request.url;
        const reply: Reply =
            pathname === "/" ? { body: START, headers: { "content-type": "text/html; charset=utf-8" } } : (answers[pathname] ?? { status: 404 });
        const response: TransportResponse = {
            body: (async function* body() {
                yield Buffer.from(reply.body ?? "");
            })(),
            headers: { "content-type": "text/plain", ...reply.headers },
            status: reply.status ?? 200,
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

const check = async (body: Record<string, unknown>, answers: Record<string, Reply>, startedAt = Date.now()) => {
    const server = serve(answers);
    const timeline = createTimeline();
    const result = await withHostLedger(async () =>
        withTimeline(timeline, async () =>
            afterBrowserSteps(ORIGIN, inputOf(body), startedAt, { skipped: {}, tickets: {} }, { resolve, transport: server.transport }),
        ),
    );
    const report = result.report as { findings: { ruleId: string; severity: string }[]; notTested: { reasonCode?: string; ruleId: string; state?: string }[] };

    return { report, requests: server.requests, result, timeline };
};

const probeRequests = (requests: TransportRequest[]): TransportRequest[] => requests.filter((request) => PROBE_PATHS.has(request.url.pathname));
const exposedRows = (report: Awaited<ReturnType<typeof check>>["report"]) =>
    report.notTested.filter((row) => row.ruleId.startsWith("technical-exposed-") || row.ruleId.startsWith("technical-security-txt-"));

const EXPOSED: Record<string, Reply> = {
    "/.env": { body: `APP_ENV=production\nAPI_KEY=${SECRET}\n` },
    "/.git/HEAD": { body: "ref: refs/heads/main\n" },
    "/uploads/": { body: "<html><head><title>Index of /uploads</title></head><body><h1>Index of /uploads</h1>", headers: { "content-type": "text/html" } },
};

describe("the exposed-files flag of a check request", () => {
    it("is read only as true: any other value is refused, false is no request", () => {
        expect(parseInput({ exposedFiles: true, locale: "de", url: ORIGIN })).toMatchObject({ exposedFiles: true });
        expect(parseInput({ exposedFiles: false, locale: "de", url: ORIGIN })).not.toHaveProperty("exposedFiles");
        expect(parseInput({ locale: "de", url: ORIGIN })).not.toHaveProperty("exposedFiles");

        for (const value of ["true", 1, "yes", null, {}, []]) {
            expect(parseInput({ exposedFiles: value, locale: "de", url: ORIGIN }), String(value)).toBeUndefined();
        }
    });
});

describe("the time of the probe", () => {
    it("is kept back from the end of the check first, so the shop pages end before it starts and the report still has its reserve", () => {
        for (const elapsed of [0, 30_000, CHECK_LIMIT_MS - AFTER_BROWSER_RESERVE_MS, CHECK_LIMIT_MS - AFTER_BROWSER_RESERVE_MS + 10_000]) {
            const budgets = budgetsAfterBrowser(0, elapsed, PROBES_BUDGET_MS);

            expect(budgets.linkUntil + budgets.shopMs + PROBES_BUDGET_MS + REPORT_RESERVE_MS, `after ${String(elapsed)} ms`).toBe(CHECK_LIMIT_MS);
        }
    });

    it("is not kept back for a check that does not probe: the budgets are what they were", () => {
        expect(budgetsAfterBrowser(0, 0).linkUntil).toBe(CHECK_LIMIT_MS - REPORT_RESERVE_MS - 15_000);
        expect(budgetsAfterBrowser(0, 0, 0)).toStrictEqual(budgetsAfterBrowser(0, 0));
    });

    it("is there when the browser steps used all the time they may: the probe runs and is not cut off for the time", async () => {
        const { report } = await check({ exposedFiles: true }, EXPOSED, Date.now() - (CHECK_LIMIT_MS - AFTER_BROWSER_RESERVE_MS));

        expect(report.findings.some((finding) => finding.ruleId === "technical-exposed-config-file")).toBe(true);
        expect(exposedRows(report)).toStrictEqual([]);
    });
});

describe("a check of a verified domain", () => {
    beforeEach(() => {
        vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("probes the fixed paths after every other request of the check, and reports what is exposed by its address", async () => {
        const { report, requests } = await check({ exposedFiles: true }, EXPOSED);
        const probed = probeRequests(requests);
        // The requests for the files for AI assistants and agents come after the exposed files, in the same window (`engine-server-ai-files.test.ts`).
        const isAiRequest = (request: TransportRequest): boolean =>
            request.url.pathname === "/llms.txt" ||
            (request.url.pathname.startsWith("/.well-known/") && !PROBE_PATHS.has(request.url.pathname)) ||
            request.headers["accept"] === "text/markdown";
        const lastOther = Math.max(...requests.map((request, index) => (PROBE_PATHS.has(request.url.pathname) || isAiRequest(request) ? -1 : index)));

        expect(probed.length).toBeGreaterThan(0);
        expect(probed.length).toBeLessThanOrEqual(12);
        expect(requests.indexOf(probed[0] as TransportRequest)).toBeGreaterThan(lastOther);
        expect(
            report.findings
                .filter((finding) => finding.ruleId.startsWith("technical-exposed-"))
                .map((finding) => `${finding.ruleId} ${finding.severity}`)
                .sort(),
        ).toStrictEqual(["technical-exposed-config-file high", "technical-exposed-directory-listing medium", "technical-exposed-repository high"]);
        expect(report.findings.some((finding) => finding.ruleId === "technical-security-txt-missing")).toBe(true);
        expect(exposedRows(report)).toStrictEqual([]);
    });

    it("never probes together with respectRobots (the free check), and says the rules were not tested for want of a verified domain", async () => {
        const { report, requests } = await check({ exposedFiles: true, respectRobots: true }, EXPOSED);

        expect(probeRequests(requests)).toStrictEqual([]);
        expect(
            report.findings.filter((finding) => finding.ruleId.startsWith("technical-exposed-") || finding.ruleId.startsWith("technical-security-txt-")),
        ).toStrictEqual([]);
        expect(exposedRows(report).map((row) => [row.ruleId, row.reasonCode])).toStrictEqual([
            ["technical-exposed-repository", "not-verified"],
            ["technical-security-txt-missing", "not-verified"],
        ]);
    });

    it("does not probe a request without the flag, and says the same", async () => {
        const { report, requests } = await check({}, EXPOSED);

        expect(probeRequests(requests)).toStrictEqual([]);
        expect(exposedRows(report).map((row) => row.reasonCode)).toStrictEqual(["not-verified", "not-verified"]);
    });

    it("counts a 403 for the files that must not be reachable as not reachable and does not test the security.txt, and does not let it spoil another rule", async () => {
        const forbidden = Object.fromEntries([...PROBE_PATHS].map((path) => [path, { body: "Forbidden", status: 403 }]));
        const { report } = await check({ exposedFiles: true }, forbidden);
        const clean = await check({ exposedFiles: true }, {});

        expect(
            report.findings.filter((finding) => finding.ruleId.startsWith("technical-exposed-") || finding.ruleId.startsWith("technical-security-txt-")),
        ).toStrictEqual([]);
        expect(exposedRows(report).map((row) => [row.ruleId, row.reasonCode])).toStrictEqual([["technical-security-txt-missing", "access-refused"]]);
        // Every other rule says what it says of a site that answers 404 for these paths: the probe came last and changed nothing for them.
        const others = (value: typeof report) =>
            value.findings
                .filter((finding) => !finding.ruleId.startsWith("technical-exposed-") && !finding.ruleId.startsWith("technical-security-txt-"))
                .map((finding) => finding.ruleId);

        expect(others(report)).toStrictEqual(others(clean.report));
    });

    it("does not call a firewall's challenge page clean: every path it answers with one is not tested, with its addresses named", async () => {
        const blocked = Object.fromEntries(
            [...PROBE_PATHS].map((path) => [
                path,
                {
                    body: "<html><head><title>Just a moment...</title></head><body>Checking your browser</body></html>",
                    headers: { "cf-mitigated": "challenge", "content-type": "text/html" },
                    status: 403,
                },
            ]),
        );
        const { report, result } = await check({ exposedFiles: true }, blocked);
        const json = JSON.stringify(result.report);

        expect(exposedRows(report).map((row) => [row.ruleId, row.reasonCode])).toStrictEqual([
            ["technical-exposed-repository", "challenge-page"],
            ["technical-security-txt-missing", "challenge-page"],
        ]);
        expect(json).toContain(`"addresses":["${ORIGIN}/.git/HEAD"`);
    });

    it("sends no request to the host a start page led to when that is not the verified host, and says so", async () => {
        const server = serve({ "/.env": { body: `API_KEY=${SECRET}\n` } });
        const transport: Transport = async (request) => {
            if (request.url.host === "example.test" && request.url.pathname === "/") {
                server.requests.push(request);

                return {
                    body: (async function* body() {
                        yield Buffer.alloc(0);
                    })(),
                    headers: { location: "https://bob.example.test/" },
                    status: 301,
                };
            }

            return server.transport(request);
        };
        const result = await withHostLedger(async () =>
            withTimeline(createTimeline(), async () =>
                afterBrowserSteps(ORIGIN, inputOf({ exposedFiles: true }), Date.now(), { skipped: {}, tickets: {} }, { resolve, transport }),
            ),
        );
        const report = result.report as { findings: { ruleId: string }[]; notTested: { reasonCode?: string; ruleId: string }[] };

        expect(probeRequests(server.requests)).toStrictEqual([]);
        expect(report.findings.some((finding) => finding.ruleId.startsWith("technical-exposed-"))).toBe(false);
        expect(report.notTested.filter((row) => row.ruleId === "technical-exposed-repository").map((row) => row.reasonCode)).toStrictEqual(["other-host"]);
        expect(JSON.stringify(result)).not.toContain(SECRET);
    });

    it("does not follow a redirect, and an HTML error page that answers 200 is no exposed file", async () => {
        const soft: Record<string, Reply> = Object.fromEntries(
            [...PROBE_PATHS].map((path) => [path, { body: "<html><body>Nicht gefunden</body></html>", headers: { "content-type": "text/html" } }]),
        );
        const { report, requests } = await check(
            { exposedFiles: true },
            {
                ...soft,
                "/.env": { headers: { location: "/login" }, status: 302 },
                "/backup.zip": { headers: { location: "https://other.test/backup.zip" }, status: 301 },
            },
        );

        expect(requests.some((request) => request.url.host === "other.test")).toBe(false);
        expect(requests.map((request) => request.url.pathname)).not.toContain("/login");
        expect(report.findings.filter((finding) => finding.ruleId.startsWith("technical-exposed-"))).toStrictEqual([]);
    });

    it("puts no byte of a probed file into the report, the answer, the timeline, the logs or an error message", async () => {
        const logged: string[] = [];

        for (const method of ["log", "info", "warn", "error", "debug"] as const) {
            vi.spyOn(console, method).mockImplementation((...parts: unknown[]) => {
                logged.push(parts.map(String).join(" "));
            });
        }

        const stdout = vi.spyOn(process.stdout, "write").mockImplementation((chunk: string | Uint8Array) => {
            logged.push(String(chunk));

            return true;
        });
        const stderr = vi.spyOn(process.stderr, "write").mockImplementation((chunk: string | Uint8Array) => {
            logged.push(String(chunk));

            return true;
        });

        // The secret is inside the first 200 bytes of every kind of file the probe reads, so the test would fail if any path let it through.
        const secret = {
            "/.env": { body: `API_KEY=${SECRET}\n` },
            "/.git/HEAD": { body: `ref: refs/heads/${SECRET}\n` },
            "/.svn/entries": { body: `12\n\ndir\n${SECRET}\n` },
            "/wp-config.php.bak": { body: `<?php\n// WordPress ${SECRET}\n` },
            "/dump.sql": { body: `-- MySQL dump 10.13\n-- ${SECRET}\n` },
            "/backup.zip": { body: `PK\u0003\u0004${SECRET}` },
            "/uploads/": { body: `<html><head><title>Index of /uploads</title></head><body>${SECRET}</body></html>`, headers: { "content-type": "text/html" } },
            "/backup/": { body: `<html><head><title>Index of /backup</title></head><body>${SECRET}</body></html>`, headers: { "content-type": "text/html" } },
            "/backups/": { body: `<html><head><title>Index of /backups</title></head><body>${SECRET}</body></html>`, headers: { "content-type": "text/html" } },
            "/.DS_Store": { body: `\u0000\u0000\u0000\u0001Bud1${SECRET}` },
            "/security.txt": { body: `Contact: mailto:${SECRET}@example.test\nExpires: 2999-01-01T00:00:00Z\n` },
        } satisfies Record<string, Reply>;
        const { report, result, timeline } = await check({ exposedFiles: true }, secret);

        stdout.mockRestore();
        stderr.mockRestore();

        // Every file of the list is there, and the legacy security.txt is read because the well-known one is not: each one is judged, none is kept.
        expect(report.findings.filter((finding) => finding.ruleId.startsWith("technical-exposed-")).length).toBe(10);
        expect(report.findings.some((finding) => finding.ruleId === "technical-security-txt-missing")).toBe(false);

        const everything = JSON.stringify({ report: result.report, rest: { ...result, report: undefined }, timeline: timeline.read() });

        expect(everything).not.toContain(SECRET);
        expect(everything).not.toContain("API_KEY");
        expect(logged.join("\n")).not.toContain(SECRET);
    });

    it("keeps the secret out of an error: a transport that fails with the text of what it read", async () => {
        const failing: Transport = async (request) => {
            if (PROBE_PATHS.has(request.url.pathname)) {
                throw new Error(`socket closed after ${SECRET}`);
            }

            return {
                body: (async function* body() {
                    yield Buffer.from(START);
                })(),
                headers: { "content-type": "text/html" },
                status: 200,
            };
        };
        const timeline = createTimeline();
        const result = await withHostLedger(async () =>
            withTimeline(timeline, async () =>
                afterBrowserSteps(ORIGIN, inputOf({ exposedFiles: true }), Date.now(), { skipped: {}, tickets: {} }, { resolve, transport: failing }),
            ),
        );
        const report = result.report as { notTested: { reasonCode?: string; ruleId: string }[] };

        expect(JSON.stringify({ result, timeline: timeline.read() })).not.toContain(SECRET);
        expect(report.notTested.filter((row) => row.ruleId === "technical-exposed-repository").map((row) => row.reasonCode)).toStrictEqual(["error"]);
    });
});
