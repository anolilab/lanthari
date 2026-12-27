import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as alerts from "../../lunora/alerts";
import * as inventory from "../../lunora/inventory";
import type { LinkRow } from "../../lunora/lib/link-list";
import { linkRotationFor, MAX_NEW_LINKS, pickWindow, planLinkOps } from "../../lunora/lib/link-list";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { report } from "../support/report";

/*
 * Going through the links of a website in turn: the addresses its pages link to are kept in a list, every check asks for the ones never
 * asked first and then the ones asked longest ago within the engine's budget, and a broken one is carried to every check, so a finding
 * about it stays until it is asked again. The engine here is a fake that keeps its side of the contract: it asks the window, then
 * addresses of the pages that the service does not know, up to 200 on the site, and reports what it asked and every target it found.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const HOST = "kunde.example.de";
const url = (path: string): string => `https://${HOST}${path}`;
const START = url("/");

interface KnownLink {
    broken?: { problem: string; status?: number };
    pages: string[];
    url: string;
}

interface Request {
    links?: { isKnownCut: boolean; known: KnownLink[]; window: string[] };
}

const world = {
    /** The links of the start page, in order. */
    links: [] as string[],
    requests: [] as Request[],
    /** The start page is read: false when the check read other pages only, so it names no target and drops none. */
    isPageRead: true,
    /** The status each address answers with; 200 when not listed. */
    status: new Map<string, number>(),
};

const tokens = new Map<string, string>();

const answer = (links: Request["links"]) => {
    // Addresses are told apart by their exact spelling, as the engine does.
    const known = new Set((links?.known ?? []).map((entry) => entry.url));
    const asked = [...(links?.window ?? []), ...world.links.filter((link) => !known.has(link))].slice(0, 200);
    const wanted = new Set(world.links);
    const dropped = world.isPageRead ? (links?.known ?? []).filter((entry) => entry.pages.includes(START) && !wanted.has(entry.url)).map((entry) => ({ page: START, url: entry.url })) : [];

    return {
        inventory: { attempted: [START], judged: [START], read: [START], source: "sitemap", truncated: false, urls: [{ section: "/", url: START }] },
        links: {
            asked: asked.map((address) => {
                const status = world.status.get(address) ?? 200;

                return { isInternal: true, ...(status === 404 ? { problem: "status", state: "broken", status } : { state: "ok" }), url: address };
            }),
            dropped,
            found: world.isPageRead ? [{ page: START, targets: world.links }] : [],
            isFoundCut: false,
        },
        ms: 5,
        report: report(),
    };
};

const network = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target = new URL(String(input));

    if (target.hostname === "engine.test") {
        // The accessibility batches of the Pro plan are no check of the links: this engine scans none.
        if (target.pathname === "/accessibility") {
            return Response.json({ error: "browser_unavailable" });
        }

        const body = JSON.parse(String(init?.body)) as Request;

        world.requests.push(body);

        return Response.json(answer(body.links));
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
            "runs:eraseSiteRuns": runs.eraseSiteRuns,
            "runs:execute": runs.execute,
            "runs:fail": runs.fail,
            "runs:finish": runs.finish,
            "runs:runTarget": runs.runTarget,
            "runs:scheduled": runs.scheduled,
            "sites:recordVerification": sites.recordVerification,
            "sites:reserveCheck": sites.reserveCheck,
            "sites:verificationTarget": sites.verificationTarget,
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
    world.links = [];
    world.requests = [];
    world.status = new Map();
    world.isPageRead = true;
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

/** A verified site on the Agency plan whose first check has run. */
const siteOn = async () => {
    const t = (current = harness());

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

    const siteId = await t.mutation(sites.create, { address: HOST, cadence: "weekly", language: "de" });

    tokens.set(HOST, (await t.query(sites.get, { siteId })).site.verification.token);
    await t.action(verification.check, { siteId });
    await settle(t);

    return { siteId, t };
};

const nextRun = async (t: Harness): Promise<void> => {
    vi.setSystemTime(Date.now() + 8 * 24 * 3_600_000);
    await t.scheduler.advance(8 * 24 * 3_600_000);
    await settle(t);
};

const rowsOf = async (t: Harness) => t.run((ctx) => ctx.db.query("site_links").collect());

const spread = (count: number): string[] => Array.from({ length: count }, (_unused, index) => url(`/seite-${String(index)}`));

describe("the link list across checks", () => {
    it("covers a site with 600 links in three checks, 200 on the site each time, and takes them in 500 at a time", async () => {
        world.links = spread(600);

        const { t } = await siteOn();

        // The first check knows nothing: it asks for the first 200 of the page, and the list takes in 500 of the 600 it found.
        expect(world.requests[0]?.links).toStrictEqual({ isKnownCut: false, known: [], window: [] });
        expect(await rowsOf(t)).toHaveLength(MAX_NEW_LINKS);
        expect((await rowsOf(t)).filter((row) => row.lastCheckedAt > 0)).toHaveLength(200);

        await nextRun(t);
        await nextRun(t);

        const rows = await rowsOf(t);

        expect(rows).toHaveLength(600);
        expect(rows.every((row) => row.lastCheckedAt > 0)).toBe(true);
        // Each check asked for 200 the ones before had not, not the same 200 again.
        expect(world.requests.map((request) => request.links?.window.length)).toStrictEqual([0, 200, 200]);
        expect(new Set(world.requests.flatMap((request) => request.links?.window ?? [])).size).toBe(400);
        expect((await t.query(sites.get, { siteId: rows[0]?.siteId as never })).site).toBeDefined();
    });

    it("sends a broken address to every check, also when it is not the one asked longest ago, and keeps it broken", async () => {
        world.links = spread(600);
        world.status.set(world.links[3] ?? "", 404);

        const { t } = await siteOn();

        await nextRun(t);
        await nextRun(t);

        const broken = world.links[3] ?? "";

        for (const request of world.requests.slice(1)) {
            expect(request.links?.known.find((entry) => entry.url === broken)).toMatchObject({ broken: { problem: "status", status: 404 }, pages: [START] });
        }

        // It was asked once and not again, yet nothing closed it.
        expect(world.requests.slice(1).some((request) => request.links?.window.includes(broken))).toBe(false);
        expect((await rowsOf(t)).find((row) => row.url === broken)).toMatchObject({ broken: { problem: "status", status: 404 }, state: "broken" });
    });

    it("clears what was wrong with an address when it is asked again and works, and stops sending it as broken", async () => {
        world.links = spread(30);

        const broken = world.links[2] ?? "";

        world.status.set(broken, 404);

        const { t } = await siteOn();

        expect((await rowsOf(t)).find((entry) => entry.url === broken)).toMatchObject({ state: "broken" });

        world.status.delete(broken);
        await nextRun(t);

        const fixed = (await rowsOf(t)).find((entry) => entry.url === broken);

        expect(fixed?.state).toBe("ok");
        expect(fixed?.broken ?? null).toBeNull();
        expect(world.requests[1]?.links?.known.find((entry) => entry.url === broken)).toMatchObject({ broken: { problem: "status", status: 404 } });

        await nextRun(t);

        expect(world.requests[2]?.links?.known.find((entry) => entry.url === broken)).not.toHaveProperty("broken");
    });

    it("learns again a row kept under the key of the old rule, which tells scheme and www apart now, and drops the old one", async () => {
        const { siteId, t } = await siteOn();

        await t.run(async (ctx) => {
            await ctx.db.insert("site_links", { broken: { problem: "refused" }, firstSeenAt: 1, host: "partner.test", key: "partner.test/x", lastAttemptedAt: 5, lastCheckedAt: 5, organizationId: ORG, pages: [START], scope: "external", siteId, state: "broken", url: "http://partner.test/x" });
            await ctx.db.patch("sites", siteId, { linkCount: 1 });
        });
        world.links = ["https://www.partner.test/x"];
        await nextRun(t);

        const rows = await rowsOf(t);

        expect(rows.map((entry) => [entry.url, entry.state])).toStrictEqual([["https://www.partner.test/x", "ok"]]);
        expect(await t.run((ctx) => ctx.db.get("sites", siteId))).toMatchObject({ linkCount: 1 });
    });

    it("keeps a row learned again from an old one when the page that linked to it is not read in the checks that ask for it", async () => {
        const { siteId, t } = await siteOn();

        await t.run(async (ctx) => {
            await ctx.db.insert("site_links", { broken: { problem: "refused" }, firstSeenAt: 1, host: "partner.test", key: "partner.test/x", lastAttemptedAt: 5, lastCheckedAt: 5, organizationId: ORG, pages: [START], scope: "external", siteId, state: "broken", url: "http://partner.test/x" });
            await ctx.db.patch("sites", siteId, { linkCount: 1 });
        });
        world.isPageRead = false;
        world.status.set("http://partner.test/x", 404);
        await nextRun(t);
        await nextRun(t);

        const rows = await rowsOf(t);

        expect(rows.map((entry) => [entry.url, entry.state, entry.pages])).toStrictEqual([["http://partner.test/x", "broken", [START]]]);
        expect(world.requests[2]?.links?.known.map((entry) => entry.url)).toContain("http://partner.test/x");
    });

    it("drops an address the page no longer links to, and only that one, and counts the rows", async () => {
        world.links = spread(30);

        const { siteId, t } = await siteOn();

        // 30 addresses fit in a window, so the next check asks for all of them and learns which ones the page lost.
        world.links = world.links.slice(0, 25);
        await nextRun(t);

        const rows = await rowsOf(t);

        expect(rows).toHaveLength(25);
        expect(rows.map((row) => row.url).sort((a, b) => a.localeCompare(b, "en"))).toStrictEqual([...world.links].sort((a, b) => a.localeCompare(b, "en")));
        expect((await t.query(sites.get, { siteId })).site).toBeDefined();
        expect(await t.run((ctx) => ctx.db.get("sites", siteId))).toMatchObject({ linkCount: 25 });
    });

    it("deletes the list with the site", async () => {
        world.links = spread(40);

        const { siteId, t } = await siteOn();

        expect(await rowsOf(t)).toHaveLength(40);
        await t.mutation(sites.remove, { siteId });
        await settle(t);

        expect(await rowsOf(t)).toHaveLength(0);
    });
});

const row = (key: string, extra: Partial<LinkRow> = {}): LinkRow => {
    return {
        _creationTime: 0,
        _id: `id-${key}` as LinkRow["_id"],
        firstSeenAt: 1,
        host: new URL(`https://${key}`).hostname,
        key: `https://${key}`,
        lastAttemptedAt: 0,
        lastCheckedAt: 0,
        organizationId: ORG,
        pages: [START],
        scope: "external",
        siteId: "site" as LinkRow["siteId"],
        state: "new",
        url: `https://${key}`,
        ...extra,
    };
};

describe("what is sent for the broken addresses", () => {
    const seed = async (count: number, extra: (index: number) => { url?: string } = () => ({})) => {
        const { siteId, t } = await siteOn();

        await t.run(async (ctx) => {
            for (let index = 0; index < count; index += 1) {
                const url = extra(index).url ?? `https://far${String(index)}.test/`;

                await ctx.db.insert("site_links", { broken: { problem: "status", status: 404 }, firstSeenAt: 1, host: `far${String(index)}.test`, key: url, lastAttemptedAt: 10 + index, lastCheckedAt: 10, organizationId: ORG, pages: [START], scope: "external", siteId, state: "broken", url });
            }
        });

        return { siteId, t };
    };

    it("says the list is cut when more than 800 addresses are broken, and sends 800", async () => {
        const { siteId, t } = await seed(801);
        const rotation = await t.run((ctx) => linkRotationFor(ctx, siteId));

        expect(rotation.isKnownCut).toBe(true);
        expect(rotation.known).toHaveLength(800);
    });

    it("sends all of them, and says the list is whole, when 800 are broken", async () => {
        const { siteId, t } = await seed(800);
        const rotation = await t.run((ctx) => linkRotationFor(ctx, siteId));

        expect(rotation.isKnownCut).toBe(false);
        expect(rotation.known).toHaveLength(800);
    });

    it("says the list is cut when a broken address is too long for the engine to take, instead of leaving it out in silence", async () => {
        const { siteId, t } = await seed(3, (index) => (index === 1 ? { url: `https://far.test/${"a".repeat(1100)}` } : {}));
        const rotation = await t.run((ctx) => linkRotationFor(ctx, siteId));

        expect(rotation.isKnownCut).toBe(true);
        expect(rotation.known).toHaveLength(2);
    });
});

describe("the window", () => {
    it("takes at most 3 addresses of one other host, 100 on other sites and 200 on the site, in the order of the rows", () => {
        const crowded = Array.from({ length: 10 }, (_unused, index) => row(`dicht.example/${String(index)}`));
        const spreadOut = Array.from({ length: 130 }, (_unused, index) => row(`h${String(index)}.example/`));
        const internal = Array.from({ length: 230 }, (_unused, index) => row(`${HOST}/${String(index)}`, { scope: "internal" }));
        const window = pickWindow(internal, [...crowded, ...spreadOut]);

        expect(window.filter((entry) => entry.scope === "internal")).toHaveLength(200);
        expect(window.filter((entry) => entry.host === "dicht.example")).toHaveLength(3);
        expect(window.filter((entry) => entry.scope === "external")).toHaveLength(100);
        expect(window.find((entry) => entry.host === "dicht.example")?.key).toBe("https://dicht.example/0");
    });

    it("counts www.h and h as one host for the cap of three", () => {
        const rows = [row("h.example/1"), row("www.h.example/2", { host: "www.h.example" }), row("h.example/3"), row("www.h.example/4", { host: "www.h.example" }), row("h.example/5")];

        expect(pickWindow([], rows)).toHaveLength(3);
    });

    it("leaves out an address the engine would refuse for its length", () => {
        expect(pickWindow([row(`${HOST}/${"a".repeat(1100)}`, { scope: "internal", url: `https://${HOST}/${"a".repeat(1100)}` })], [])).toStrictEqual([]);
    });
});

describe("what a check's report does to the list", () => {
    const input = (existing: LinkRow[], reportOf: Parameters<typeof planLinkOps>[0]["report"], rows = existing.length, legacy: LinkRow[] = []) =>
        planLinkOps({ existing: new Map(existing.map((entry) => [entry.key, entry])), legacy, now: 1000, organizationId: ORG, report: reportOf, rows, siteHost: HOST, siteId: "site" as LinkRow["siteId"] });
    const empty = { asked: [], dropped: [], found: [], isFoundCut: false };

    it("marks an address that was asked as attempted, and as checked with what it is when the answer says something", () => {
        const ok = row(`${HOST}/ok`, { scope: "internal" });
        const bad = row(`${HOST}/bad`, { scope: "internal" });
        const ops = input([ok, bad], {
            ...empty,
            asked: [
                { isInternal: true, state: "ok", url: `https://${HOST}/ok` },
                { isInternal: true, problem: "status", state: "broken", status: 404, url: `https://${HOST}/bad` },
            ],
        });

        expect(ops.patches).toStrictEqual([
            { id: ok._id, set: { lastAttemptedAt: 1000, lastCheckedAt: 1000, state: "ok" } },
            { id: bad._id, set: { broken: { problem: "status", status: 404 }, lastAttemptedAt: 1000, lastCheckedAt: 1000, state: "broken" } },
        ]);
    });

    it("moves an address excluded by robots.txt to the back of the rotation without calling it checked, and leaves an unanswered one as it was", () => {
        const robots = row(`${HOST}/privat`, { scope: "internal" });
        const late = row(`${HOST}/spaet`, { scope: "internal" });
        const ops = input([robots, late], { ...empty, asked: [{ isInternal: true, state: "excluded", url: `https://${HOST}/privat` }, { isInternal: true, state: "unanswered", url: `https://${HOST}/spaet` }] });

        expect(ops.patches).toStrictEqual([{ id: robots._id, set: { lastAttemptedAt: 1000 } }]);
    });

    it("keeps a broken address broken when it answers 403, and does not write a row that did not change", () => {
        const bad = row(`${HOST}/bad`, { broken: { problem: "status", status: 404 }, lastAttemptedAt: 1000, lastCheckedAt: 1000, scope: "internal", state: "broken" });
        const ops = input([bad], { ...empty, asked: [{ isInternal: true, state: "unclear", url: `https://${HOST}/bad` }] });

        expect(ops.patches).toStrictEqual([]);
    });

    it("adds a found address with its page, at most 500 at a time and never past the cap of the site, and adds a page to a known one", () => {
        const known = row(`${HOST}/alt`, { pages: ["https://x.test/a"], scope: "internal" });
        const found = Array.from({ length: 600 }, (_unused, index) => `https://${HOST}/n${String(index)}`);
        const ops = input([known], { ...empty, found: [{ page: START, targets: [`https://${HOST}/alt`, ...found] }] });

        expect(ops.inserts).toHaveLength(500);
        expect(ops.inserts[0]).toMatchObject({ lastAttemptedAt: 0, pages: [START], scope: "internal", state: "new" });
        expect(ops.patches).toStrictEqual([{ id: known._id, set: { pages: ["https://x.test/a", START] } }]);
        expect(input([], { ...empty, found: [{ page: START, targets: found }] }, 4900).inserts).toHaveLength(100);
        expect(input([], { ...empty, found: [{ page: START, targets: found }] }, 5000).inserts).toHaveLength(0);
    });

    it("gives the addresses a check asked for their rows before the other found ones, when the cap leaves room for 500 only", () => {
        const found = Array.from({ length: 600 }, (_unused, index) => `https://${HOST}/n${String(index)}`);
        const last = found.at(-1) ?? "";
        const ops = input([], { ...empty, asked: [{ isInternal: true, state: "ok", url: last }], found: [{ page: START, targets: found }] });

        expect(ops.inserts).toHaveLength(500);
        expect(ops.inserts.find((entry) => entry.url === last)).toMatchObject({ lastCheckedAt: 1000, state: "ok" });
    });

    it("lets a page that was read again take the place of one it dropped, so the row stays", () => {
        const two = row(`${HOST}/zwei`, { pages: [START], scope: "internal" });
        const ops = input([two], { ...empty, dropped: [{ page: START, url: `https://${HOST}/zwei` }], found: [{ page: START, targets: [`https://${HOST}/zwei`] }] });

        expect(ops.deletes).toStrictEqual([]);
    });

    it("deletes a row kept under the key of the old rule and adds the address under its exact spelling", () => {
        const old = row("partner.test/x", { broken: { problem: "refused" }, key: "partner.test/x", state: "broken", url: "http://partner.test/x" });
        const ops = input([], { ...empty, asked: [{ isInternal: false, state: "ok", url: "https://www.partner.test/x" }], found: [{ page: START, targets: ["https://www.partner.test/x"] }] }, 1, [old]);

        expect(ops.deletes).toStrictEqual([old._id]);
        expect(ops.inserts).toHaveLength(1);
        expect(ops.inserts[0]).toMatchObject({ key: "https://www.partner.test/x", lastCheckedAt: 1000, state: "ok", url: "https://www.partner.test/x" });
    });

    it("adds an address that was asked and found broken even when the site's list is full or the engine named no page that links to it", () => {
        const bad = { isInternal: false, pages: [START], problem: "status", state: "broken", status: 404, url: "https://far.test/gone" } as const;

        expect(input([], { ...empty, asked: [bad] }, 5000).inserts).toMatchObject([{ broken: { problem: "status", status: 404 }, pages: [START], state: "broken", url: "https://far.test/gone" }]);
        expect(input([], { ...empty, asked: [{ ...bad, state: "ok" }] }, 5000).inserts).toHaveLength(0);
        expect(input([], { ...empty, asked: [{ ...bad, pages: [] }] }, 0).inserts).toHaveLength(1);
    });

    it("keeps a ceiling on the rows added past the caps: at most 300 for one check and never past 1,000 over the cap of the site", () => {
        const many = Array.from({ length: 400 }, (_unused, index) => ({ isInternal: false, pages: [START], problem: "status", requests: 1, state: "broken", status: 404, url: `https://far.test/${String(index)}` }) as const);

        expect(input([], { ...empty, asked: many }, 5000).inserts).toHaveLength(300);
        expect(input([], { ...empty, asked: many }, 5800).inserts).toHaveLength(200);
        expect(input([], { ...empty, asked: many }, 6000).inserts).toHaveLength(0);
    });

    it("keeps a row whose pages are empty when no report dropped them, and learns a row again with the pages of the old one", () => {
        const empty0 = row(`${HOST}/leer`, { pages: [], scope: "internal" });
        const old = row("partner.test/x", { key: "partner.test/x", pages: [START], state: "broken", url: "http://partner.test/x" });
        const bad = { isInternal: false, pages: [], problem: "status", requests: 1, state: "broken", status: 404, url: "http://partner.test/x" } as const;

        expect(input([empty0], { ...empty, asked: [{ isInternal: true, requests: 1, pages: [], state: "ok", url: `https://${HOST}/leer` }] }).deletes).toStrictEqual([]);
        expect(input([], { ...empty, asked: [bad] }, 1, [old]).inserts).toMatchObject([{ pages: [START], state: "broken", url: "http://partner.test/x" }]);
    });

    it("counts an address that used a request but got no answer as attempted, so a link the host's cap cuts does not stay at the head of the rotation", () => {
        const used = row(`${HOST}/benutzt`, { scope: "internal" });
        const unused = row(`${HOST}/frei`, { scope: "internal" });
        const ops = input([used, unused], {
            ...empty,
            asked: [
                { isInternal: true, requests: 1, state: "unanswered", url: `https://${HOST}/benutzt` },
                { isInternal: true, requests: 0, state: "unanswered", url: `https://${HOST}/frei` },
            ],
        });

        expect(ops.patches).toStrictEqual([{ id: used._id, set: { lastAttemptedAt: 1000 } }]);
    });

    it("takes a page off an address it no longer links to, and deletes the row when no page is left", () => {
        const two = row(`${HOST}/zwei`, { pages: [START, "https://x.test/a"], scope: "internal" });
        const one = row(`${HOST}/eins`, { scope: "internal" });
        const ops = input([two, one], { ...empty, dropped: [{ page: START, url: `https://${HOST}/zwei` }, { page: START, url: `https://${HOST}/eins` }] });

        expect(ops.patches).toStrictEqual([{ id: two._id, set: { pages: ["https://x.test/a"] } }]);
        expect(ops.deletes).toStrictEqual([one._id]);
    });
});
