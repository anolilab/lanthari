import { describe, expect, it, vi } from "vitest";

import { createRobotsBook, robotsGate } from "@/lib/site-check/discover/robots-gate.server";
import type { Route, Routes } from "@/lib/site-check/discover/robots-fixture";
import { page, resolve, robots, serve } from "@/lib/site-check/discover/robots-fixture";
import type { Transport, TransportRequest } from "@/lib/site-check/fetch.server";
import { createFetcher, FULL_SCAN, scanSite } from "@/lib/site-check/fetch.server";
import { withHostLedger } from "@/lib/site-check/host-ledger";
import { runSiteChecks } from "@/lib/site-check/run.server";

/**
 * The one-off free check follows the site's robots.txt on every page it reads, the start page included (`ScanProfile.respectRobots`, `robotsGate`). No test here
 * touches the network: a fake transport answers from a table and records every request.
 */

const BASE = "https://example.test";
const WWW = "https://www.example.test";

/** Every page links to the imprint and the privacy policy, as the pages of a correct site do, so that no finding about where they are linked comes from the fixture. */
const LINKS = [
    ["/leistungen", "Leistungen"],
    ["/impressum", "Impressum"],
    ["/datenschutz", "Datenschutz"],
] as const;

const SITE: Record<string, ReturnType<typeof page> | undefined> = {
    [`${BASE}/`]: page("Start", LINKS),
    [`${BASE}/datenschutz`]: page("Datenschutz", LINKS),
    [`${BASE}/impressum`]: page("Impressum", LINKS),
    [`${BASE}/leistungen`]: page("Leistungen", LINKS),
};

const withRobots = (body: string | undefined, extra: Routes = {}): Routes => ({
    ...SITE,
    ...(body === undefined ? {} : { [`${BASE}/robots.txt`]: robots(body) }),
    ...(typeof extra === "function" ? {} : extra),
});

const pagesOf = async (profile: Parameters<typeof scanSite>[2], routes: Routes): Promise<{ calls: string[]; scan: Awaited<ReturnType<typeof scanSite>> }> => {
    const { calls, transport } = serve(routes);
    const scan = await scanSite(BASE, { resolve, transport }, profile);

    return { calls, scan };
};

const readPaths = (calls: string[]): string[] => calls.map((call) => call.replace(`GET ${BASE}`, "")).sort();

describe("the gate before a check that follows robots.txt", () => {
    it("blocks a site whose robots.txt closes everything to the check, and asks for nothing but the file", async () => {
        const { calls, transport } = serve(withRobots("User-agent: *\nDisallow: /\n"));

        expect(await robotsGate(BASE, { resolve, transport })).toStrictEqual({ kind: "blocked", reason: "disallowed" });
        expect(calls).toStrictEqual([`GET ${BASE}/robots.txt`]);
    });

    it("blocks a site that closes the start page to the check by name, however open it is for other programs", async () => {
        const { calls, transport } = serve(withRobots("User-agent: *\nAllow: /\n\nUser-agent: LanthariSiteCheck\nDisallow: /\n"));

        expect(await robotsGate(BASE, { resolve, transport })).toStrictEqual({ kind: "blocked", reason: "disallowed" });
        expect(calls).toStrictEqual([`GET ${BASE}/robots.txt`]);
    });

    it("blocks a site that closes only the start page, though every other page is open", async () => {
        const { calls, transport } = serve(withRobots("User-agent: *\nDisallow: /$\nAllow: /impressum\n"));

        expect(await robotsGate(BASE, { resolve, transport })).toStrictEqual({ kind: "blocked", reason: "disallowed" });
        expect(calls).toStrictEqual([`GET ${BASE}/robots.txt`]);
    });

    it("lets the check go on when robots.txt is missing, and asks for the start page without reading it", async () => {
        const { calls, transport } = serve(withRobots(undefined));
        const gate = await robotsGate(BASE, { resolve, transport });

        expect(gate.kind).toBe("open");
        expect(calls).toStrictEqual([`GET ${BASE}/robots.txt`, `GET ${BASE}/`]);
    });

    it("lets the check go on when robots.txt closes only a page that is not the start page", async () => {
        const gate = await robotsGate(BASE, { ...serve(withRobots("User-agent: *\nDisallow: /impressum\n")), resolve });

        expect(gate).toMatchObject({ kind: "open" });
    });

    it.each([500, 503])("blocks a site whose robots.txt answers %i as unreadable", async (status) => {
        const { calls, transport } = serve({ ...SITE, [`${BASE}/robots.txt`]: { body: "Server error", status } });

        expect(await robotsGate(BASE, { resolve, transport })).toStrictEqual({ kind: "blocked", reason: "unreadable" });
        expect(calls).toStrictEqual([`GET ${BASE}/robots.txt`]);
    });

    it("blocks a site whose robots.txt does not answer in time as unreadable", async () => {
        const calls: string[] = [];
        const transport: Transport = async (request) => {
            calls.push(request.url.href);

            return new Promise((_resolve, reject) => {
                request.signal.addEventListener("abort", () => {
                    reject(new Error("aborted"));
                });
            });
        };

        expect(await robotsGate(BASE, { deadlineMs: 80, requestTimeoutMs: 40, resolve, transport })).toStrictEqual({ kind: "blocked", reason: "unreadable" });
        expect(calls).toStrictEqual([`${BASE}/robots.txt`]);
    });

    it("blocks a start page that redirects to another host of the site whose robots.txt closes it, and never asks that host for the page", async () => {
        const { calls, transport } = serve({
            [`${BASE}/`]: { headers: { location: `${WWW}/` }, status: 301 },
            [`${BASE}/robots.txt`]: robots("User-agent: *\nAllow: /\n"),
            [`${WWW}/robots.txt`]: robots("User-agent: LanthariSiteCheck\nDisallow: /\n"),
            [`${WWW}/`]: page("Start"),
        });

        expect(await robotsGate(BASE, { resolve, transport })).toStrictEqual({ kind: "blocked", reason: "disallowed" });
        expect(calls).toStrictEqual([`GET ${BASE}/robots.txt`, `GET ${BASE}/`, `GET ${WWW}/robots.txt`]);
    });

    it("blocks a start page that redirects to a path the landed host's robots.txt closes, though the start path was open", async () => {
        const { calls, transport } = serve({
            [`${BASE}/`]: { headers: { location: `${BASE}/de/` }, status: 302 },
            [`${BASE}/robots.txt`]: robots("User-agent: *\nDisallow: /de/\n"),
            [`${BASE}/de/`]: page("Start"),
        });

        expect(await robotsGate(BASE, { resolve, transport })).toStrictEqual({ kind: "blocked", reason: "disallowed" });
        expect(calls).toStrictEqual([`GET ${BASE}/robots.txt`, `GET ${BASE}/`]);
    });

    it("blocks a start page that redirects to a host whose robots.txt cannot be read", async () => {
        const { transport } = serve({
            [`${BASE}/`]: { headers: { location: `${WWW}/` }, status: 301 },
            [`${BASE}/robots.txt`]: robots("User-agent: *\nAllow: /\n"),
            [`${WWW}/robots.txt`]: { status: 500 },
        });

        expect(await robotsGate(BASE, { resolve, transport })).toStrictEqual({ kind: "blocked", reason: "unreadable" });
    });

    it("lets the check go on after a redirect whose landed host allows it, with the landed host's test", async () => {
        const { transport } = serve({
            [`${BASE}/`]: { headers: { location: `${WWW}/` }, status: 301 },
            [`${BASE}/robots.txt`]: robots("User-agent: *\nAllow: /\n"),
            [`${WWW}/robots.txt`]: robots("User-agent: *\nDisallow: /privat\n"),
            [`${WWW}/`]: page("Start"),
        });
        const gate = await robotsGate(BASE, { resolve, transport });

        expect(gate.kind === "open" && [gate.isPathAllowed("/impressum"), gate.isPathAllowed("/privat")]).toStrictEqual([true, false]);
    });

    it("answers a host that is not there as unreachable and not as a robots.txt that cannot be read, and asks nothing", async () => {
        const { calls, transport } = serve(SITE);

        expect(await robotsGate(BASE, { resolve: async () => [], transport })).toStrictEqual({ kind: "unreachable" });
        expect(calls).toStrictEqual([]);
    });

    it("answers a host that refuses the connection as unreachable", async () => {
        const transport: Transport = async () => {
            throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
        };

        expect(await robotsGate(BASE, { resolve, transport })).toStrictEqual({ kind: "unreachable" });
    });

    it("hands an address that leads to another website to the page loader, which refuses it with its own reason", async () => {
        const { transport } = serve({
            [`${BASE}/`]: { headers: { location: "https://other.example/" }, status: 302 },
            [`${BASE}/robots.txt`]: robots("User-agent: *\nAllow: /\n"),
        });

        expect((await robotsGate(BASE, { resolve, transport })).kind).toBe("open");
    });
});

describe("a scan that follows robots.txt", () => {
    it("reads no page at all of a site that closes its start page", async () => {
        const { calls, scan } = await pagesOf({ ...FULL_SCAN, respectRobots: true }, withRobots("User-agent: *\nDisallow: /\n"));

        expect(calls).toStrictEqual([`GET ${BASE}/robots.txt`]);
        expect(scan.pages).toStrictEqual([]);
        expect(scan.incomplete).toStrictEqual([{ reason: "page-not-read", role: "start", url: `${BASE}/` }]);
    });

    it("reads nothing of a host that is not there, and says its start page did not answer", async () => {
        const { calls, transport } = serve(SITE);
        const scan = await scanSite(BASE, { resolve: async () => [], transport }, { ...FULL_SCAN, respectRobots: true });

        expect(calls).toStrictEqual([]);
        expect(scan.incomplete).toStrictEqual([{ reason: "error", role: "start", url: `${BASE}/` }]);
    });

    it("reads everything of a site without a robots.txt, as a scan without the flag does", async () => {
        const strict = await pagesOf({ ...FULL_SCAN, respectRobots: true }, withRobots(undefined));
        const plain = await pagesOf(FULL_SCAN, withRobots(undefined));
        const without = (calls: string[]): string[] => readPaths(calls);

        // The gate asks for the file and the start page once more before the scan starts; the scan itself reads the same pages.
        expect(without(strict.calls)).toStrictEqual(expect.arrayContaining(without(plain.calls)));
        expect(strict.scan.pages.map((entry) => entry.url).sort()).toStrictEqual(plain.scan.pages.map((entry) => entry.url).sort());
    });

    it("reads no page the file closes, and records each as not read", async () => {
        const closed = "User-agent: *\nDisallow: /impressum\nDisallow: /leistungen\nDisallow: /favicon.ico\n";
        const { calls, scan } = await pagesOf({ ...FULL_SCAN, respectRobots: true }, withRobots(closed));

        expect(calls.filter((call) => call.includes("/impressum") || call.includes("/leistungen") || call.includes("/favicon.ico"))).toStrictEqual([]);
        expect(scan.pages.map((entry) => entry.url)).toStrictEqual(expect.arrayContaining([`${BASE}/datenschutz`]));
        expect(scan.pages.map((entry) => entry.url)).not.toContain(`${BASE}/impressum`);
        expect(scan.notReached?.sort()).toStrictEqual([`${BASE}/favicon.ico`, `${BASE}/impressum`, `${BASE}/leistungen`]);
        expect(scan.incomplete).toStrictEqual(
            expect.arrayContaining([
                { reason: "page-not-read", role: "legal", url: `${BASE}/impressum` },
                { reason: "page-not-read", role: "favicon", url: `${BASE}/favicon.ico` },
            ]),
        );
    });

    it("reads the pinned pages the file closes no more than any other page", async () => {
        const { calls } = await pagesOf(
            { ...FULL_SCAN, pinned: ["/intern"], respectRobots: true },
            withRobots("User-agent: *\nDisallow: /intern\n", { [`${BASE}/intern`]: page("Intern") }),
        );

        expect(calls.some((call) => call.endsWith("/intern"))).toBe(false);
    });

    it("asks for the other host and scheme only when the robots.txt of that address allows it", async () => {
        const open = await pagesOf({ ...FULL_SCAN, respectRobots: true }, { ...withRobots(undefined), [`${WWW}/`]: page("www") });
        const closed = await pagesOf(
            { ...FULL_SCAN, respectRobots: true },
            { ...withRobots(undefined), [`${WWW}/robots.txt`]: robots("User-agent: *\nDisallow: /\n"), [`${WWW}/`]: page("www") },
        );

        expect(open.calls).toContain(`GET ${WWW}/`);
        expect(closed.calls).not.toContain(`GET ${WWW}/`);
    });

    it("is not the same as a plan of the same size: 20 pages without the flag still read what the file closes", async () => {
        const closed = "User-agent: *\nDisallow: /impressum\nDisallow: /leistungen\n";
        const plan = await pagesOf({ ...FULL_SCAN, sample: { budget: 20 } }, withRobots(closed));
        const free = await pagesOf({ ...FULL_SCAN, respectRobots: true, sample: { budget: 20 } }, withRobots(closed));

        expect(plan.calls).toContain(`GET ${BASE}/impressum`);
        expect(plan.calls).toContain(`GET ${BASE}/leistungen`);
        expect(free.calls).not.toContain(`GET ${BASE}/impressum`);
        expect(free.calls).not.toContain(`GET ${BASE}/leistungen`);
    });
});

describe("the results of a check that follows robots.txt", () => {
    const run = async (respectRobots: true | undefined, robotsBody: string) => {
        const { transport } = serve(withRobots(robotsBody));

        return runSiteChecks(BASE, { fetch: { resolve, transport }, ...(respectRobots === true && { respectRobots }), secret: undefined, tickets: {} });
    };
    const imprintRows = (result: Awaited<ReturnType<typeof run>>): [string, string, unknown][] =>
        [...result.findings, ...result.notTested]
            .filter((entry) => entry.ruleId.startsWith("legal-imprint"))
            .map((entry) => [entry.ruleId, entry.state, entry.values.reason]);

    it("does not call an imprint that the file closes missing, nor judge it", async () => {
        const result = await run(true, "User-agent: *\nDisallow: /impressum\n");
        const rows = imprintRows(result);

        expect(result.findings.some((finding) => finding.ruleId === "legal-imprint-link-not-found")).toBe(false);
        expect(rows).toStrictEqual(expect.arrayContaining([["legal-imprint-unreachable", "not-tested", "page-not-read"]]));
        // Nothing is claimed about an imprint nobody read: no row of its rules is a finding.
        expect(rows.filter(([, state]) => state === "found")).toStrictEqual([]);
    });

    it("judges the imprint when the file does not close it, and when the check is not the free one", async () => {
        const open = await run(true, "User-agent: *\nDisallow: /leistungen\n");
        const verified = await run(undefined, "User-agent: *\nDisallow: /impressum\n");

        // A row that is judged exists (so the absence of a reason is not the absence of every row).
        expect(imprintRows(open).filter(([, state]) => state !== "not-tested").length).toBeGreaterThan(0);
        expect(imprintRows(verified).filter(([, state]) => state !== "not-tested").length).toBeGreaterThan(0);
        expect(imprintRows(open).some(([, , reason]) => reason === "page-not-read")).toBe(false);
        expect(imprintRows(verified).some(([, , reason]) => reason === "page-not-read")).toBe(false);
    });
});

describe("the redirects of a page a check that follows robots.txt reads", () => {
    const redirect = (to: string, status = 301) => ({ headers: { location: to }, status });
    const LEGAL_LINKS = [
        ["/kontakt", "Kontakt"],
        ["/impressum", "Impressum"],
        ["/datenschutz", "Datenschutz"],
    ] as const;
    const closing = (rules: string): Routes => ({
        [`${BASE}/`]: page("Start", LEGAL_LINKS),
        [`${BASE}/datenschutz`]: page("Datenschutz", LEGAL_LINKS),
        [`${BASE}/de/impressum`]: page("Impressum", LEGAL_LINKS),
        [`${BASE}/impressum`]: redirect(`${BASE}/de/impressum`),
        [`${BASE}/kontakt`]: redirect(`${BASE}/kontakt/`),
        [`${BASE}/kontakt/`]: page("Kontakt", LEGAL_LINKS),
        [`${BASE}/robots.txt`]: robots(rules),
    });

    it("asks for no address a redirect leads to that the file of its host closes, and records the page as not read", async () => {
        const { calls, scan } = await pagesOf({ ...FULL_SCAN, respectRobots: true }, closing("User-agent: *\nDisallow: /kontakt/\n"));

        expect(calls).toContain(`GET ${BASE}/kontakt`);
        expect(calls).not.toContain(`GET ${BASE}/kontakt/`);
        expect(scan.notReached).toContain(`${BASE}/kontakt`);
        expect(scan.pages.map((entry) => entry.finalUrl)).not.toContain(`${BASE}/kontakt/`);
    });

    it("reads the same redirects when the check does not follow the file", async () => {
        const { calls } = await pagesOf(FULL_SCAN, closing("User-agent: *\nDisallow: /kontakt/\n"));

        expect(calls).toContain(`GET ${BASE}/kontakt/`);
    });

    it("does not call an imprint missing when its redirect leads to a path the file closes", async () => {
        const { transport, calls } = serve(closing("User-agent: *\nDisallow: /de/\n"));
        const result = await runSiteChecks(BASE, { fetch: { resolve, transport }, respectRobots: true, secret: undefined, tickets: {} });
        const rows = [...result.findings, ...result.notTested].filter((entry) => entry.ruleId.startsWith("legal-imprint"));

        expect(calls).not.toContain(`GET ${BASE}/de/impressum`);
        expect(result.findings.some((finding) => finding.ruleId === "legal-imprint-link-not-found")).toBe(false);
        expect(rows.some((entry) => entry.state === "not-tested" && entry.values.reason === "page-not-read")).toBe(true);
        expect(rows.filter((entry) => entry.state === "found")).toStrictEqual([]);
    });

    it("asks for the redirect target when its host's file allows it", async () => {
        const { calls } = await pagesOf({ ...FULL_SCAN, respectRobots: true }, closing("User-agent: *\nDisallow: /privat/\n"));

        expect(calls).toContain(`GET ${BASE}/de/impressum`);
    });
});

describe("a robots.txt that redirects", () => {
    const SHOP = "https://shop.example.test";
    const redirect = (to: string) => ({ headers: { location: to }, status: 301 });

    it("is followed to another host, where its rules are read", async () => {
        const { calls, transport } = serve({
            [`${SHOP}/`]: page("Shop"),
            [`${SHOP}/robots.txt`]: redirect(`${WWW}/robots.txt`),
            [`${WWW}/robots.txt`]: robots("User-agent: *\nDisallow: /\n"),
        });

        expect(await robotsGate(SHOP, { resolve, transport })).toStrictEqual({ kind: "blocked", reason: "disallowed" });
        expect(calls).toStrictEqual([`GET ${SHOP}/robots.txt`, `GET ${WWW}/robots.txt`]);
    });

    it("lets the check go on when the file it leads to allows it", async () => {
        const { transport } = serve({
            [`${SHOP}/`]: page("Shop"),
            [`${SHOP}/robots.txt`]: redirect(`${WWW}/robots.txt`),
            [`${WWW}/robots.txt`]: robots("User-agent: *\nDisallow: /privat\n"),
        });

        expect((await robotsGate(SHOP, { resolve, transport })).kind).toBe("open");
    });

    it("stays unreadable when the chain ends at an address that is not public, and is no site that does not answer", async () => {
        const { calls, transport } = serve({
            [`${SHOP}/robots.txt`]: redirect("https://intern.example.test/robots.txt"),
        });
        const resolver = async (host: string) => [{ address: host.startsWith("intern") ? "10.0.0.5" : "93.184.216.34", family: 4 }];

        expect(await robotsGate(SHOP, { resolve: resolver, transport })).toStrictEqual({ kind: "blocked", reason: "unreadable" });
        expect(calls).toStrictEqual([`GET ${SHOP}/robots.txt`]);
    });
});

describe("a robots.txt with more rules than the parser keeps", () => {
    /** A group for every program with 120 lines, the rule for the imprint on line 110. */
    const LONG = `User-agent: *\n${Array.from({ length: 119 }, (_value, index) => (index === 108 ? "Disallow: /impressum" : `Disallow: /gesperrt-${String(index)}`)).join("\n")}\n`;

    it("does not let the free check read a page whose rule comes after the hundredth", async () => {
        expect(LONG.split("\n").indexOf("Disallow: /impressum")).toBe(109);

        const strict = await pagesOf({ ...FULL_SCAN, respectRobots: true }, withRobots(LONG));
        const verified = await pagesOf(FULL_SCAN, withRobots(LONG));

        expect(strict.calls).not.toContain(`GET ${BASE}/impressum`);
        expect(verified.calls).toContain(`GET ${BASE}/impressum`);
    });

    it("blocks the free check when the rule that comes after the hundredth closes the start page", async () => {
        const closed = `User-agent: *\n${Array.from({ length: 119 }, (_value, index) => (index === 108 ? "Disallow: /$" : `Disallow: /gesperrt-${String(index)}`)).join("\n")}\n`;
        const { transport } = serve(withRobots(closed));

        expect(await robotsGate(BASE, { resolve, transport })).toStrictEqual({ kind: "blocked", reason: "disallowed" });
    });

    it("blocks a pattern longer than the parser keeps", async () => {
        const { transport } = serve(withRobots(`User-agent: *\nDisallow: /${"a".repeat(300)}$\nDisallow: /\n`));

        expect(await robotsGate(BASE, { resolve, transport })).toStrictEqual({ kind: "blocked", reason: "disallowed" });
    });
});

describe("a host that breaks off the connection", () => {
    it("is a start page that did not answer, as the link check reads it, and no robots.txt that cannot be read", async () => {
        const transport: Transport = async () => {
            throw Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
        };

        expect(await robotsGate(BASE, { resolve, transport })).toStrictEqual({ kind: "unreachable" });
    });
});

describe("the redirect checks of a closed probe", () => {
    it("make the redirect rule not tested, never clean", async () => {
        const { default: wwwVariantNoRedirect } = await import("@/lib/site-check/rules/technical/www-variant-no-redirect");
        const closed = await pagesOf(
            { ...FULL_SCAN, respectRobots: true },
            { ...withRobots(undefined), [`${WWW}/robots.txt`]: robots("User-agent: *\nDisallow: /\n"), [`${WWW}/`]: page("www") },
        );
        const results = wwwVariantNoRedirect.evaluate(closed.scan);

        expect(results.map((entry) => [entry.state, entry.values.reason])).toStrictEqual([["not-tested", "page-not-read"]]);
    });

    const probeNotes = (scan: Awaited<ReturnType<typeof scanSite>>) => (scan.incomplete ?? []).filter((entry) => entry.role === "probe");

    it("leave a host variant that is not there a variant that is not there: no name is no closed page", async () => {
        const { default: wwwVariantNoRedirect } = await import("@/lib/site-check/rules/technical/www-variant-no-redirect");
        const asked: string[] = [];
        const resolver = async (host: string) => {
            asked.push(host);

            return host.startsWith("www.") ? [] : [{ address: "93.184.216.34", family: 4 }];
        };
        const { transport } = serve(withRobots(undefined));
        const scan = await scanSite(BASE, { resolve: resolver, transport }, { ...FULL_SCAN, respectRobots: true });

        expect(asked).toContain("www.example.test");
        expect(scan.notReached).not.toContain(`${WWW}/`);
        expect(probeNotes(scan).map((entry) => entry.reason)).not.toContain("page-not-read");
        expect(wwwVariantNoRedirect.evaluate(scan).map((entry) => entry.values.reason)).not.toContain("page-not-read");
        // The verdict is the one of a scan without the flag.
        const verified = await scanSite(BASE, { resolve: resolver, transport: serve(withRobots(undefined)).transport }, FULL_SCAN);

        expect(wwwVariantNoRedirect.evaluate(scan)).toStrictEqual(wwwVariantNoRedirect.evaluate(verified));
    });

    it("leave a plain HTTP port that refuses a probe that found nothing, and read the start page as ever", async () => {
        const { default: httpNotRedirected } = await import("@/lib/site-check/rules/technical/http-not-redirected");
        const answering = serve(withRobots(undefined)).transport;
        const refusing: Transport = async (request) =>
            request.url.protocol === "http:" ? Promise.reject(Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" })) : answering(request);
        const scan = await scanSite(BASE, { resolve, transport: refusing }, { ...FULL_SCAN, respectRobots: true });
        const verified = await scanSite(BASE, { resolve, transport: refusing }, FULL_SCAN);

        expect(probeNotes(scan).map((entry) => entry.reason)).not.toContain("page-not-read");
        expect(scan.notReached).not.toContain("http://example.test/");
        expect(httpNotRedirected.evaluate(scan)).toStrictEqual(httpNotRedirected.evaluate(verified));
        expect(scan.pages.map((entry) => entry.role)).toContain("start");
    });

    it("read the file of a probe's host together with the start page, not before it", async () => {
        let release: () => void = () => undefined;
        const held = new Promise<void>((done) => {
            release = done;
        });
        const calls: string[] = [];
        const answering = serve(withRobots(undefined)).transport;
        // The file of the www host does not answer until the start page has been asked for the second time (the gate asked first, then the scan's load).
        const slow: Transport = async (request) => {
            calls.push(`${request.method} ${request.url.href}`);

            if (request.url.href === `${WWW}/robots.txt`) {
                await held;
            }

            return answering(request);
        };
        const running = scanSite(BASE, { resolve, transport: slow }, { ...FULL_SCAN, respectRobots: true });

        await vi.waitFor(() => {
            expect(calls.filter((call) => call === `GET ${BASE}/`)).toHaveLength(2);
        });
        expect(calls).toContain(`GET ${WWW}/robots.txt`);
        release();

        const scan = await running;

        expect(scan.pages.map((entry) => entry.role)).toContain("start");
    });

    it("leave the redirect rule as a scan without the flag has it when a probe's host drops the packets", async () => {
        const { default: wwwVariantNoRedirect } = await import("@/lib/site-check/rules/technical/www-variant-no-redirect");
        const answering = serve(withRobots(undefined)).transport;
        const dropping: Transport = async (request) =>
            request.url.hostname.startsWith("www.")
                ? new Promise((_resolve, reject) => {
                      request.signal.addEventListener("abort", () => {
                          reject(new Error("aborted"));
                      });
                  })
                : answering(request);
        const scan = await scanSite(BASE, { requestTimeoutMs: 60, resolve, transport: dropping }, { ...FULL_SCAN, respectRobots: true });
        const verified = await scanSite(BASE, { requestTimeoutMs: 60, resolve, transport: dropping }, FULL_SCAN);

        expect(wwwVariantNoRedirect.evaluate(scan).map((entry) => entry.state)).toStrictEqual(
            wwwVariantNoRedirect.evaluate(verified).map((entry) => entry.state),
        );
    });

    it("stay unread when the file of the probe's own host closes it, and the other probe is read", async () => {
        const { calls, scan } = await pagesOf(
            { ...FULL_SCAN, respectRobots: true },
            { ...withRobots(undefined), [`${WWW}/robots.txt`]: robots("User-agent: *\nDisallow: /\n"), [`${WWW}/`]: page("www") },
        );

        expect(calls).not.toContain(`GET ${WWW}/`);
        expect(probeNotes(scan)).toStrictEqual([{ reason: "page-not-read", role: "probe", url: `${WWW}/` }]);
        expect(calls).toContain("GET http://example.test/");
    });
});

describe("the user list of a WordPress site", () => {
    const WORDPRESS = `<html lang="de"><head><title>WP</title><meta name="generator" content="WordPress 6.5"></head><body><main><h1>WP</h1><p>Eine Seite mit genug Text für den Test.</p></main></body></html>`;

    it("is asked for only when the file of the host it is asked on allows it, not the file of the host the start page landed on", async () => {
        const routes: Routes = {
            [`${BASE}/`]: { headers: { location: `${WWW}/` }, status: 301 },
            [`${BASE}/robots.txt`]: robots("User-agent: *\nDisallow: /wp-json/\n"),
            [`${WWW}/`]: { body: WORDPRESS, headers: { "content-type": "text/html" } },
            [`${WWW}/robots.txt`]: robots("User-agent: *\nAllow: /\n"),
        };
        const strict = await pagesOf({ ...FULL_SCAN, respectRobots: true }, routes);
        const verified = await pagesOf(FULL_SCAN, routes);

        expect(strict.calls).not.toContain(`GET ${BASE}/wp-json/wp/v2/users`);
        expect(verified.calls).toContain(`GET ${BASE}/wp-json/wp/v2/users`);
    });

    it("is not tested when the file closes it, and is found by a check that does not follow the file", async () => {
        const { default: wordpressUsersPublic } = await import("@/lib/site-check/rules/technical/wordpress-users-public");
        const routes: Routes = {
            [`${BASE}/`]: { body: WORDPRESS, headers: { "content-type": "text/html" } },
            [`${BASE}/robots.txt`]: robots("User-agent: *\nDisallow: /wp-json/\n"),
            [`${BASE}/wp-json/wp/v2/users`]: { body: '[{"id":1,"slug":"admin"}]', headers: { "content-type": "application/json" } },
        };
        const strict = await pagesOf({ ...FULL_SCAN, respectRobots: true }, routes);
        const verified = await pagesOf(FULL_SCAN, routes);

        expect(strict.scan.incomplete).toStrictEqual(
            expect.arrayContaining([{ reason: "page-not-read", role: "wordpress-users", url: `${BASE}/wp-json/wp/v2/users` }]),
        );
        expect(wordpressUsersPublic.evaluate(strict.scan).map((entry) => [entry.state, entry.values.reason])).toStrictEqual([["not-tested", "page-not-read"]]);
        expect(wordpressUsersPublic.evaluate(verified.scan).map((entry) => entry.state)).toStrictEqual(["found"]);
    });
});

describe("what the gate read of robots.txt", () => {
    it("is what the later reads of the same check hold to, whatever the file answers the second time", async () => {
        let robotsReads = 0;
        const { transport } = serve((request) => {
            if (request.url.pathname === "/robots.txt") {
                robotsReads += 1;

                return robotsReads === 1 ? robots("User-agent: *\nDisallow: /leistungen\n") : { status: 503 };
            }

            return SITE[request.url.href];
        });
        const { withHostLedger } = await import("@/lib/site-check/host-ledger");
        const scan = await withHostLedger(async () => {
            await robotsGate(BASE, { resolve, transport });

            return scanSite(BASE, { resolve, transport }, { ...FULL_SCAN, respectRobots: true });
        });

        expect(scan.robots).toMatchObject({ kind: "rules" });
        expect(scan.pages.map((entry) => entry.finalUrl)).toContain(`${BASE}/datenschutz`);
        expect(scan.pages.map((entry) => entry.finalUrl)).not.toContain(`${BASE}/leistungen`);
        expect(scan.incomplete?.some((entry) => entry.role === "sitemap")).toBe(false);
    });
});

describe("a robots.txt whose redirect leads to a host that does not answer", () => {
    const SHOP = "https://shop.example.test";
    const GONE = "https://gone.example.test";
    const coded = (code: string) => Object.assign(new Error(code), { code });
    const redirect = { headers: { location: `${GONE}/robots.txt` }, status: 301 };
    const answering = serve({ [`${SHOP}/`]: page("Shop"), [`${SHOP}/robots.txt`]: redirect });

    it("is a file that cannot be read when the host it leads to has no name", async () => {
        const resolver = async (host: string) => (host.startsWith("gone") ? [] : [{ address: "93.184.216.34", family: 4 }]);

        expect(await robotsGate(SHOP, { resolve: resolver, transport: answering.transport })).toStrictEqual({ kind: "blocked", reason: "unreadable" });
    });

    it.each(["ECONNRESET", "ECONNREFUSED", "CERT_HAS_EXPIRED"])(
        "is a file that cannot be read when the connection to the host it leads to fails with %s",
        async (code) => {
            const { transport } = serve({ [`${SHOP}/robots.txt`]: redirect });
            const failing: Transport = async (request) => (request.url.hostname.startsWith("gone") ? Promise.reject(coded(code)) : transport(request));

            expect(await robotsGate(SHOP, { resolve, transport: failing })).toStrictEqual({ kind: "blocked", reason: "unreadable" });
        },
    );

    it("is a file that cannot be read when the chain does not end within the hops the fetcher allows", async () => {
        const { transport } = serve((request) => ({ headers: { location: `${SHOP}/robots.txt?${String(request.url.search.length + 1)}` }, status: 302 }));

        expect(await robotsGate(SHOP, { resolve, transport })).toStrictEqual({ kind: "blocked", reason: "unreadable" });
    });

    it.each([
        ["ECONNRESET", "reset"],
        ["ECONNREFUSED", "refused"],
        ["CERT_HAS_EXPIRED", "a certificate that is no good"],
    ])("stays a host that is not there when the host's own answer fails with %s (%s)", async (code) => {
        const transport: Transport = async () => Promise.reject(coded(code));

        expect(await robotsGate(SHOP, { resolve, transport })).toStrictEqual({ kind: "unreachable" });
    });
});

describe("the start page's own redirects when the scan reads it", () => {
    it("are held to the file: a redirect the page takes after the gate saw it answer is not followed into a closed path", async () => {
        let asked = 0;
        const { calls, transport } = serve((request) => {
            if (request.url.pathname === "/") {
                asked += 1;

                // The gate's request sees the page; the next one is sent elsewhere, as an A/B test or a random redirect does.
                return asked <= 1 ? SITE[`${BASE}/`] : { headers: { location: `${BASE}/privat/` }, status: 302 };
            }

            return request.url.pathname === "/robots.txt" ? robots("User-agent: *\nDisallow: /privat/\n") : SITE[request.url.href];
        });
        const scan = await scanSite(BASE, { resolve, transport }, { ...FULL_SCAN, respectRobots: true });

        expect(calls).not.toContain(`GET ${BASE}/privat/`);
        expect(scan.incomplete).toStrictEqual(expect.arrayContaining([{ reason: "page-not-read", role: "start", url: `${BASE}/` }]));
        expect(scan.robotsBlocked).toBe("disallowed");
    });

    it("says the file cannot be read when the redirect leads to a host whose robots.txt answers with an error", async () => {
        let asked = 0;
        const { transport } = serve((request) => {
            if (request.url.origin === BASE && request.url.pathname === "/") {
                asked += 1;

                return asked <= 1 ? SITE[`${BASE}/`] : { headers: { location: `${WWW}/` }, status: 302 };
            }

            return request.url.origin === WWW && request.url.pathname === "/robots.txt" ? { status: 503 } : SITE[request.url.href];
        });
        const scan = await scanSite(BASE, { resolve, transport }, { ...FULL_SCAN, respectRobots: true });

        expect(scan.robotsBlocked).toBe("unreadable");
    });

    /** The landing finds the page answering; the load that follows is sent on to `to`, as an A/B test or a random redirect does. */
    const redirectingAfterLanding = (to: string, files: (request: TransportRequest) => Route | undefined): Transport => {
        let asked = 0;
        const { transport } = serve((request) => {
            if (request.url.origin === BASE && request.url.pathname === "/") {
                asked += 1;

                return asked <= 1 ? SITE[`${BASE}/`] : { headers: { location: to }, status: 302 };
            }

            return files(request);
        });

        return transport;
    };

    it("stays a start page that did not answer when the redirect's host robots.txt is cut off by the deadline", async () => {
        const hang = async (request: { signal: AbortSignal }) =>
            new Promise<never>((_resolve, reject) => {
                request.signal.addEventListener("abort", () => {
                    reject(new Error("aborted"));
                });
            });
        const answering = redirectingAfterLanding(`${WWW}/`, (request) =>
            request.url.origin === BASE ? (request.url.pathname === "/robots.txt" ? undefined : SITE[request.url.href]) : undefined,
        );
        const transport: Transport = async (request) =>
            request.url.origin === WWW && request.url.pathname === "/robots.txt" ? hang(request) : answering(request);
        // No probe of the other host: its robots.txt is asked for first by the redirect of the start page, the case under test.
        const scan = await scanSite(BASE, { deadlineMs: 300, resolve, transport }, { ...FULL_SCAN, hostProbes: false, respectRobots: true });

        expect(scan.robotsBlocked).toBeUndefined();
        expect(scan.incomplete).toStrictEqual(expect.arrayContaining([expect.objectContaining({ role: "start" })]));
    });

    it.each([
        ["a port other than the default", `${WWW}:8443/`],
        ["a private address", "http://10.0.0.1/"],
    ])("stays a start page that did not answer when the redirect leads to %s", async (_name, target) => {
        const transport = redirectingAfterLanding(target, (request) => SITE[request.url.href]);
        const scan = await scanSite(BASE, { resolve, transport }, { ...FULL_SCAN, respectRobots: true });

        expect(scan.robotsBlocked).toBeUndefined();
    });

    it("stays a start page that did not answer when the redirect leads to a name of the site that points to a private address", async () => {
        const transport = redirectingAfterLanding("https://intranet.example.test/", (request) => SITE[request.url.href]);
        const resolver = async (host: string) =>
            host.startsWith("intranet") ? [{ address: "10.0.0.5", family: 4 }] : [{ address: "93.184.216.34", family: 4 }];
        const scan = await scanSite(BASE, { resolve: resolver, transport }, { ...FULL_SCAN, respectRobots: true });

        expect(scan.robotsBlocked).toBeUndefined();
    });

    it("reads nothing more once the start page is refused: no sitemap, no navigation page, no sample", async () => {
        const transport = redirectingAfterLanding(`${BASE}/privat/`, (request) =>
            request.url.pathname === "/robots.txt" ? robots("User-agent: *\nDisallow: /privat/\n") : SITE[request.url.href],
        );
        const calls: string[] = [];
        const recording: Transport = async (request) => {
            calls.push(`${request.method} ${request.url.href}`);

            return transport(request);
        };
        const scan = await scanSite(BASE, { resolve, transport: recording }, { ...FULL_SCAN, respectRobots: true, sample: { budget: 5, rotation: [] } });

        expect(scan.robotsBlocked).toBe("disallowed");
        expect(scan.pages).toStrictEqual([]);
        expect(scan.inventory).toBeUndefined();
        expect(calls.filter((call) => /\/(impressum|datenschutz|leistungen|sitemap)/.test(call))).toStrictEqual([]);
    });

    it("leaves a scan without the flag as it was", async () => {
        let asked = 0;
        const { transport } = serve((request) => {
            if (request.url.pathname === "/") {
                asked += 1;

                return asked <= 1 ? SITE[`${BASE}/`] : { headers: { location: `${BASE}/privat/` }, status: 302 };
            }

            return request.url.pathname === "/robots.txt" ? robots("User-agent: *\nDisallow: /privat/\n") : SITE[request.url.href];
        });
        const calls: string[] = [];
        const recording: Transport = async (request) => {
            calls.push(`${request.method} ${request.url.href}`);

            return transport(request);
        };
        const scan = await scanSite(BASE, { resolve, transport: recording }, FULL_SCAN);

        expect(scan.robotsBlocked).toBeUndefined();
        // The redirect was taken and its target was asked for: the file's closing it did not hold the scan back.
        expect(calls).toContain(`GET ${BASE}/privat/`);
    });
});

describe("a robots.txt that a deadline cut off", () => {
    const cutOff = (): Transport => async (request) =>
        new Promise((_resolve, reject) => {
            request.signal.addEventListener("abort", () => {
                reject(new Error("aborted"));
            });
        });

    const asked = async (transport: Transport, deadlineMs?: number) => {
        const fetcher = createFetcher({ ...(deadlineMs !== undefined && { deadlineMs }), resolve, transport });

        try {
            return await createRobotsBook(fetcher).allows(`${BASE}/leistungen`);
        } finally {
            fetcher.dispose();
        }
    };

    it("is read again by a later step of the check, which has a deadline of its own", async () => {
        const open = serve(withRobots("User-agent: *\nDisallow: /privat\n"));

        await withHostLedger(async () => {
            // The first reader's deadline passes before the file answers: nothing is read on that host by that reader...
            expect(await asked(cutOff(), 20)).toBe(false);
            // ...but no answer of the site was kept, so the next reader gets one.
            expect(await asked(open.transport)).toBe(true);
        });
    });

    it("still holds a later step to the answer the site gave: a server error is kept for the whole check", async () => {
        const open = serve(withRobots("User-agent: *\nDisallow: /privat\n"));
        const failing = serve({ [`${BASE}/robots.txt`]: { status: 503 } });

        await withHostLedger(async () => {
            expect(await asked(failing.transport)).toBe(false);
            expect(await asked(open.transport)).toBe(false);
        });
    });
});

describe("a named sitemap whose redirect leads into a closed path", () => {
    const named = (extra: Routes = {}): Routes => ({
        ...SITE,
        [`${BASE}/robots.txt`]: robots(`User-agent: *\nDisallow: /privat/\nSitemap: ${BASE}/sitemap.xml\n`),
        [`${BASE}/sitemap.xml`]: { headers: { location: `${BASE}/privat/sitemap.xml` }, status: 301 },
        [`${BASE}/privat/sitemap.xml`]: { body: `<urlset><url><loc>${BASE}/leistungen</loc></url></urlset>`, headers: { "content-type": "application/xml" } },
        ...(typeof extra === "function" ? {} : extra),
    });

    it("is not asked for, and is not read: the sitemap is not tested, never missing", async () => {
        const { calls, scan } = await pagesOf({ ...FULL_SCAN, respectRobots: true }, named());

        expect(calls).not.toContain(`GET ${BASE}/privat/sitemap.xml`);
        expect(scan.incomplete).toStrictEqual(expect.arrayContaining([{ reason: "page-not-read", role: "sitemap", url: `${BASE}/sitemap.xml` }]));
        expect(scan.sitemapUrls ?? []).toStrictEqual([]);
    });

    it("leaves out a file the index names under a closed path, and records it as not read; a verified scan reads it", async () => {
        const routes = (): Routes => ({
            ...SITE,
            [`${BASE}/robots.txt`]: robots(`User-agent: *\nDisallow: /privat/\nSitemap: ${BASE}/sitemap.xml\n`),
            [`${BASE}/sitemap.xml`]: {
                body: `<sitemapindex><sitemap><loc>${BASE}/privat/child.xml</loc></sitemap></sitemapindex>`,
                headers: { "content-type": "application/xml" },
            },
            [`${BASE}/privat/child.xml`]: { body: `<urlset><url><loc>${BASE}/leistungen</loc></url></urlset>`, headers: { "content-type": "application/xml" } },
        });
        const strict = await pagesOf({ ...FULL_SCAN, respectRobots: true }, routes());
        const verified = await pagesOf(FULL_SCAN, routes());

        expect(strict.calls).not.toContain(`GET ${BASE}/privat/child.xml`);
        expect(strict.scan.incomplete).toStrictEqual(expect.arrayContaining([{ reason: "page-not-read", role: "sitemap", url: `${BASE}/privat/child.xml` }]));
        expect(verified.calls).toContain(`GET ${BASE}/privat/child.xml`);
        expect(verified.scan.sitemapUrls).toStrictEqual([`${BASE}/leistungen`]);
    });

    it("is followed when the check does not follow the file", async () => {
        const { calls, scan } = await pagesOf(FULL_SCAN, named());

        expect(calls).toContain(`GET ${BASE}/privat/sitemap.xml`);
        expect(scan.sitemapUrls).toStrictEqual([`${BASE}/leistungen`]);
    });
});
