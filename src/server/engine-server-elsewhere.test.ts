import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Resolver, Transport, TransportResponse } from "@/lib/site-check/fetch.server";
import { withHostLedger } from "@/lib/site-check/host-ledger";
import { afterBrowserSteps, parseInput } from "@/server/engine-server";

/**
 * An address that leads to another website (the sign-in page of an access service, a moved domain): the check reads nothing there and judges
 * nothing. The report holds one "not tested" row that names the host, no finding of any group, and the answer says the address leads elsewhere.
 * Every host here is an `example.test` or `other.test` name; no real site, no real account.
 */

const ORIGIN = "https://example.test";
const resolve: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];

const LOGIN = "https://signin.other.test/login?token=SECRET-TOKEN";

const transportTo = (calls: string[], routes: (href: string) => { body?: string; location?: string; status?: number }): Transport => {
    return async (request) => {
        calls.push(request.url.href);

        const route = routes(request.url.href);
        const response: TransportResponse = {
            body: (async function* body() {
                yield Buffer.from(route.body ?? "");
            })(),
            headers: { "content-type": "text/html; charset=utf-8", ...(route.location === undefined ? {} : { location: route.location }) },
            status: route.status ?? 200,
        };

        return response;
    };
};

const run = async (locale: "de" | "en", transport: Transport) => {
    const input = parseInput({ locale, url: ORIGIN });

    if (input === undefined) {
        throw new Error("the test body is not an input");
    }

    return withHostLedger(async () => afterBrowserSteps(ORIGIN, input, Date.now(), { skipped: {}, tickets: {} }, { resolve, transport }));
};

describe("a check of an address that leads to another website", () => {
    // The mail records are asked over HTTPS beside the page loads; no test here reaches the network.
    beforeAll(() => {
        vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    });

    afterAll(() => {
        vi.restoreAllMocks();
    });

    const calls: string[] = [];
    const redirecting = transportTo(calls, () => ({ location: LOGIN, status: 302 }));

    it("ends with one row that names the host, says nothing was judged, and has no finding", async () => {
        const result = await run("de", redirecting);
        const report = result.report as {
            counts: { total: number };
            findings: unknown[];
            notTested: { reason: string; reasonCode: string; ruleId: string; state: string }[];
            site: string;
        };

        expect(result.startLoaded).toBe(false);
        expect(result.elsewhere).toBe("signin.other.test");
        expect(report.findings).toStrictEqual([]);
        expect(report.counts.total).toBe(0);
        expect(report.notTested).toHaveLength(1);
        expect(report.notTested[0]).toMatchObject({ reasonCode: "other-site", ruleId: "technical-site-elsewhere", state: "not-tested" });
        expect(report.notTested[0]?.reason).toContain("signin.other.test");
        expect(report.notTested[0]?.reason).toContain("nichts beurteilt");
        // The report is about the address that was asked for, not the host it led to.
        expect(report.site).toBe("example.test");
    });

    it("says the same in English, and never carries the address of the sign-in page into the report", async () => {
        const result = await run("en", redirecting);
        const report = result.report as { notTested: { reason: string }[] };

        expect(report.notTested[0]?.reason).toContain("another website (signin.other.test)");
        expect(JSON.stringify(result.report)).not.toContain("SECRET-TOKEN");
    });

    it("asks no page of the other website", async () => {
        const seen: string[] = [];

        await run(
            "de",
            transportTo(seen, () => ({ location: LOGIN, status: 302 })),
        );

        expect(seen.length).toBeGreaterThan(0);
        expect(
            seen.every((href) => href.startsWith(`${ORIGIN}/`) || href.startsWith("http://example.test/") || href.startsWith("https://www.example.test/")),
        ).toBe(true);
    });

    it("judges a site that redirects only between its own spellings as it always did", async () => {
        const home = '<!doctype html><html lang="de"><head><title>Muster</title></head><body><h1>Start</h1></body></html>';
        const result = await run(
            "de",
            transportTo([], (href) =>
                href === `${ORIGIN}/`
                    ? { location: "https://www.example.test/", status: 301 }
                    : href === "https://www.example.test/"
                      ? { body: home }
                      : { status: 404 },
            ),
        );

        expect(result.startLoaded).toBe(true);
        expect(result.elsewhere).toBeUndefined();
    });
});
