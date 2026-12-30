import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as activity from "../../lunora/activity";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as siteLogins from "../../lunora/site-logins";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { internal as internalRefs, sentMail } from "../support/internal-shim";
import { report } from "../support/report";

vi.mock("../../lunora/lib/org-emails", () => ({ memberEmails: async () => [], ownersAndAdmins: async () => ({ emails: ["owner@example.de", "admin@example.de"], name: "Agentur Nord" }) }));

/**
 * Two failed logins in a row pause the logged-in step and mail the owners and admins, once. The step stays paused until the details are
 * changed. An engine that could not be reached is no failed login.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const HOST = "kunde.example.de";
const PASSWORD = "Pw-PAUSE-CANARY-3d7e-ünï!";

interface Sent {
    body: string;
    path: string;
}

const sent: Sent[] = [];
const engine = { login: "wrong-credentials" as string | undefined };
const tokens = new Map<string, string>();

const network = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));

    if (url.hostname === "engine.test") {
        sent.push({ body: typeof init?.body === "string" ? init.body : "", path: url.pathname });

        return url.pathname === "/login-test" ? Response.json({ outcome: engine.login }) : Response.json({ ...(engine.login === undefined ? {} : { login: { outcome: engine.login } }), ms: 5, report: report() });
    }

    if (url.hostname === "cloudflare-dns.com") {
        return Response.json({ Status: 0 });
    }

    const token = tokens.get(url.hostname);

    return url.pathname === "/" && token ? new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head></html>`, { headers: { "content-type": "text/html" } }) : new Response("nope", { status: 404 });
}) as typeof fetch;

const harness = () =>
    lunoraTest(schema, {
        env: { APP_BASE_URL: "https://app.example", DATA_ENCRYPTION_KEY: "d".repeat(40), ENGINE_SECRET: "e".repeat(40), ENGINE_URL: "https://engine.test" },
        fetch: network,
        functions: {
            "activity:recordSystem": activity.recordSystem,
            "mail:sendEmail": (internalRefs as unknown as Record<string, Record<string, unknown>>)["mail"]!["sendEmail"],
            "runs:eraseSiteRuns": runs.eraseSiteRuns,
            "runs:execute": runs.execute,
            "runs:fail": runs.fail,
            "runs:finish": runs.finish,
            "runs:runTarget": runs.runTarget,
            "runs:scheduled": runs.scheduled,
            "site_logins:forRun": siteLogins.forRun,
            "site_logins:recordResult": siteLogins.recordResult,
            "site_logins:setCheck": siteLogins.setCheck,
            "site_logins:store": siteLogins.store,
            "sites:recordVerification": sites.recordVerification,
            "sites:reserveCheck": sites.reserveCheck,
            "sites:verificationTarget": sites.verificationTarget,
            "verification:recheck": verification.recheck,
        } as never,
        shardKey: ORG,
    }).withIdentity(owner);

let current: ReturnType<typeof harness> | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-06T10:00:00Z"));
    sent.length = 0;
    sentMail.length = 0;
    tokens.clear();
    engine.login = "wrong-credentials";
});

afterEach(() => {
    current?.close();
    vi.useRealTimers();
});

const settle = async (t: NonNullable<typeof current>): Promise<void> => {
    for (let round = 0; round < 4; round += 1) {
        await t.scheduler.advance(1000);
    }
};

const setLogin = async (t: NonNullable<typeof current>, siteId: never, password = PASSWORD) =>
    t.action(siteLogins.set, { assuranceGiven: true, loginUrl: `https://${HOST}/anmelden`, password, paths: ["/konto"], siteId, successCheck: { kind: "url-prefix", value: "/konto" }, username: "tester@kunde.example.de" });

const setup = async () => {
    const t = (current = harness());

    // The first check of a verified site starts by itself: an engine that cannot be reached leaves the count of failed logins at none.
    engine.login = "unavailable";

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

    const siteId = (await t.mutation(sites.create, { address: HOST, cadence: "weekly", language: "de" })) as never;

    tokens.set(HOST, (await t.query(sites.get, { siteId })).site.verification.token);
    await t.action(verification.check, { siteId });
    await setLogin(t, siteId);
    await settle(t);
    engine.login = "wrong-credentials";

    return { siteId, t };
};

const check = async (t: NonNullable<typeof current>, siteId: never): Promise<{ body: { login?: { credentials?: unknown; skipped?: string } } }> => {
    sent.length = 0;
    await t.mutation(runs.start, { siteId });
    await settle(t);

    return { body: JSON.parse(sent.find((entry) => entry.path === "/check")?.body ?? "{}") };
};

describe("two failed logins in a row", () => {
    it("pause the logged-in step, mail the owners and admins once, and leave it paused until the details are changed", async () => {
        const { siteId, t } = await setup();

        // Runs are one a day at most on a manual start: move the clock between them.
        expect((await check(t, siteId)).body.login?.credentials).toBeDefined();
        expect((await t.query(siteLogins.get, { siteId })).login).toMatchObject({ lastResult: "wrong-credentials", pausedAt: null });
        expect(sentMail).toEqual([]);

        vi.setSystemTime(new Date("2026-12-06T10:30:00Z"));
        await check(t, siteId);

        const paused = (await t.query(siteLogins.get, { siteId })).login;

        expect(paused?.pausedAt).not.toBeNull();
        expect(sentMail.map((mail) => mail.to).sort()).toEqual(["admin@example.de", "owner@example.de"]);
        expect(sentMail[0]?.subject).toContain("Agentur Nord");
        expect(sentMail[0]?.text).not.toContain(PASSWORD);
        expect((await t.query(activity.forSite, { siteId })).find((entry) => entry.action === "login.paused")).toBeDefined();

        // The third run does not ask for the login, and sends no credentials; no second mail.
        vi.setSystemTime(new Date("2026-12-06T11:00:00Z"));
        sentMail.length = 0;

        const third = await check(t, siteId);

        expect(third.body.login).toEqual({ skipped: "paused" });
        expect(JSON.stringify(sent)).not.toContain(PASSWORD);
        expect(sentMail).toEqual([]);

        // New details end the pause.
        await setLogin(t, siteId, `${PASSWORD}-new`);
        expect((await t.query(siteLogins.get, { siteId })).login).toMatchObject({ lastResult: null, pausedAt: null });

        vi.setSystemTime(new Date("2026-12-06T11:30:00Z"));
        expect((await check(t, siteId)).body.login?.credentials).toMatchObject({ password: `${PASSWORD}-new` });
    });

    it("count a failed 'Login testen' too, and a success in between starts the count again", async () => {
        const { siteId, t } = await setup();

        await t.action(siteLogins.test, { siteId });
        engine.login = "ok";
        await t.action(siteLogins.test, { siteId });
        engine.login = "wrong-credentials";
        await t.action(siteLogins.test, { siteId });

        expect((await t.query(siteLogins.get, { siteId })).login?.pausedAt).toBeNull();

        await t.action(siteLogins.test, { siteId });

        expect((await t.query(siteLogins.get, { siteId })).login?.pausedAt).not.toBeNull();
        expect(sentMail).toHaveLength(2);
        // A test of a paused login is still possible: it is how an owner tries new details.
        await expect(t.action(siteLogins.test, { siteId })).resolves.toEqual({ result: "wrong-credentials" });
    });

    it("do not come from an engine that could not be reached, which is no failed login", async () => {
        const { siteId, t } = await setup();

        engine.login = "unavailable";

        for (let index = 0; index < 4; index += 1) {
            // eslint-disable-next-line no-await-in-loop -- one after another
            await t.action(siteLogins.test, { siteId });
        }

        expect((await t.query(siteLogins.get, { siteId })).login).toMatchObject({ lastResult: "unavailable", pausedAt: null });
        expect(sentMail).toEqual([]);
    });
});
