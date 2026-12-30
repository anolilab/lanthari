import { describe, expect, it } from "vitest";

import { CHECK_HEADER_NAME, CheckHeaderSecret, grantFor, withCheckHeader } from "@/lib/site-check/check-header";
import { VISITED_CRAWLERS } from "@/lib/site-check/data/ai-crawlers";
import type { Resolver, Transport, TransportRequest } from "@/lib/site-check/fetch.server";
import { createFetcher, USER_AGENT } from "@/lib/site-check/fetch.server";
import { hostLedger, withHostLedger } from "@/lib/site-check/host-ledger";
import type { HttpScan } from "@/lib/site-check/http-types";
import { visitCrawlers } from "@/lib/site-check/probe/ai-crawler-visit.server";
import { goodHtml, ORIGIN, page, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";

/** Local fakes only: no request leaves the process and no real site is asked. */

const resolve: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];
const OAI = VISITED_CRAWLERS.find((crawler) => crawler.token === "OAI-SearchBot")?.visit.userAgent ?? "";
const PERPLEXITY = VISITED_CRAWLERS.find((crawler) => crawler.token === "PerplexityBot")?.visit.userAgent ?? "";

interface Reply {
    body?: string;
    headers?: Record<string, string>;
    status?: number;
}

type Who = "control" | "OAI-SearchBot" | "PerplexityBot";

const whoOf = (request: TransportRequest): Who =>
    request.headers["user-agent"] === OAI ? "OAI-SearchBot" : request.headers["user-agent"] === PERPLEXITY ? "PerplexityBot" : "control";

/** Answers each request by who sent it (and, for the control, in the order it was asked: the first or the second). */
const serve = (answers: Partial<Record<Who, Reply | Reply[]>>): { requests: TransportRequest[]; transport: Transport } => {
    const requests: TransportRequest[] = [];
    const seen: Record<string, number> = {};
    const transport: Transport = async (request) => {
        requests.push(request);

        const who = whoOf(request);
        const given = answers[who] ?? { status: 200 };
        const reply = Array.isArray(given) ? (given[seen[who] ?? 0] ?? given.at(-1) ?? {}) : given;

        seen[who] = (seen[who] ?? 0) + 1;

        return {
            body: (async function* body() {
                yield Buffer.from(reply.body ?? "<html><head><title>Beispiel</title></head><body>Hallo</body></html>");
            })(),
            headers: { "content-type": "text/html", ...reply.headers },
            status: reply.status ?? 200,
        };
    };

    return { requests, transport };
};

const verifiedScan = (extra: Partial<HttpScan> = {}): HttpScan => scan([pageAt("/", goodHtml())], { robots: { kind: "open" }, ...extra });
const FAR = (): number => Date.now() + 60_000;
const orderOf = (requests: TransportRequest[]): Who[] => requests.map((request) => whoOf(request));
const visit = async (server: ReturnType<typeof serve>, extra: Partial<HttpScan> = {}, until = FAR()) =>
    withHostLedger(async () => visitCrawlers(verifiedScan(extra), { fetch: { resolve, transport: server.transport }, until }));

describe("the visit under the names of AI crawlers", () => {
    it("asks for the start page with the check's own name, then once for each crawler with the name its operator documents, one at a time and with GET", async () => {
        const server = serve({});
        const result = await visit(server);

        expect(orderOf(server.requests)).toStrictEqual(["control", "OAI-SearchBot", "PerplexityBot"]);
        expect(server.requests.every((request) => request.method === "GET" && request.url.href === `${ORIGIN}/`)).toBe(true);
        expect(server.requests[0]?.headers["user-agent"]).toBe(USER_AGENT);
        expect(OAI).toContain("OAI-SearchBot/1.4");
        expect(PERPLEXITY).toContain("PerplexityBot/1.0");
        expect(result).toStrictEqual({
            outcomes: [
                { crawler: "OAI-SearchBot", outcome: "let-in" },
                { crawler: "PerplexityBot", outcome: "let-in" },
            ],
        });
    });

    it("sends no range and no check header on any request, the control included, also when the check holds a grant", async () => {
        const server = serve({});
        const grant = grantFor(new CheckHeaderSecret("Tq3x_madeUpValueForTestsOnly-0123456789abcd"), ORIGIN);

        await withCheckHeader(grant, async () => visit(server));

        expect(server.requests).toHaveLength(3);
        expect(
            server.requests.every(
                (request) =>
                    request.headers[CHECK_HEADER_NAME] === undefined &&
                    request.headers[CHECK_HEADER_NAME.toLowerCase()] === undefined &&
                    request.headers["range"] === undefined,
            ),
        ).toBe(true);
    });

    it("is the only request that leaves the header off: an ordinary request of the same check carries it", async () => {
        const server = serve({});
        const grant = grantFor(new CheckHeaderSecret("Tq3x_madeUpValueForTestsOnly-0123456789abcd"), ORIGIN);

        await withCheckHeader(grant, async () => {
            const fetcher = createFetcher({ resolve, transport: server.transport });

            await fetcher.get(`${ORIGIN}/`, "probe");
            fetcher.dispose();
        });

        expect(server.requests[0]?.headers[CHECK_HEADER_NAME.toLowerCase()] ?? server.requests[0]?.headers[CHECK_HEADER_NAME]).toBeDefined();
    });

    it("says turned away for a refusal only when the control got through before and after, and asks the control once more", async () => {
        for (const status of [401, 403, 429, 503]) {
            const server = serve({ "OAI-SearchBot": { status } });
            const result = await visit(server);

            expect(orderOf(server.requests), String(status)).toStrictEqual(["control", "OAI-SearchBot", "PerplexityBot", "control"]);
            expect(result, String(status)).toStrictEqual({
                outcomes: [
                    { crawler: "OAI-SearchBot", outcome: "turned-away" },
                    { crawler: "PerplexityBot", outcome: "let-in" },
                ],
            });
        }
    });

    it("says turned away for a challenge page, even one that answers 200", async () => {
        const server = serve({ PerplexityBot: { body: "<html><head><title>Just a moment...</title></head><body>Checking</body></html>" } });
        const result = await visit(server);

        expect(result).toStrictEqual({
            outcomes: [
                { crawler: "OAI-SearchBot", outcome: "let-in" },
                { crawler: "PerplexityBot", outcome: "turned-away" },
            ],
        });
    });

    it("says could not be judged for everything turned away when the control does not get through the second time", async () => {
        const server = serve({ control: [{ status: 200 }, { status: 403 }], "OAI-SearchBot": { status: 403 } });
        const result = await visit(server);

        expect(orderOf(server.requests)).toStrictEqual(["control", "OAI-SearchBot", "PerplexityBot", "control"]);
        expect(result).toStrictEqual({
            outcomes: [
                { crawler: "OAI-SearchBot", outcome: "unjudged" },
                { crawler: "PerplexityBot", outcome: "let-in" },
            ],
        });
    });

    it("asks no crawler when the control is not answered with 200, and stores the visit as could not be judged", async () => {
        for (const reply of [{ status: 403 }, { status: 500 }, { body: "<html><head><title>Just a moment...</title></head></html>", status: 200 }]) {
            const server = serve({ control: reply });
            const result = await visit(server);

            expect(orderOf(server.requests)).toStrictEqual(["control"]);
            expect(result).toStrictEqual({
                outcomes: [
                    { crawler: "OAI-SearchBot", outcome: "unjudged" },
                    { crawler: "PerplexityBot", outcome: "unjudged" },
                ],
            });
        }
    });

    it("follows no redirect, and an answer that is one is could not be judged, never let in", async () => {
        const server = serve({ "OAI-SearchBot": { headers: { location: `${ORIGIN}/elsewhere` }, status: 302 } });
        const result = await visit(server);

        expect(server.requests.some((request) => request.url.pathname === "/elsewhere")).toBe(false);
        expect(orderOf(server.requests)).toStrictEqual(["control", "OAI-SearchBot", "PerplexityBot"]);
        expect(result).toStrictEqual({
            outcomes: [
                { crawler: "OAI-SearchBot", outcome: "unjudged" },
                { crawler: "PerplexityBot", outcome: "let-in" },
            ],
        });
    });

    it("says could not be judged for any other answer than 200 or a refusal", async () => {
        const server = serve({ PerplexityBot: { status: 404 } });

        expect(await visit(server)).toStrictEqual({
            outcomes: [
                { crawler: "OAI-SearchBot", outcome: "let-in" },
                { crawler: "PerplexityBot", outcome: "unjudged" },
            ],
        });
    });

    it("does not ask a crawler that the site's robots.txt closes the start page to, and says so", async () => {
        const server = serve({});
        const result = await visit(server, { robots: { body: "User-agent: OAI-SearchBot\nDisallow: /\n", kind: "rules" } });

        expect(orderOf(server.requests)).toStrictEqual(["control", "PerplexityBot"]);
        expect(result).toStrictEqual({
            outcomes: [
                { crawler: "OAI-SearchBot", outcome: "not-asked" },
                { crawler: "PerplexityBot", outcome: "let-in" },
            ],
        });
    });

    it("counts a rule past the first hundred of a group, which the usual cap of the reader would drop", async () => {
        const server = serve({});
        const filler = Array.from({ length: 150 }, (_, index) => `Disallow: /x${String(index)}`).join("\n");
        const result = await visit(server, { robots: { body: `User-agent: PerplexityBot\n${filler}\nDisallow: /\n`, kind: "rules" } });

        expect(orderOf(server.requests)).toStrictEqual(["control", "OAI-SearchBot"]);
        expect(result).toStrictEqual({
            outcomes: [
                { crawler: "OAI-SearchBot", outcome: "let-in" },
                { crawler: "PerplexityBot", outcome: "not-asked" },
            ],
        });
    });

    it("tests the path the start page landed on as well as /", async () => {
        const server = serve({});
        const landed = page(goodHtml(), { finalUrl: `${ORIGIN}/start`, role: "start", url: `${ORIGIN}/` });
        const result = await withHostLedger(async () =>
            visitCrawlers(scan([landed], { robots: { body: "User-agent: *\nDisallow: /start\n", kind: "rules" } }), {
                fetch: { resolve, transport: server.transport },
                until: FAR(),
            }),
        );

        expect(result).toStrictEqual({ reason: "robots" });
        expect(server.requests).toHaveLength(0);
    });

    it("makes no request at all when robots.txt closes the page to both, when it could not be read, or when it belongs to another site", async () => {
        for (const robots of [{ body: "User-agent: *\nDisallow: /\n", kind: "rules" as const }, { kind: "closed" as const }, { kind: "other-site" as const }]) {
            const server = serve({});

            expect(await visit(server, { robots }), robots.kind).toMatchObject({ reason: robots.kind === "rules" ? "robots" : "unreadable-robots" });
            expect(server.requests).toHaveLength(0);
        }

        const server = serve({});

        expect(await visit(server, { robots: undefined })).toStrictEqual({ reason: "unreadable-robots" });
        expect(server.requests).toHaveLength(0);
    });

    it("makes no request when the start page was not read with 200", async () => {
        const server = serve({});
        const result = await withHostLedger(async () =>
            visitCrawlers(scan([pageAt("/", "", { status: 503 })], { robots: { kind: "open" } }), {
                fetch: { resolve, transport: server.transport },
                until: FAR(),
            }),
        );

        expect(result).toStrictEqual({ reason: "start-page" });
        expect(server.requests).toHaveLength(0);
    });

    it("makes no request when the ledger has stopped the site", async () => {
        const server = serve({});
        const result = await withHostLedger(async () => {
            hostLedger()?.stop(`${ORIGIN}/`, "rate-limited");

            return visitCrawlers(verifiedScan(), { fetch: { resolve, transport: server.transport }, until: FAR() });
        });

        expect(result).toStrictEqual({ reason: "ledger" });
        expect(server.requests).toHaveLength(0);
    });

    it("never stops the ledger, however the site answers: a 429 or a 503 with Retry-After to a crawler leaves the site open to the rest", async () => {
        const server = serve({
            "OAI-SearchBot": { headers: { "retry-after": "120" }, status: 429 },
            PerplexityBot: { headers: { "retry-after": "120" }, status: 503 },
        });
        let stopped: string | undefined = "unset";
        let later = 0;

        await withHostLedger(async () => {
            const result = await visitCrawlers(verifiedScan(), { fetch: { resolve, transport: server.transport }, until: FAR() });

            expect(result).toStrictEqual({
                outcomes: [
                    { crawler: "OAI-SearchBot", outcome: "turned-away" },
                    { crawler: "PerplexityBot", outcome: "turned-away" },
                ],
            });
            // All four requests went out, which a stopped ledger would have prevented after the first refusal.
            expect(orderOf(server.requests)).toStrictEqual(["control", "OAI-SearchBot", "PerplexityBot", "control"]);
            stopped = hostLedger()?.stopped(`${ORIGIN}/`);

            const fetcher = createFetcher({ resolve, transport: server.transport });
            const outcome = await fetcher.get(`${ORIGIN}/other`, "probe");

            later = "page" in outcome ? outcome.page.status : 0;
            fetcher.dispose();
        });

        expect(stopped).toBeUndefined();
        expect(later).toBe(200);
    });

    it("makes no request when too little time is left, and none past it", async () => {
        const server = serve({});

        expect(await visit(server, {}, Date.now() + 200)).toStrictEqual({ reason: "deadline" });
        expect(server.requests).toHaveLength(0);
    });

    it("keeps nothing of an answer but its verdict", async () => {
        const server = serve({ "OAI-SearchBot": { body: "GEHEIM-9f3a", status: 403 } });

        expect(JSON.stringify(await visit(server))).not.toContain("GEHEIM-9f3a");
    });
});
