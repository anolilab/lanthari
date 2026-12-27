import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as privacy from "../../lunora/privacy";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { report } from "../support/report";

/**
 * Who may ask the engine for the probe of fixed paths, through the real run of a site's check: the check of a verified site sends `exposedFiles: true`, and nothing else does. The free
 * check's call is `http.ts` (`engine-client.test.ts` holds it); a site that is not verified is not checked at all.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };

const engine = { asked: [] as Record<string, unknown>[] };
const tokens = new Map<string, string>();
const network = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));

    if (url.hostname === "engine.test") {
        engine.asked.push(JSON.parse(String(init?.body)) as Record<string, unknown>);

        return Response.json({ ms: 5, report: report() });
    }

    if (url.hostname === "cloudflare-dns.com") {
        return Response.json({ Status: 0 });
    }

    const token = tokens.get(url.hostname);

    return url.pathname === "/" && token
        ? new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head></html>`, { headers: { "content-type": "text/html" } })
        : new Response("nope", { status: 404 });
}) as typeof fetch;

const harness = () =>
    lunoraTest(schema, {
        env: { APP_BASE_URL: "https://app.example", ENGINE_URL: "http://engine.test" },
        fetch: network,
        functions: {
            "privacy:eraseOrganization": privacy.eraseOrganization,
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
        } as never,
        queues: ["alertQueue"],
        shardKey: ORG,
    }).withIdentity(owner);

let current: ReturnType<typeof harness> | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T10:00:00Z"));
    engine.asked = [];
    tokens.clear();
});

afterEach(() => {
    current?.close();
    current = undefined;
    vi.useRealTimers();
});

const settle = async (t: NonNullable<typeof current>): Promise<void> => {
    for (let round = 0; round < 3; round += 1) {
        await t.scheduler.advance(1000);
    }
};

describe("the probe of fixed paths, asked of the engine by a run", () => {
    it("is asked for by the check of a verified site, in a request that does not follow robots.txt", async () => {
        const t = (current = harness());

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

        const siteId = await t.mutation(sites.create, { address: "kunde.example.de", cadence: "weekly", language: "de", minAlertSeverity: "high", recipients: ["a@example.de"] });

        tokens.set("kunde.example.de", (await t.query(sites.get, { siteId })).site.verification.token);
        await t.action(verification.check, { siteId });
        await settle(t);
        engine.asked = [];
        vi.setSystemTime(Date.now() + 60_000);
        await t.mutation(runs.start, { siteId });
        await settle(t);

        expect(engine.asked).toHaveLength(1);
        expect(engine.asked[0]).toMatchObject({ exposedFiles: true, url: "https://kunde.example.de" });
        // A request with the probe is not a free check's: that one follows robots.txt, and the engine ignores the probe when it does.
        expect(engine.asked[0]).not.toHaveProperty("respectRobots");
    });

    it("is not asked for, because no check runs, while the site is not verified", async () => {
        const t = (current = harness());

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

        const siteId = await t.mutation(sites.create, { address: "unbestaetigt.example.de", cadence: "weekly", language: "de", minAlertSeverity: "high", recipients: ["a@example.de"] });

        await settle(t);
        vi.setSystemTime(Date.now() + 60_000);
        await t.mutation(runs.start, { siteId }).catch(() => undefined);
        await settle(t);

        expect(engine.asked).toHaveLength(0);
    });
});
