import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { noteHostStub } from "../support/internal-shim";

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const viewer = { activeOrganizationId: ORG, orgRole: "viewer", userId: "u2" };

const harness = (fetchImpl: typeof fetch) =>
    lunoraTest(schema, {
        fetch: fetchImpl,
        functions: {
            "sites:recordVerification": sites.recordVerification,
            "sites:rescheduleRecheck": sites.rescheduleRecheck,
            "sites:reserveCheck": sites.reserveCheck,
            "sites:verificationTarget": sites.verificationTarget,
            "referrals:noteHost": noteHostStub,
            "trials:noteHost": noteHostStub,
            "verification:recheck": verification.recheck,
        },
        shardKey: ORG,
    }).withIdentity(owner);

const metaPage = (token: string) => new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head><body></body></html>`, { headers: { "content-type": "text/html" }, status: 200 });

/** A network where the site's start page carries `token` (or nothing). */
const siteServing = (token: string | undefined): typeof fetch =>
    vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);

        if (url.startsWith("https://cloudflare-dns.com")) {
            return Response.json({ Status: 0 });
        }

        return url === "https://kunde.example.de/" && token !== undefined ? metaPage(token) : new Response("nope", { status: 404 });
    }) as unknown as typeof fetch;

let current: ReturnType<typeof harness> | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
});

afterEach(() => {
    current?.close();
    vi.useRealTimers();
});

/** Moves the clock past the per-site cooldown between two manual checks. */
const later = (): void => {
    vi.setSystemTime(Date.now() + 31_000);
};

const addSite = async (t: ReturnType<typeof harness>) => {
    const siteId = await t.mutation(sites.create, { address: "kunde.example.de", cadence: "monthly", language: "de" });
    const { site } = await t.query(sites.get, { siteId });

    return { site, siteId };
};

describe("domain verification", () => {
    it("a new site is paused and pending; the right token on the page verifies and resumes it", async () => {
        const state = { token: undefined as string | undefined };
        const fetchImpl: typeof fetch = (input, init) => siteServing(state.token)(input, init);
        const t = (current = harness(fetchImpl));
        const { site, siteId } = await addSite(t);

        expect(site).toMatchObject({ pauseReason: "verification", paused: true });
        expect(site.verification.state).toBe("pending");

        expect(await t.action(verification.check, { siteId })).toMatchObject({ failure: "not-found", state: "pending" });

        state.token = site.verification.token;
        later();

        expect(await t.action(verification.check, { siteId })).toEqual({ state: "verified" });

        const after = (await t.query(sites.get, { siteId })).site;

        expect(after).toMatchObject({ paused: false, verification: { method: "meta", state: "verified" } });
        expect(t.scheduler.list().map((job) => job.functionPath).sort()).toEqual(["referrals:noteHost", "runs:scheduled", "trials:noteHost", "verification:recheck"]);
    });

    it("a token from another organisation's record does not verify this one", async () => {
        const t = (current = harness(siteServing("lanthari-verify-someone-elses")));
        const { siteId } = await addSite(t);

        expect(await t.action(verification.check, { siteId })).toMatchObject({ state: "pending" });
    });

    it("a second check within half a minute is refused", async () => {
        const t = (current = harness(siteServing(undefined)));
        const { siteId } = await addSite(t);

        await t.action(verification.check, { siteId });
        await expect(t.action(verification.check, { siteId })).rejects.toMatchObject({ code: "RATE_LIMITED" });
        later();
        await expect(t.action(verification.check, { siteId })).resolves.toMatchObject({ state: "pending" });
    });

    it("a viewer or a member cannot start a check", async () => {
        const t = (current = harness(siteServing(undefined)));
        const { siteId } = await addSite(t);

        await expect(t.withIdentity(viewer).action(verification.check, { siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.withIdentity({ ...owner, orgRole: "member" }).action(verification.check, { siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("losing the proof takes two failed checks in a row, then pauses the site", async () => {
        const state = { token: undefined as string | undefined };
        const fetchImpl: typeof fetch = (input, init) => siteServing(state.token)(input, init);
        const t = (current = harness(fetchImpl));
        const { site, siteId } = await addSite(t);

        state.token = site.verification.token;
        await t.action(verification.check, { siteId });
        state.token = undefined;

        // the weekly re-check, run by the scheduler
        await t.scheduler.runPending();

        let now = (await t.query(sites.get, { siteId })).site;

        expect(now.verification).toMatchObject({ failure: "not-found", state: "verified" });
        expect(now.paused).toBe(false);

        await t.scheduler.runPending();
        now = (await t.query(sites.get, { siteId })).site;

        expect(now).toMatchObject({ pauseReason: "verification", paused: true });
        expect(now.verification.state).toBe("lost");
        expect(t.scheduler.list()).toHaveLength(0);
    });

    it("a transient lookup failure reschedules the weekly re-check instead of ending the chain", async () => {
        const state = { token: undefined as string | undefined };
        const fetchImpl: typeof fetch = (input, init) => siteServing(state.token)(input, init);
        const t = (current = harness(fetchImpl));
        const { site, siteId } = await addSite(t);

        state.token = site.verification.token;
        await t.action(verification.check, { siteId });

        const ref = sites.verificationTarget as unknown as { handler: (...args: unknown[]) => Promise<unknown> };
        const original = ref.handler;
        let fail = true;

        ref.handler = async (...args: unknown[]) => {
            if (fail) {
                fail = false;

                throw new Error("shard lookup failed");
            }

            return original(...args);
        };

        try {
            await t.scheduler.runPending();
        } finally {
            ref.handler = original;
        }

        const after = (await t.query(sites.get, { siteId })).site;

        expect(after.verification.state).toBe("verified");
        expect(typeof after.recheckJobId).toBe("string");
        expect(t.scheduler.list().filter((job) => job.functionPath === "verification:recheck")).toHaveLength(1);
    });

    it("a downgrade pauses the newest sites over the limit and keeps their data", async () => {
        const tokens = new Map<string, string>();
        const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
            const url = new URL(String(input));
            const token = tokens.get(url.hostname);

            if (url.hostname === "cloudflare-dns.com") {
                return Response.json({ Status: 0 });
            }

            return url.pathname === "/" && token ? metaPage(token) : new Response("nope", { status: 404 });
        }) as unknown as typeof fetch;
        const t = (current = harness(fetchImpl));

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "pro" }));

        const ids = [];

        for (const host of ["alt.example.de", "neu.example.de"]) {
            const siteId = await t.mutation(sites.create, { address: host, cadence: "monthly", language: "de" });

            tokens.set(host, (await t.query(sites.get, { siteId })).site.verification.token);
            await t.action(verification.check, { siteId });
            ids.push(siteId);
        }

        expect((await t.query(sites.list, {})).sites.filter((entry) => !entry.site.paused)).toHaveLength(2);

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 2, organizationId: ORG, plan: "free" }));

        const [alt, neu] = await Promise.all(ids.map(async (siteId) => (await t.query(sites.get, { siteId })).site));

        expect(alt).toMatchObject({ paused: false });
        expect(neu).toMatchObject({ pauseReason: "plan", paused: true });
        expect(neu.verification.state).toBe("verified");

        // an older plan change arriving late changes nothing
        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

        expect((await t.query(sites.list, {})).plan).toBe("free");
    });
});
