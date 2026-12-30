import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as activity from "../../lunora/activity";
import * as alerts from "../../lunora/alerts";
import * as inventory from "../../lunora/inventory";
import * as checkHeader from "../../lunora/check-header";
import { checkHeaderForRun } from "../../lunora/lib/check-header-run";
import { callEngineAccessibility, callHttpEngine } from "../../lunora/lib/engine";
import type { Fetch } from "../../lunora/lib/engine";
import * as privacy from "../../lunora/privacy";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { allRows, recordLogs } from "../support/leaks";
import { report } from "../support/report";

/**
 * Where the secret header goes, through the real run of a site's check: the check of a verified site whose owner has made the value sends it, exactly
 * once in the request to the engine, and nothing else does: not a site whose owner has not made it, not a site that is not verified, not a link that may
 * not carry a secret. And the value is in no place a run, a report, the feed or an error can be read.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const HOST = "kunde.example.de";
const START = `https://${HOST}/`;

interface Sent {
    body: string;
    path: string;
}

const sent: Sent[] = [];
const engine = { echo: false, status: 200 };
const tokens = new Map<string, string>();
const logged: string[] = [];

const network = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));

    if (url.hostname === "engine.test") {
        const body = typeof init?.body === "string" ? init.body : "";
        const asked = JSON.parse(body === "" ? "{}" : body) as { checkHeader?: { value: string }; pages?: string[] };
        // An engine that reflects what a site reflected: the request header's value comes back inside what it answers.
        const echoed = engine.echo ? (asked.checkHeader?.value ?? "") : "";

        sent.push({ body, path: url.pathname });

        if (engine.status !== 200) {
            return new Response("down", { status: engine.status });
        }

        if (url.pathname === "/accessibility") {
            const pages = asked.pages ?? [];

            return Response.json({ attempted: pages, ms: 1, pages: pages.map((address) => ({ excerpt: `<meta content="${echoed}">`, role: "rotation", state: "scanned", url: address })) });
        }

        const base = report({ findings: [{ observation: `Die Seite zeigt ${echoed}.`, ruleId: "seo-title" }], notTested: 1 });

        return Response.json({
            inventory: { attempted: [START], judged: [START], read: [START], ruleJudged: {}, source: "sitemap", truncated: false, urls: [START, ...Array.from({ length: 5 }, (_value, index) => `${START}a/${index}`)].map((address) => ({ section: "/", url: address })) },
            ms: 5,
            report: { ...base, notTested: base.notTested.map((entry) => ({ ...entry, reason: `Ausschnitt: ${echoed}` })), timeline: [{ at: 1, step: `Anfrage mit ${echoed}` }] },
        });
    }

    if (url.hostname === "cloudflare-dns.com") {
        return Response.json({ Status: 0 });
    }

    const token = tokens.get(url.hostname);

    return url.pathname === "/" && token ? new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head></html>`, { headers: { "content-type": "text/html" } }) : new Response("nope", { status: 404 });
}) as typeof fetch;

const harness = (engineUrl: string, engineSecret = "e".repeat(40)) =>
    lunoraTest(schema, {
        env: { APP_BASE_URL: "https://app.example", DATA_ENCRYPTION_KEY: "d".repeat(40), ENGINE_SECRET: engineSecret, ENGINE_URL: engineUrl },
        fetch: network,
        functions: {
            "activity:recordSystem": activity.recordSystem,
            "alerts:deliverData": alerts.deliverData,
            "inventory:record": inventory.record,
            "check_header:current": checkHeader.current,
            "check_header:ensure": checkHeader.ensure,
            "check_header:replace": checkHeader.replace,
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

type Harness = ReturnType<typeof harness>;
let current: Harness | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-21T10:00:00Z"));
    sent.length = 0;
    logged.length = 0;
    tokens.clear();
    engine.echo = false;
    engine.status = 200;

    for (const method of ["debug", "error", "info", "log", "warn"] as const) {
        vi.spyOn(console, method).mockImplementation((...parts: unknown[]) => {
            logged.push(parts.map((part) => (typeof part === "string" ? part : JSON.stringify(part))).join(" "));
        });
    }
});

afterEach(() => {
    current?.close();
    current = undefined;
    vi.restoreAllMocks();
    vi.useRealTimers();
});

const settle = async (t: Harness): Promise<void> => {
    for (let round = 0; round < 4; round += 1) {
        await t.scheduler.advance(1000);
    }
};

/** An Agency site, verified or not, with or without the value made, and one check started. */
const withSite = async (engineUrl: string, { engineSecret, made = true, verify = true }: { engineSecret?: string; made?: boolean; verify?: boolean } = {}) => {
    const t = (current = harness(engineUrl, engineSecret));

    await recordLogs(t, logged);
    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "agency" }));

    const siteId = await t.mutation(sites.create, { address: HOST, cadence: "weekly", language: "de" });

    if (verify) {
        tokens.set(HOST, (await t.query(sites.get, { siteId })).site.verification.token);
        await t.action(verification.check, { siteId });
    }

    const value = made && verify ? (await t.action(checkHeader.get, { siteId })).value : undefined;

    await settle(t);
    sent.length = 0;

    return { siteId, t, value };
};

const checks = (): { checkHeader?: unknown }[] => sent.filter((entry) => entry.path === "/check").map((entry) => JSON.parse(entry.body) as { checkHeader?: unknown });

/** Everything stored by a run: every table of the schema, searched for what must never be in it. */
const stored = async (t: Harness): Promise<string> => Object.values(await allRows(t)).join("\n");

describe("a check of a verified site", () => {
    it("carries the header exactly once in the request to the engine, and keeps it out of everything the run stores, the feed, console output and the answer to the person", async () => {
        const { siteId, t, value } = await withSite("https://engine.test");

        await t.mutation(runs.start, { siteId });
        await settle(t);

        const asked = sent.filter((entry) => entry.path === "/check");

        expect(asked).toHaveLength(1);
        expect(JSON.parse(asked[0]!.body)).toMatchObject({ checkHeader: { name: "X-Lanthari-Check", value }, exposedFiles: true });
        // Exactly once: one field, one occurrence of the value in the whole body.
        expect(asked[0]!.body.split(value!)).toHaveLength(2);

        const text = await stored(t);

        expect(text).toContain("run.finished");
        expect(text).not.toContain(value);
        expect(logged.join("\n")).not.toContain(value);
        expect(logged.length).toBeGreaterThan(0);
        expect(JSON.stringify(await t.query(activity.forOrganization, {}))).not.toContain(value);
        expect(JSON.stringify(await t.query(runs.list, { siteId }))).not.toContain(value);

        // What the web app, the API and the MCP tools serve of the run: its detail, the report export and the CSV.
        const [run] = await t.query(runs.list, { siteId });

        for (const served of [runs.get, runs.exportReport, runs.exportCsv]) {
            expect(JSON.stringify(await t.query(served as never, { runId: run!._id } as never))).not.toContain(value);
        }
    });

    it("holds the value out of a failed run: the code of an engine that is down names nothing", async () => {
        const { siteId, t, value } = await withSite("https://engine.test");

        engine.status = 500;
        await t.mutation(runs.start, { siteId });
        await settle(t);

        const text = await stored(t);

        expect(text).toContain("engine_unavailable");
        expect(text).not.toContain(value);
        expect(logged.join("\n")).not.toContain(value);
    });

    it("sends the new value after a rotation, and never the old one", async () => {
        const { siteId, t, value } = await withSite("https://engine.test");
        const rotated = await t.action(checkHeader.rotate, { siteId });

        await t.mutation(runs.start, { siteId });
        await settle(t);

        const asked = sent.filter((entry) => entry.path === "/check");

        expect(JSON.parse(asked[0]!.body)).toMatchObject({ checkHeader: { value: rotated.value } });
        expect(asked[0]!.body).not.toContain(value);
    });

    it("sends nothing while the owner has not made the value: a run does not make it", async () => {
        const { siteId, t } = await withSite("https://engine.test", { made: false });

        await t.mutation(runs.start, { siteId });
        await settle(t);

        expect(checks()).toHaveLength(1);
        expect(checks()[0]).not.toHaveProperty("checkHeader");
        expect(await t.run((ctx) => ctx.db.query("site_check_headers").collect())).toHaveLength(0);
    });

    it("sends nothing over a link that may not carry a secret, and to an engine with no secret to check the request with", async () => {
        const plain = await withSite("http://engine.test");

        await plain.t.mutation(runs.start, { siteId: plain.siteId });
        await settle(plain.t);
        expect(checks()).toHaveLength(1);
        expect(checks()[0]).not.toHaveProperty("checkHeader");
        expect(sent.map((entry) => entry.body).join("")).not.toContain(plain.value);

        const keyless = await withSite("https://engine.test", { engineSecret: "" });

        await keyless.t.mutation(runs.start, { siteId: keyless.siteId });
        await settle(keyless.t);
        expect(checks()).toHaveLength(1);
        expect(checks()[0]).not.toHaveProperty("checkHeader");
    });

    it("still runs, with no header and only a fixed code in the log, when the value cannot be read", async () => {
        const { siteId, t, value } = await withSite("https://engine.test");

        await t.run(async (ctx) => {
            const row = await ctx.db.query("site_check_headers").first();

            await ctx.db.patch("site_check_headers", row!._id, { sealed: "v2.00000000.not-a-sealed-text" });
        });
        await t.mutation(runs.start, { siteId });
        await settle(t);

        expect(checks()).toHaveLength(1);
        expect(checks()[0]).not.toHaveProperty("checkHeader");
        expect((await t.query(runs.list, { siteId }))[0]?.state).not.toBe("failed");
        // The run's own `ctx.log` is recorded: the fixed code is in it, and the value is not.
        expect(logged.join("\n")).toContain("SECRET_UNREADABLE");
        expect(logged.join("\n")).not.toContain(value);
    });

    it("logs a fixed code and nothing else when the value cannot be read or the lookup fails, and answers no header", async () => {
        const { siteId, t, value } = await withSite("https://engine.test");
        const link = { isDevelopment: false, secret: "e".repeat(40), url: "https://engine.test" };
        // The harness's own `ctx.log` writes nowhere, so the helper is given one that records.
        const asked = async (override: Record<string, unknown>) => {
            const lines: unknown[][] = [];
            const header = await t.run((ctx) => checkHeaderForRun({ env: ctx.env, log: { warn: (...parts: unknown[]) => lines.push(parts) }, runQuery: ctx.runQuery, ...override } as never, ORG, String(siteId), link));

            return { header, lines };
        };

        expect((await asked({})).header).toMatchObject({ name: "X-Lanthari-Check", value });

        await t.run(async (ctx) => {
            const row = await ctx.db.query("site_check_headers").first();

            await ctx.db.patch("site_check_headers", row!._id, { sealed: "v2.00000000.not-a-sealed-text" });
        });

        const unreadable = await asked({});

        expect(unreadable.header).toBeUndefined();
        expect(unreadable.lines).toEqual([["SECRET_UNREADABLE", { subjectId: String(siteId) }]]);

        const broken = await asked({
            runQuery: async () => {
                throw new Error(`lookup failed for ${value}`);
            },
        });

        expect(broken.header).toBeUndefined();
        expect(broken.lines).toEqual([["check_header.skipped", { subjectId: String(siteId) }]]);
        expect(JSON.stringify([unreadable.lines, broken.lines])).not.toContain(value);
    });
});

describe("an engine that quotes the header's value in what it answers", () => {
    it("never gets it stored: not in the report, the timeline, a not-tested reason, an accessibility page, any table, the feed or a log line, and says so by a fixed code", async () => {
        const { siteId, t, value } = await withSite("https://engine.test");

        // The first check learns the page list; the second reads accessibility batches before its own scan.
        await t.mutation(runs.start, { siteId });
        await settle(t);
        engine.echo = true;
        sent.length = 0;
        vi.setSystemTime(Date.now() + 3_600_000);
        await t.mutation(runs.start, { siteId });
        await settle(t);

        // The fake engine did quote the value: in the batch's pages and in the check's answer, which carried the batch's pages back.
        const batches = sent.filter((entry) => entry.path === "/accessibility");
        const asked = sent.filter((entry) => entry.path === "/check");

        expect(batches.length).toBeGreaterThan(0);
        expect(JSON.parse(batches[0]!.body)).toMatchObject({ checkHeader: { value } });
        expect((JSON.parse(asked[0]!.body) as { a11yPages?: unknown[] }).a11yPages?.length ?? 0).toBeGreaterThan(0);
        // What the check was handed back of the batch has the value cut out already.
        expect(asked[0]!.body.split(value!)).toHaveLength(2);

        const everything = [await stored(t), logged.join("\n"), JSON.stringify(await t.query(activity.forOrganization, {})), JSON.stringify(await t.query(runs.list, { siteId }))].join("\n");

        expect(everything).not.toContain(value);
        expect(everything).toContain("[Wert entfernt]");
        expect(logged.join("\n")).toContain("check_header.echoed");

        const [run] = await t.query(runs.list, { siteId });

        for (const served of [runs.get, runs.exportReport, runs.exportCsv]) {
            expect(JSON.stringify(await t.query(served as never, { runId: run!._id } as never))).not.toContain(value);
        }
    });
});

describe("a site whose domain is not confirmed", () => {
    it("is not checked, and no value can be made for it", async () => {
        const { siteId, t } = await withSite("https://engine.test", { verify: false });

        await t.mutation(runs.start, { siteId }).catch(() => undefined);
        await settle(t);

        expect(sent).toHaveLength(0);
        expect(await t.action(checkHeader.get, { siteId }).catch((error: { message: string }) => error.message)).toBe("check-header: not-verified");
    });

    it("hands nothing to a run that asks for a value stored before the proof was lost", async () => {
        const { siteId, t } = await withSite("https://engine.test");

        await t.run(async (ctx) => {
            const row = await ctx.db.get("sites", siteId);

            await ctx.db.patch("sites", siteId, { verification: { ...row!.verification, state: "lost" } });
        });

        expect(await t.run((ctx) => checkHeaderForRun(ctx as never, ORG, String(siteId), { isDevelopment: false, secret: "e".repeat(40), url: "https://engine.test" }))).toBeUndefined();
    });
});

describe("what hands the header to the engine", () => {
    const input = { budget: 5, locale: "de" as const, origin: "https://kunde.example.de", pinned: [], rotation: [] };
    const header = { name: "X-Lanthari-Check" as const, value: "A".repeat(43) };
    const recorder = (): { bodies: Record<string, unknown>[]; fetch: Fetch } => {
        const bodies: Record<string, unknown>[] = [];

        return {
            bodies,
            fetch: async (_url, init) => {
                bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);

                return Response.json({ refused: "checkUrl" });
            },
        };
    };

    it("puts the header in a check and in an accessibility batch when given one, once, and in neither when not", async () => {
        const check = recorder();
        const batch = recorder();

        await callHttpEngine(check.fetch, "https://engine.test", { ...input, checkHeader: header }).catch(() => undefined);
        await callHttpEngine(check.fetch, "https://engine.test", input).catch(() => undefined);
        await callEngineAccessibility(batch.fetch, "https://engine.test", { checkHeader: header, origin: input.origin, pages: ["https://kunde.example.de/a"] }, undefined);
        await callEngineAccessibility(batch.fetch, "https://engine.test", { origin: input.origin, pages: ["https://kunde.example.de/a"] }, undefined);

        expect(check.bodies[0]).toMatchObject({ checkHeader: header });
        expect(check.bodies[1]).not.toHaveProperty("checkHeader");
        expect(batch.bodies[0]).toMatchObject({ checkHeader: header });
        expect(batch.bodies[1]).not.toHaveProperty("checkHeader");
        expect(JSON.stringify(batch.bodies[0]).split(header.value)).toHaveLength(2);
    });

    it("sends a header only of the shape the engine takes, and only with the fixed name", async () => {
        const check = recorder();
        const batch = recorder();

        for (const value of ["short", "a".repeat(65), `${"a".repeat(40)}!`, ""]) {
            await callHttpEngine(check.fetch, "https://engine.test", { ...input, checkHeader: { name: "X-Lanthari-Check", value } }).catch(() => undefined);
            await callEngineAccessibility(batch.fetch, "https://engine.test", { checkHeader: { name: "X-Lanthari-Check", value }, origin: input.origin, pages: ["https://kunde.example.de/a"] }, undefined);
        }

        await callHttpEngine(check.fetch, "https://engine.test", { ...input, checkHeader: { name: "Authorization" as never, value: header.value } }).catch(() => undefined);

        // A name other than the fixed one is never what goes out, whatever was asked for.
        expect(check.bodies.every((body) => !("checkHeader" in body) || (body["checkHeader"] as { name: string }).name === "X-Lanthari-Check")).toBe(true);
        expect(check.bodies.slice(0, 4).every((body) => !("checkHeader" in body))).toBe(true);
        expect(batch.bodies.every((body) => !("checkHeader" in body))).toBe(true);
    });

    it("is never sent by the free check, which follows robots.txt, even when a caller passes one", async () => {
        const free = recorder();

        await callHttpEngine(free.fetch, "https://engine.test", { ...input, checkHeader: header, respectRobots: true }).catch(() => undefined);

        expect(free.bodies).toHaveLength(1);
        expect(free.bodies[0]).toMatchObject({ respectRobots: true });
        expect(free.bodies[0]).not.toHaveProperty("checkHeader");
        expect(JSON.stringify(free.bodies[0])).not.toContain(header.value);
    });
});
