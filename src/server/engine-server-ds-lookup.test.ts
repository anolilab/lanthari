import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Resolver, Transport, TransportResponse } from "@/lib/site-check/fetch.server";
import type { CheckInput } from "@/server/engine-server";
import { afterBrowserSteps, parseInput } from "@/server/engine-server";

/**
 * The DS query of the DNSSEC rules goes to a public DNS service over HTTPS. Only the service's runs make it; the one-time free check, which carries no links, makes none and says "not tested".
 * The page loads go through a fake transport, the DoH requests through a replaced `fetch`, the system's DNS through a replaced resolver, so nothing leaves the process.
 */

const ORIGIN = "https://example.com";
const resolve: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];
const START = `<!doctype html><html lang="de"><head><title>Muster</title></head><body><h1>Start</h1></body></html>`;

vi.mock("@/lib/site-check/domain/expiry.server", () => {
    return { lookupDomainExpiry: async (host: string) => ({ domain: host, status: "no-date" as const }) };
});

vi.mock(import("node:dns/promises"), async (importOriginal) => {
    const actual = await importOriginal();
    const nothing = async (): Promise<never> => {
        throw Object.assign(new Error("ENODATA"), { code: "ENODATA" });
    };

    return {
        ...actual,
        Resolver: class {
            resolveCaa = nothing;
            resolveMx = nothing;
            resolveTxt = nothing;
        } as never,
    };
});

const transport: Transport = async (request) => {
    const isStart = request.url.pathname === "/";
    const response: TransportResponse = {
        body: (async function* body() {
            yield Buffer.from(isStart ? START : "");
        })(),
        headers: { "content-type": "text/html; charset=utf-8" },
        status: isStart ? 200 : 404,
    };

    return response;
};

const inputOf = (body: Record<string, unknown>): CheckInput => {
    const input = parseInput({ locale: "de", url: ORIGIN, ...body });

    if (input === undefined) {
        throw new Error("the test body is not an input");
    }

    return input;
};

/** The types of the DoH requests a check made, one entry per request. */
const asked: string[] = [];

beforeEach(() => {
    asked.length = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
        const url = new URL(String(input));
        const type = url.searchParams.get("type") ?? "";

        asked.push(`${url.hostname} ${type} ${url.searchParams.get("name")}`);

        return Response.json({ Answer: type === "DS" ? [{ data: "12345 13 2 ABCDEF", type: 43 }] : [], Status: 0 });
    });
});

afterEach(() => {
    vi.restoreAllMocks();
});

const reportOf = async (body: Record<string, unknown>) => {
    const result = await afterBrowserSteps(ORIGIN, inputOf(body), Date.now(), { skipped: {}, tickets: {} }, { resolve, transport });

    return result.report as { findings: { ruleId: string }[]; fine: { ruleId: string }[]; notTested: { reasonCode?: string; ruleId: string }[] };
};

const dsRequests = (): string[] => asked.filter((entry) => entry.split(" ")[1] === "DS");

describe("the DS query of the DNSSEC rules", () => {
    it("is not made by the free check, which reports the DNSSEC rules as not tested for that reason, while the mail and CAA second opinions are still asked", async () => {
        const report = await reportOf({});

        expect(dsRequests()).toStrictEqual([]);
        expect(asked.filter((entry) => entry.split(" ")[1] === "CAA")).toStrictEqual(["cloudflare-dns.com CAA example.com"]);
        expect(asked.filter((entry) => entry.split(" ")[1] === "TXT").length).toBeGreaterThan(0);
        expect(report.notTested.filter((row) => row.ruleId.startsWith("technical-dnssec")).map((row) => [row.ruleId, row.reasonCode])).toStrictEqual([
            ["technical-dnssec-missing", "not-in-free-check"],
        ]);
        expect([...report.findings, ...report.fine].filter((finding) => finding.ruleId.startsWith("technical-dnssec"))).toStrictEqual([]);
    });

    it("is made once, at the first public service and for the registrable domain only, by a service run (one that carries the links), which then judges the DS record", async () => {
        const report = await reportOf({ links: { isKnownCut: false, known: [], window: [] } });

        expect(dsRequests()).toStrictEqual(["cloudflare-dns.com DS example.com"]);
        expect(report.fine.map((finding) => finding.ruleId)).toContain("technical-dnssec-ok");
        expect(report.notTested.filter((row) => row.ruleId.startsWith("technical-dnssec"))).toStrictEqual([]);
    });

    it("is made by a verified run, which carries the links and the exposed-files flag", async () => {
        await reportOf({ exposedFiles: true, links: { isKnownCut: false, known: [], window: [] } });

        expect(dsRequests()).toStrictEqual(["cloudflare-dns.com DS example.com"]);
    });
});
