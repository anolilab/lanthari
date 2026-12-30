import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { noteHostStub } from "../support/internal-shim";

/* A list of websites added at once, and one look for the proofs of all of them. */

const ORG = "org_1";
const as = (orgRole: string) => ({ activeOrganizationId: ORG, orgRole, userId: "u1" });
/** The websites that serve the right code, by host. */
const serving = new Map<string, string>();
const asked: string[] = [];

const network = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));

    if (url.hostname === "cloudflare-dns.com") {
        return Response.json({ Status: 0 });
    }

    if (url.pathname === "/") {
        asked.push(url.hostname);
    }

    const token = serving.get(url.hostname);

    return url.pathname === "/.well-known/lanthari.txt" && token !== undefined ? new Response(token, { headers: { "content-type": "text/plain" } }) : new Response("nope", { status: 404 });
}) as typeof fetch;

const harness = () =>
    lunoraTest(schema, {
        fetch: network,
        functions: {
            "referrals:noteHost": noteHostStub,
            "sites:nextOpenProofs": sites.nextOpenProofs,
            "sites:recordVerification": sites.recordVerification,
            "sites:reserveCheck": sites.reserveCheck,
            "trials:noteHost": noteHostStub,
            "verification:recheck": verification.recheck,
        } as never,
        shardKey: ORG,
    }).withIdentity(as("owner"));

type Harness = ReturnType<typeof harness>;
let current: Harness | undefined;

const start = async (plan: string): Promise<Harness> => {
    const t = (current = harness());

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan }));

    return t;
};

const stored = async (t: Harness) => (await t.query(sites.list, {})).sites.map(({ site }) => site);
const list = (addresses: string[]) => ({ cadence: "monthly" as const, language: "de" as const, sites: addresses.map((address) => ({ address })) });

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-24T10:00:00Z"));
    serving.clear();
    asked.length = 0;
});

afterEach(() => {
    current?.close();
    vi.useRealTimers();
});

describe("sites.createMany", () => {
    it("adds every website with a code of its own, waiting for its proof", async () => {
        const t = await start("agency");

        expect(await t.mutation(sites.createMany, { cadence: "weekly", language: "en", sites: [{ address: "a.de", name: " Laden  A " }, { address: "https://B.de/shop" }] })).toEqual({ created: 2 });

        const rows = await stored(t);
        const codes = (await t.query(sites.openProofs, {})).map(({ token }) => token);

        expect(rows.map(({ cadence, host, language, name, paused, verification: { state } }) => [host, name, cadence, language, paused, state])).toEqual([
            ["a.de", "Laden A", "weekly", "en", true, "pending"],
            ["b.de", "b.de", "weekly", "en", true, "pending"],
        ]);
        expect(new Set(codes).size).toBe(2);
    });

    it("takes a client the organisation has, whatever its spelling, and makes a new one once", async () => {
        const t = await start("agency");

        await t.mutation(sites.createMany, { ...list([]), sites: [{ address: "a.de", client: "Meier GmbH" }] });
        await t.mutation(sites.createMany, { ...list([]), sites: [{ address: "b.de", client: "meier  gmbh" }, { address: "c.de", client: "Neu" }, { address: "d.de", client: "NEU" }, { address: "e.de", client: " " }] });

        const clients = await t.run(async (ctx) => ctx.db.query("clients").collect());

        expect(clients.map(({ name }) => name).sort()).toEqual(["Meier GmbH", "Neu"]);
        expect((await stored(t)).map(({ clientName, host }) => [host, clientName])).toEqual([["a.de", "Meier GmbH"], ["b.de", "Meier GmbH"], ["c.de", "Neu"], ["d.de", "Neu"], ["e.de", null]]);
    });

    it("stores nothing, no client either, when one row is refused", async () => {
        const t = await start("agency");

        await t.mutation(sites.create, { address: "schon-da.de", cadence: "monthly", language: "de" });

        for (const address of ["schon-da.de", "http://a.de", "10.0.0.1", "kein host"]) {
            await expect(t.mutation(sites.createMany, { ...list([]), sites: [{ address: "a.de", client: "Neu" }, { address }] })).rejects.toMatchObject({ code: address === "schon-da.de" || address === "http://a.de" ? "CONFLICT" : "VALIDATION_ERROR" });
        }

        expect((await stored(t)).map(({ host }) => host)).toEqual(["schon-da.de"]);
        expect(await t.run(async (ctx) => ctx.db.query("clients").collect())).toEqual([]);
    });

    it("holds the list and the websites there are to the plan together, and the cadence too", async () => {
        const t = await start("pro");

        await t.mutation(sites.create, { address: "a.de", cadence: "monthly", language: "de" });
        await expect(t.mutation(sites.createMany, list(["b.de", "c.de", "d.de"]))).rejects.toMatchObject({ code: "PLAN_LIMIT" });
        await expect(t.mutation(sites.createMany, { ...list(["b.de"]), cadence: "daily" })).rejects.toMatchObject({ code: "PLAN_LIMIT" });
        expect(await t.mutation(sites.createMany, list(["b.de", "c.de"]))).toEqual({ created: 2 });
        await expect(t.mutation(sites.createMany, list(Array.from({ length: 26 }, (_value, index) => `s${String(index)}.de`)))).rejects.toMatchObject({ code: "VALIDATION_ERROR", message: expect.stringContaining("<= 25") });
    });

    it("is for owners and admins", async () => {
        const t = await start("agency");

        for (const role of ["member", "viewer"]) {
            await expect(t.withIdentity(as(role)).mutation(sites.createMany, list(["a.de"]))).rejects.toMatchObject({ code: "FORBIDDEN" });
            await expect(t.withIdentity(as(role)).query(sites.openProofs, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
            await expect(t.withIdentity(as(role)).action(verification.checkOpen, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
        }

        expect(await t.withIdentity(as("admin")).mutation(sites.createMany, list(["a.de"]))).toEqual({ created: 1 });
    });
});

describe("verification.checkOpen", () => {
    const later = (ms: number): void => {
        vi.setSystemTime(Date.now() + ms);
    };

    it("looks at five websites a time, goes on with the others, and leaves the proven ones out", async () => {
        const t = await start("agency");

        await t.mutation(sites.createMany, list(["a.de", "b.de", "c.de", "d.de", "e.de", "f.de", "g.de"]));

        for (const { host, token } of await t.query(sites.openProofs, {})) {
            if (host === "a.de" || host === "g.de") {
                serving.set(host, token);
            }
        }

        expect(await t.action(verification.checkOpen, {})).toEqual({ looked: 5, proven: 1 });
        // The five were looked at a moment ago: only the two others are left.
        expect(await t.action(verification.checkOpen, {})).toEqual({ looked: 2, proven: 1 });
        expect((await t.query(sites.openProofs, {})).map(({ host }) => host)).toEqual(["b.de", "c.de", "d.de", "e.de", "f.de"]);

        // The first checks of the two take turns.
        const due = (await stored(t)).filter(({ paused }) => !paused).map(({ nextRunAt }) => (nextRunAt ?? 0) - Date.now());

        expect(due.sort((a, b) => a - b)).toEqual([0, 3 * 60_000]);
    });

    it("gives two websites proven by the same look turns for their first checks", async () => {
        const t = await start("agency");

        await t.mutation(sites.createMany, list(["a.de", "b.de", "c.de"]));

        for (const { host, token } of await t.query(sites.openProofs, {})) {
            serving.set(host, token);
        }

        expect(await t.action(verification.checkOpen, {})).toEqual({ looked: 3, proven: 3 });
        expect((await stored(t)).map(({ nextRunAt }) => ((nextRunAt ?? 0) - Date.now()) / 60_000).sort((a, b) => a - b)).toEqual([0, 3, 6]);
    });

    it("does not take another website's code", async () => {
        const t = await start("agency");

        await t.mutation(sites.createMany, list(["a.de", "b.de"]));

        const [first] = await t.query(sites.openProofs, {});

        serving.set("b.de", first!.token);
        expect(await t.action(verification.checkOpen, {})).toEqual({ looked: 2, proven: 0 });
    });

    it("is refused the third time in a minute, and asks no website then", async () => {
        const t = await start("agency");

        await t.mutation(sites.createMany, list(["a.de"]));
        await t.action(verification.checkOpen, {});
        await t.action(verification.checkOpen, {});
        asked.length = 0;
        await expect(t.action(verification.checkOpen, {})).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
        expect(asked).toEqual([]);
        later(61_000);
        expect(await t.action(verification.checkOpen, {})).toEqual({ looked: 1, proven: 0 });
    });
});

describe("sites.list", () => {
    it("leaves out a site, and a pinned page, that say they belong to another organisation, though they are stored on the caller's shard", async () => {
        const t = await start("agency");

        await t.mutation(sites.createMany, list(["a.de"]));

        const [{ _id: siteId }] = await stored(t);

        await t.run(async (ctx) => {
            await ctx.db.insert("site_pages", { createdAt: 1, organizationId: ORG, path: "/a", siteId: siteId! });
            await ctx.db.insert("site_pages", { createdAt: 1, organizationId: "org_2", path: "/b", siteId: siteId! });
        });
        expect((await t.query(sites.list, {})).sites.map((row) => row.pages)).toEqual([1]);

        await t.run((ctx) => ctx.db.patch("sites", siteId!, { organizationId: "org_2" }));
        expect((await t.query(sites.list, {})).sites).toEqual([]);
    });
});
