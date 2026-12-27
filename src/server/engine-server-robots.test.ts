import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { addressPolicyOf } from "@/lib/public-url/url";
import { startRootSite } from "@/lib/site-check/reference/root-site";
import type { Handler } from "@/lib/site-check/reference/root-site";
import type { Routes } from "@/lib/site-check/discover/robots-fixture";
import { page, resolve, robots, serve } from "@/lib/site-check/discover/robots-fixture";
import type { Transport } from "@/lib/site-check/fetch.server";
import type { Check, CheckInput } from "@/server/engine-server";
import { checkWith, createEngineServer, parseInput } from "@/server/engine-server";
import { publicResolver } from "@/server/engine-fixture";

/**
 * The free check follows robots.txt on every page, the start page included: the flag `respectRobots` is parsed with the other fields, the gate runs before any browser
 * step and any page load, and the answer says what was applied and what blocked it. The browser steps are replaced, so a test sees whether they started.
 */

const { browserSteps } = vi.hoisted(() => ({ browserSteps: vi.fn() }));

vi.mock(
    import("@/server/browser-steps"),
    async (importOriginal) => ({ ...(await importOriginal<typeof import("@/server/browser-steps")>()), browserSteps }) as never,
);

const BASE = "https://example.test";
const WWW = "https://www.example.test";

const SITE: Routes = {
    [`${BASE}/`]: page("Start", [
        ["/leistungen", "Leistungen"],
        ["/impressum", "Impressum"],
        ["/datenschutz", "Datenschutz"],
    ]),
    [`${BASE}/datenschutz`]: page("Datenschutz"),
    [`${BASE}/impressum`]: page("Impressum"),
    [`${BASE}/leistungen`]: page("Leistungen"),
};

const inputOf = (body: Record<string, unknown>): CheckInput => {
    const input = parseInput({ url: BASE, ...body });

    if (input === undefined) {
        throw new Error("the test body is not an input");
    }

    return input;
};

beforeEach(() => {
    browserSteps.mockReset();
    browserSteps.mockResolvedValue({ login: undefined, loginOutcome: undefined, shots: [], skipped: {}, tickets: {} });
});

describe("the request flag", () => {
    it("is read with the other fields: only true switches it on, false is none and anything else is refused", () => {
        expect(inputOf({ respectRobots: true }).respectRobots).toBe(true);
        expect(inputOf({ respectRobots: false }).respectRobots).toBeUndefined();
        expect(inputOf({}).respectRobots).toBeUndefined();

        for (const value of ["true", 1, null, {}]) {
            expect(parseInput({ respectRobots: value, url: BASE }), String(value)).toBeUndefined();
        }
    });
});

describe("a check that follows robots.txt", () => {
    const run = async (routes: Routes, flag = true) => {
        const { calls, transport } = serve(routes);
        const result = await checkWith({ resolve, transport })(BASE, inputOf(flag ? { respectRobots: true } : {}));

        return { calls, result };
    };

    it("answers a site that closes everything as blocked, with no browser step and no request but the file", async () => {
        const { calls, result } = await run({ ...SITE, [`${BASE}/robots.txt`]: robots("User-agent: *\nDisallow: /\n") });

        expect(result).toMatchObject({ robotsApplied: true, robotsBlocked: "disallowed" });
        expect(browserSteps).not.toHaveBeenCalled();
        expect(calls).toStrictEqual([`GET ${BASE}/robots.txt`]);
    });

    it("answers a site that closes the start page and opens the rest as blocked", async () => {
        const { calls, result } = await run({ ...SITE, [`${BASE}/robots.txt`]: robots("User-agent: *\nDisallow: /$\nAllow: /\n") });

        expect(result).toMatchObject({ robotsBlocked: "disallowed" });
        expect(browserSteps).not.toHaveBeenCalled();
        expect(calls.filter((call) => call === `GET ${BASE}/`)).toStrictEqual([]);
    });

    it.each([500, 503])("answers a robots.txt that answers %i as blocked and unreadable", async (status) => {
        const { calls, result } = await run({ ...SITE, [`${BASE}/robots.txt`]: { status } });

        expect(result).toMatchObject({ robotsApplied: true, robotsBlocked: "unreadable" });
        expect(browserSteps).not.toHaveBeenCalled();
        expect(calls).toStrictEqual([`GET ${BASE}/robots.txt`]);
    });

    it("answers a redirect to a host whose robots.txt closes the start page as blocked, with no browser step on the landed host and no request for its page", async () => {
        const { calls, result } = await run({
            [`${BASE}/`]: { headers: { location: `${WWW}/` }, status: 301 },
            [`${BASE}/robots.txt`]: robots("User-agent: *\nAllow: /\n"),
            [`${WWW}/`]: page("Start"),
            [`${WWW}/robots.txt`]: robots("User-agent: *\nDisallow: /\n"),
        });

        expect(result).toMatchObject({ robotsBlocked: "disallowed" });
        expect(browserSteps).not.toHaveBeenCalled();
        expect(calls).not.toContain(`GET ${WWW}/`);
    });

    it("answers a host that is not there as a start page that did not answer, with no browser step and without the word robots", async () => {
        const { transport } = serve(SITE);
        const result = await checkWith({ resolve: async () => [], transport })(BASE, inputOf({ respectRobots: true }));

        expect(result).toMatchObject({ robotsApplied: true, startLoaded: false });
        expect(result.robotsBlocked).toBeUndefined();
        expect(browserSteps).not.toHaveBeenCalled();
    });

    it("answers a live site whose robots.txt leads to a host that is gone as a file that cannot be read, not as a site that does not answer", async () => {
        const { transport } = serve({
            [`${BASE}/`]: page("Start"),
            [`${BASE}/robots.txt`]: { headers: { location: "https://gone.example.test/robots.txt" }, status: 301 },
        });
        const resolver = async (host: string) => (host.startsWith("gone") ? [] : [{ address: "93.184.216.34", family: 4 }]);
        const result = await checkWith({ resolve: resolver, transport })(BASE, inputOf({ respectRobots: true }));

        expect(result).toMatchObject({ robotsApplied: true, robotsBlocked: "unreadable" });
        expect(browserSteps).not.toHaveBeenCalled();
    });

    describe("a start page that redirects after the gate saw it answer", () => {
        /** The gate's request sees the page; the next one is sent on, as an A/B test or a random redirect does. */
        const redirecting = (to: string, files: Routes = {}, answers = 1): Routes => {
            let asked = 0;

            return (request) => {
                if (request.url.pathname === "/" && request.url.origin === BASE) {
                    asked += 1;

                    return asked <= answers ? SITE[`${BASE}/`] : { headers: { location: to }, status: 302 };
                }

                const file = typeof files === "function" ? files(request) : files[request.url.href];

                return (
                    file ??
                    (request.url.pathname === "/robots.txt"
                        ? robots("User-agent: *\nDisallow: /privat/\n")
                        : (SITE as Record<string, ReturnType<typeof page>>)[request.url.href])
                );
            };
        };

        // The gate asks first; the scan then follows the start page again to where it lands, and reads it. The page may change its answer at either of those.
        it.each([
            ["when the scan follows it to where it lands", 1],
            ["when the scan reads it", 2],
        ])("is the refusal of a closed site when it leads into a path the file closes, %s: no report, and no request for that path", async (_when, answers) => {
            const { calls, result } = await run(redirecting(`${BASE}/privat/`, {}, answers));

            expect(result).toStrictEqual({ report: undefined, robotsApplied: true, robotsBlocked: "disallowed", startLoaded: false });
            expect(calls).not.toContain(`GET ${BASE}/privat/`);
            // Nothing of the site beyond the start page, robots.txt and the probes of the other host and scheme is asked for: no navigation, legal or sample page, no sitemap.
            expect([...calls].sort()).toStrictEqual(
                (answers === 1
                    ? [`GET ${BASE}/robots.txt`, `GET ${BASE}/`, `GET ${BASE}/`]
                    : [
                          `GET ${BASE}/robots.txt`,
                          `GET ${BASE}/`,
                          `GET ${BASE}/`,
                          `GET ${BASE}/`,
                          `GET ${BASE}/robots.txt`,
                          "GET http://example.test/",
                          "GET http://example.test/robots.txt",
                          `GET ${WWW}/`,
                          `GET ${WWW}/robots.txt`,
                      ]
                ).sort(),
            );
        });

        it("stays a site that did not answer when the gate's own deadline cuts off the robots.txt of the host it leads to", async () => {
            const { transport } = serve(redirecting(`${WWW}/`, {}, 0));
            const hanging: Transport = async (request) =>
                request.url.origin === WWW && request.url.pathname === "/robots.txt"
                    ? new Promise((_resolve, reject) => {
                          request.signal.addEventListener("abort", () => {
                              reject(new Error("aborted"));
                          });
                      })
                    : transport(request);
            const result = await checkWith({ deadlineMs: 400, resolve, transport: hanging })(BASE, inputOf({ respectRobots: true }));

            expect(result).toMatchObject({ robotsApplied: true, startLoaded: false });
            expect(result.robotsBlocked).toBeUndefined();
        });

        it.each([
            ["a port other than the default", `${WWW}:8443/`],
            ["a private address", "http://10.0.0.1/"],
        ])("stays a site that did not answer when it leads to %s", async (_name, target) => {
            const { result } = await run(redirecting(target, {}, 2));

            expect(result).toMatchObject({ robotsApplied: true, startLoaded: false });
            expect(result.robotsBlocked).toBeUndefined();
        });

        it("is the refusal for a file that cannot be read when it leads to a host whose robots.txt answers with an error", async () => {
            const { calls, result } = await run(redirecting(`${WWW}/`, { [`${WWW}/robots.txt`]: { status: 503 } }, 2));

            expect(result).toMatchObject({ robotsApplied: true, robotsBlocked: "unreadable", startLoaded: false });
            expect(calls).not.toContain(`GET ${WWW}/`);
        });

        it("stays a site that did not answer when it leads to a host that is not there", async () => {
            const { transport } = serve(redirecting("https://gone.example.test/"));
            const resolver = async (host: string) => (host.startsWith("gone") ? [] : [{ address: "93.184.216.34", family: 4 }]);
            const result = await checkWith({ resolve: resolver, transport })(BASE, inputOf({ respectRobots: true }));

            expect(result).toMatchObject({ robotsApplied: true, startLoaded: false });
            expect(result.robotsBlocked).toBeUndefined();
        });

        it("is read as before when the check does not follow the file: the redirect is followed and no refusal is made", async () => {
            const { calls, result } = await run(redirecting(`${BASE}/privat/`, {}, 0), false);

            expect(result.robotsBlocked).toBeUndefined();
            expect(result.robotsApplied).toBeUndefined();
            expect(calls).toContain(`GET ${BASE}/privat/`);
        });
    });

    it("reads everything as ever when robots.txt is missing, and says it followed the file", async () => {
        const { calls, result } = await run(SITE);

        expect(result).toMatchObject({ robotsApplied: true, startLoaded: true });
        expect(result.robotsBlocked).toBeUndefined();
        expect(browserSteps).toHaveBeenCalledTimes(1);
        expect(calls).toStrictEqual(expect.arrayContaining([`GET ${BASE}/impressum`, `GET ${BASE}/leistungen`, `GET ${BASE}/datenschutz`]));
    });

    it("hands the browser steps the test of the file, so the pages they pick are held to it", async () => {
        await run({ ...SITE, [`${BASE}/robots.txt`]: robots("User-agent: *\nDisallow: /privat\n") });

        const request = browserSteps.mock.calls[0]?.[1] as { isPathAllowed?: (path: string) => boolean };

        expect([request.isPathAllowed?.("/impressum"), request.isPathAllowed?.("/privat")]).toStrictEqual([true, false]);
    });

    it("reads the rest of the site when only the imprint is closed, leaves the imprint unread, and does not report it missing", async () => {
        const { calls, result } = await run({ ...SITE, [`${BASE}/robots.txt`]: robots("User-agent: *\nDisallow: /impressum\n") });
        const report = JSON.stringify(result.report);

        expect(result.robotsBlocked).toBeUndefined();
        expect(calls.filter((call) => call.endsWith("/impressum"))).toStrictEqual([]);
        expect(calls).toContain(`GET ${BASE}/datenschutz`);
        expect(report).not.toContain("legal-imprint-link-not-found");
        expect(report).toContain('"page-not-read"');
    });
});

describe("a check against a site on a port of its own", () => {
    const against = async (
        handler: Handler,
        flag: boolean,
    ): Promise<{ requests: Record<string, number>; result: Awaited<ReturnType<ReturnType<typeof checkWith>>> }> => {
        const site = await startRootSite(handler);

        try {
            const result = await checkWith({ policy: addressPolicyOf(site.policy) })(
                site.origin,
                inputOf({ url: site.origin, ...(flag && { respectRobots: true }) }),
            );

            return { requests: Object.fromEntries(site.requests()), result };
        } finally {
            await site.close();
        }
    };
    const html = (body: string, status = 200) => ({ body, headers: { "Content-Type": "text/html; charset=utf-8" }, status });
    const START = `<!doctype html><html lang="de"><head><title>Start</title></head><body><nav><a href="/impressum">Impressum</a><a href="/datenschutz">Datenschutz</a></nav><main><h1>Start</h1><p>Eine Seite mit genug Text, damit sie als Seite zählt.</p></main></body></html>`;
    const siteWith =
        (robotsBody: string): Handler =>
        (request, response) => {
            const { body, headers, status } =
                request.url === "/robots.txt"
                    ? { body: robotsBody, headers: { "Content-Type": "text/plain" }, status: 200 }
                    : request.url === "/"
                      ? html(START)
                      : html("<!doctype html><title>Seite</title><p>Eine Seite.</p>");

            response.writeHead(status, headers).end(body);
        };

    it("never asks a site that closes itself to the check for its start page, nor for anything but the file", async () => {
        const { requests, result } = await against(siteWith("User-agent: LanthariSiteCheck\nDisallow: /\n"), true);

        expect(result.robotsBlocked).toBe("disallowed");
        expect(requests).toStrictEqual({ "/robots.txt": 1 });
        expect(browserSteps).not.toHaveBeenCalled();
    });

    it("asks a site that closes only its imprint for everything but the imprint", async () => {
        const { requests, result } = await against(siteWith("User-agent: *\nDisallow: /impressum\n"), true);

        expect(result.robotsBlocked).toBeUndefined();
        expect(requests["/impressum"]).toBeUndefined();
        expect(requests["/datenschutz"]).toBeGreaterThan(0);
    });

    it("asks the same site for the imprint when the check is a verified one", async () => {
        const { requests } = await against(siteWith("User-agent: *\nDisallow: /impressum\n"), false);

        expect(requests["/impressum"]).toBeGreaterThan(0);
    });
});

describe("a check of a verified site, which sends no flag", () => {
    it("reads the start page and the pages chosen from it whatever robots.txt says, and does not claim it followed the file", async () => {
        const { calls, transport } = serve({ ...SITE, [`${BASE}/robots.txt`]: robots("User-agent: *\nDisallow: /\n") });
        const result = await checkWith({ resolve, transport })(BASE, inputOf({}));
        const request = browserSteps.mock.calls[0]?.[1] as { isPathAllowed?: unknown };

        expect(result.robotsApplied).toBeUndefined();
        expect(result.robotsBlocked).toBeUndefined();
        expect(request.isPathAllowed).toBeUndefined();
        expect(calls).toStrictEqual(expect.arrayContaining([`GET ${BASE}/`, `GET ${BASE}/impressum`, `GET ${BASE}/leistungen`]));
    });
});

describe("the answer of the server", () => {
    const check = vi.fn<Check>();
    const server = createEngineServer(check, { resolve: publicResolver });
    const post = async (body: unknown): Promise<Response> => {
        const address = server.address();

        if (typeof address !== "object" || address === null) {
            throw new Error("the engine server is not listening");
        }

        return fetch(`http://127.0.0.1:${String(address.port)}/check`, {
            body: JSON.stringify(body),
            headers: { "content-type": "application/json" },
            method: "POST",
        });
    };

    beforeAll(async () => {
        await new Promise<void>((done) => {
            server.listen(0, "127.0.0.1", done);
        });
    });

    afterAll(async () => {
        await new Promise((done) => {
            server.close(done);
        });
    });

    it("says only that the site is closed to the check: no report, and not a start page that did not answer", async () => {
        check.mockResolvedValueOnce({ report: undefined, robotsApplied: true, robotsBlocked: "unreadable", startLoaded: false });

        const response = await post({ respectRobots: true, url: BASE });

        expect(response.status).toBe(200);
        expect(await response.json()).toStrictEqual({ robotsApplied: true, robotsBlocked: "unreadable" });
    });

    it("echoes robotsApplied in an answer that followed the file, and not in one that did not", async () => {
        check.mockResolvedValueOnce({ report: { ok: "report" }, robotsApplied: true, startLoaded: true });
        check.mockResolvedValueOnce({ report: { ok: "report" }, startLoaded: true });

        const followed = (await (await post({ respectRobots: true, url: BASE })).json()) as Record<string, unknown>;
        const plain = (await (await post({ url: BASE })).json()) as Record<string, unknown>;

        expect(followed["robotsApplied"]).toBe(true);
        expect("robotsApplied" in plain).toBe(false);
    });

    it("refuses a flag that is not a boolean with a 400", async () => {
        expect((await post({ respectRobots: "yes", url: BASE })).status).toBe(400);
    });
});
