import { afterEach, describe, expect, it, vi } from "vitest";

import { FIXTURE_SITES } from "@/lib/site-check/reference/fixture-sites";
import type { RootSite } from "@/lib/site-check/reference/root-site";
import { startRootSite } from "@/lib/site-check/reference/root-site";

/** Keeps the time and deadline sites honest without a browser: what each says, and that the quick ones answer what their line says. */

const siteOf = (name: string) => {
    const site = FIXTURE_SITES.find((entry) => entry.name === name);

    if (site === undefined) {
        throw new Error(`The site ${name} is gone.`);
    }

    return site;
};

describe("the time and deadline sites", () => {
    const started: RootSite[] = [];
    const serve = async (name: string): Promise<RootSite> => {
        const server = await startRootSite(siteOf(name).handler);

        started.push(server);

        return server;
    };

    afterEach(async () => {
        await Promise.all(started.splice(0).map(async (server) => server.close()));
    });

    it("have unique names, a line that says what is right, and checks with a name", () => {
        expect(new Set(FIXTURE_SITES.map(({ name }) => name)).size).toBe(FIXTURE_SITES.length);

        for (const site of FIXTURE_SITES) {
            expect(site.expectation.length, site.name).toBeGreaterThan(20);
            expect(site.description.length, site.name).toBeGreaterThan(20);
            expect(site.checks.length, site.name).toBeGreaterThan(0);
            expect(new Set(site.checks.map(({ name }) => name)).size, site.name).toBe(site.checks.length);
        }
    });

    it("name a reason for every check the engine does not meet", () => {
        for (const check of FIXTURE_SITES.flatMap(({ checks }) => checks)) {
            expect(check.unmet === undefined || check.unmet.length > 20, check.name).toBe(true);
        }
    });

    it("tell the engine about the site and a second origin on its port, and nothing else", async () => {
        const { origin, policy } = await serve("rate-limited-429");
        const port = new URL(origin).port;

        expect(policy).toStrictEqual([`127.0.0.1:${port}`, `cdn.tracker-example.localhost:${port}`]);
    });

    it("answers a rate limit with 429 and Retry-After, on every page", async () => {
        const { origin } = await serve("rate-limited-429");

        for (const path of ["/", "/robots.txt", "/impressum"]) {
            // eslint-disable-next-line no-await-in-loop -- three requests to a local server
            const response = await fetch(`${origin}${path}`);

            expect(response.status, path).toBe(429);
            expect(response.headers.get("retry-after"), path).toBe("120");
        }
    });

    it("answers with the page of a challenge, with the header some networks send", async () => {
        const { origin } = await serve("challenge-page");
        const response = await fetch(origin);

        expect(response.status).toBe(403);
        expect(response.headers.get("cf-mitigated")).toBe("challenge");
        expect(await response.text()).toContain("Just a moment");
    });

    it("sends the start page round in a loop that never ends", async () => {
        const { origin } = await serve("redirect-loop");
        const first = await fetch(origin, { redirect: "manual" });
        const second = await fetch(first.headers.get("location") ?? "", { redirect: "manual" });

        expect([first.status, second.status]).toStrictEqual([302, 302]);
        expect(second.headers.get("location")).toBe(`${origin}/`);
    });

    it("lists sixty pages in the page list and links twelve from the start page", async () => {
        const { origin } = await serve("every-page-slow");
        const sitemap = await (await fetch(`${origin}/sitemap.xml`)).text();
        const start = await (await fetch(origin)).text();

        expect(sitemap.match(/<loc>/gu)).toHaveLength(60);
        expect(start.match(/href="\/seite-\d+"/gu)).toHaveLength(12);
        expect(start).toContain('href="/impressum"');
        expect(start).toContain('href="/datenschutz"');
    });

    it("lets go of a request that never gets an answer when the site is closed", async () => {
        const server = await startRootSite(siteOf("consent-script-hangs").handler);
        const hanging = fetch(`${server.origin}/cmp/cookiebot.js`).catch(() => "closed");

        // The request has to reach the server before it is closed.
        await vi.waitFor(() => {
            expect(server.requests().get("/cmp/cookiebot.js")).toBe(1);
        });
        await server.close();

        expect(await hanging).toBe("closed");
    });
});
