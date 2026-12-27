import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as alertChannels from "../../lunora/alert-channels";
import * as changes from "../../lunora/changes";
import * as inventory from "../../lunora/inventory";
import type { Doc, Id } from "../../lunora/_generated/server";
import * as privacy from "../../lunora/privacy";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { report } from "../support/report";
import { callDeliver, internal as internalRefs, mailControl, noteHostStub, sentMail } from "../support/internal-shim";

// The owners are read from better-auth, which a unit test has none of.
vi.mock("../../lunora/lib/org-emails", () => ({ memberEmails: async () => [], ownersAndAdmins: async () => ({ emails: ["owner@example.de"], name: "Org" }) }));

const ORG = "org_1";
const HOST = "https://kunde.example.de";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const DAY = 24 * 3_600_000;

/** What the network answers for the alert channels: addresses for names, a status per host, and what was posted. */
const world = { answers: new Map<string, number>(), dns: new Map<string, { A?: string[] }>(), posts: [] as { body: string; url: string }[] };

/** What the engine answers a check with, and the proof the site shows. */
const engine: { facts: unknown; report: unknown } = { facts: undefined, report: undefined };
const tokens = new Map<string, string>();

const network = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));

    if (url.hostname === "engine.test") {
        return Response.json({ ms: 1, ...(engine.facts === undefined ? {} : { pageFacts: engine.facts }), report: engine.report });
    }

    if (tokens.has(url.hostname) && url.pathname === "/") {
        return new Response(`<html><head><meta name="lanthari-verify" content="${tokens.get(url.hostname)}"></head></html>`, { headers: { "content-type": "text/html" } });
    }

    if (url.hostname === "cloudflare-dns.com") {
        const entry = world.dns.get(url.searchParams.get("name") ?? "");

        return url.searchParams.get("type") === "A" && entry !== undefined ? Response.json({ Answer: (entry.A ?? []).map((data) => ({ data, type: 1 })), Status: 0 }) : Response.json({ Status: 0 });
    }

    if (world.answers.has(url.hostname)) {
        world.posts.push({ body: String(init?.body), url: String(input) });

        return new Response(null, { status: world.answers.get(url.hostname) });
    }

    return new Response("nope", { status: 404 });
}) as typeof fetch;

const PATHS = [
    "activity:recordSystem",
    "alert_channels:addCheck",
    "alert_channels:forAlert",
    "alert_channels:forTest",
    "alert_channels:insert",
    "alert_channels:recordReceipt",
    "alert_channels:setDestination",
    "alert_channels:staleDestinations",
    "alerts:claim",
    "alerts:claimChannels",
    "alerts:deliver",
    "alerts:deliverData",
    "alerts:release",
    "changes:record",
    "changes:recordTexts",
    "mail:sendEmail",
    "runs:eraseSiteRuns",
    "runs:execute",
    "runs:fail",
    "runs:finish",
    "runs:runTarget",
    "runs:scheduled",
    "sites:recordVerification",
    "sites:reserveCheck",
    "sites:verificationTarget",
    "verification:recheck",
];

const harness = () =>
    lunoraTest(schema, {
        env: { APP_BASE_URL: "https://app.example", BETTER_AUTH_SECRET: "test-secret", DATA_ENCRYPTION_KEY: "d".repeat(40), ENGINE_SECRET: "e".repeat(40), ENGINE_URL: "http://engine.test" },
        fetch: network,
        functions: {
            ...Object.fromEntries(
                PATHS.map((path) => {
                    const [namespace, name] = path.split(":") as [string, string];

                    return [path, (internalRefs as unknown as Record<string, Record<string, unknown>>)[namespace]![name]];
                }),
            ),
            "referrals:noteHost": noteHostStub,
            "trials:noteHost": noteHostStub,
        } as never,
        queues: ["alertQueue"],
        shardKey: ORG,
    }).withIdentity(owner);

type Harness = ReturnType<typeof harness>;
let current: Harness | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));
    sentMail.length = 0;
    mailControl.failAfter = undefined;
    mailControl.failNext = 0;
    world.answers.clear();
    world.dns.clear();
    world.posts.length = 0;
    tokens.clear();
    engine.facts = undefined;
    engine.report = report();
});

afterEach(() => {
    current?.close();
    vi.useRealTimers();
});

interface Page {
    canonical?: string;
    robots?: string;
    status: number;
    title?: string;
    url: string;
    vendors?: string[];
}

interface Text {
    kind: "imprint" | "privacy";
    lines: string[];
    truncated: boolean;
    url: string;
}

/** A page the check could judge. */
const page = (path = "/", over: Partial<Page> = {}): Page => {
    return { canonical: `${HOST}${path}`, robots: "", status: 200, title: "Start", url: `${HOST}${path}`, vendors: ["Google Tag Manager"], ...over };
};

const text = (kind: "imprint" | "privacy", lines: string[]): Text => {
    return { kind, lines, truncated: false, url: `${HOST}/${kind === "privacy" ? "datenschutz" : "impressum"}` };
};

const PRIVACY = ["Datenschutz", "Wir speichern nichts.", "Stand: 1.12.2026"];

interface Check {
    pages?: Page[];
    rulesVersion?: number;
    texts?: Text[];
    version?: number;
}

/** A site on the Pro plan with one recipient, and the baseline check that read `first`. */
const site = async (t: Harness, first: Check = { pages: [page()] }, options: { plan?: string; recipients?: string[] } = {}) => {
    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: options.plan ?? "pro" }));

    const siteId = await t.mutation(sites.create, { address: "kunde.example.de", cadence: options.plan === "free" ? "monthly" : "weekly", language: "de", minAlertSeverity: "medium", recipients: options.recipients ?? ["a@example.de"] });

    await check(t, siteId, first);

    return siteId;
};

/** One check of the site that read these pages and texts, run the way the engine's answer is taken in: the facts, then the run. Returns what it queued. */
const check = async (t: Harness, siteId: Id<"sites">, input: Check = {}): Promise<{ queued: number; runId: Id<"runs"> }> => {
    vi.setSystemTime(Date.now() + 8 * DAY);

    const before = t.queues.sent("alertQueue").length;
    const runId = await t.run((ctx) => ctx.db.insert("runs", { findings: [], organizationId: ORG, siteId, siteVerified: true, startedAt: ctx.now, state: "running", trigger: "schedule" }));
    const version = input.version ?? 1;

    await t.run(async (ctx) => {
        for (let from = 0; from < (input.pages ?? []).length; from += 50) {
            // eslint-disable-next-line no-await-in-loop -- in order, as the action does
            await ctx.runMutation(changes.record, { organizationId: ORG, pages: (input.pages ?? []).slice(from, from + 50), runId, siteId, version });
        }

        if ((input.texts ?? []).length > 0) {
            await ctx.runMutation(changes.recordTexts, { organizationId: ORG, runId, siteId, texts: input.texts ?? [], version });
        }

        await ctx.runMutation(runs.finish, { organizationId: ORG, report: JSON.stringify(report({ rulesVersion: input.rulesVersion ?? 3 })), runId });
    });

    return { queued: t.queues.sent("alertQueue").length - before, runId };
};

const changesOf = async (t: Harness): Promise<Doc<"page_changes">[]> => t.run((ctx) => ctx.db.query("page_changes").collect());
const factsOf = async (t: Harness): Promise<Doc<"page_facts">[]> => t.run((ctx) => ctx.db.query("page_facts").collect());

const SETTINGS = { canonical: true, ignore: [] as string[], imprint: "any" as const, noindex: true, privacy: "any" as const, status: true, title: true, tracking: true };

describe("recording what a check read", () => {
    it("takes a page seen for the first time as a baseline: its facts are kept, no change is found, nothing is queued", async () => {
        const t = (current = harness());
        const siteId = await site(t, { pages: [page()], texts: [text("privacy", PRIVACY)] });

        expect(await changesOf(t)).toHaveLength(0);
        expect(t.queues.sent("alertQueue")).toHaveLength(0);
        expect(await factsOf(t)).toHaveLength(1);
        expect(await t.run((ctx) => ctx.db.query("legal_texts").collect())).toHaveLength(1);
        expect(siteId).toBeDefined();
    });

    it("finds nothing in a second check that read the same, and holds two recorded states of each fact then", async () => {
        const t = (current = harness());
        const siteId = await site(t, { pages: [page()], texts: [text("privacy", PRIVACY)] });
        const second = await check(t, siteId, { pages: [page()], texts: [text("privacy", PRIVACY)] });

        expect(second.queued).toBe(0);
        expect(await changesOf(t)).toHaveLength(0);

        const [row] = await factsOf(t);

        for (const fact of ["status", "title", "robots", "canonical", "vendors"] as const) {
            expect(row?.[fact], fact).toHaveLength(2);
        }

        expect(await t.run((ctx) => ctx.db.query("legal_texts").collect())).toHaveLength(2);
    });

    const CASES: [string, Partial<Page>, string, string, string][] = [
        ["the title changes", { title: "Neuer Titel" }, "title", "Start", "Neuer Titel"],
        ["the title is removed", { title: "" }, "title", "Start", ""],
        ["noindex appears", { robots: "noindex" }, "noindex", "", "noindex"],
        ["the canonical address moves", { canonical: `${HOST}/anders` }, "canonical", `${HOST}/`, `${HOST}/anders`],
        ["the page answers 404", { status: 404 }, "status", "200", "404"],
        ["a tracking vendor is removed", { vendors: [] }, "tracking", "Google Tag Manager", ""],
        ["a tracking vendor is added", { vendors: ["Google Tag Manager", "Meta"] }, "tracking", "Google Tag Manager", "Google Tag Manager, Meta"],
    ];

    it.each(CASES)("finds a change when %s, with before and after, and queues one alert", async (_name, over, kind, before, after) => {
        const t = (current = harness());
        const siteId = await site(t);
        const result = await check(t, siteId, { pages: [page("/", over)] });
        const found = await changesOf(t);

        expect(found).toHaveLength(1);
        expect(found[0]).toMatchObject({ after, before, kind, url: `${HOST}/` });
        expect(result.queued).toBe(1);
        expect(t.queues.sent("alertQueue")[0]?.body).toMatchObject({ kind: "findings", runId: String(result.runId) });

        const feed = await t.run((ctx) => ctx.db.query("saas_activity").collect());

        expect(feed.find((row) => row.action === "page.changed")).toMatchObject({ actorId: "system", meta: { count: 1, runId: String(result.runId) } });
    });

    it("tells a page that flaps once: a value that is one of the last two is no change", async () => {
        const t = (current = harness());
        const siteId = await site(t, { pages: [page("/", { title: "A" })] });
        const counts: number[] = [];

        for (const title of ["B", "A", "B", "A", "C"]) {
            // eslint-disable-next-line no-await-in-loop -- one check after the other
            await check(t, siteId, { pages: [page("/", { title })] });
            // eslint-disable-next-line no-await-in-loop -- see above
            counts.push((await changesOf(t)).length);
        }

        // A→B is told; B→A and A→B are back to one of the last two; B→A likewise; C is new to both.
        expect(counts).toStrictEqual([1, 1, 1, 1, 2]);
    });

    it("keeps the last facts of a page the check did not read, finds no change for it, and compares it with them when it is read again", async () => {
        const t = (current = harness());
        const siteId = await site(t, { pages: [page("/", { title: "A" }), page("/b", { title: "B1" })] });

        await check(t, siteId, { pages: [page("/", { title: "A" })] });

        expect(await changesOf(t)).toHaveLength(0);

        const rows = await factsOf(t);
        const unread = rows.find((row) => row.url === `${HOST}/b`);

        expect(unread?.title.map((state) => state.value)).toStrictEqual(["B1"]);
        expect(unread?.status).toHaveLength(1);

        await check(t, siteId, { pages: [page("/", { title: "A" }), page("/b", { title: "B2" })] });

        expect((await changesOf(t)).map((change) => [change.url, change.before, change.after])).toStrictEqual([[`${HOST}/b`, "B1", "B2"]]);
    });

    it("keeps a page's content facts when it answers an error, and reports only its status; a title it had is not reported removed", async () => {
        const t = (current = harness());
        const siteId = await site(t, { pages: [page("/", { title: "A" })] });

        await check(t, siteId, { pages: [{ status: 503, url: `${HOST}/` }] });

        const [row] = await factsOf(t);

        expect((await changesOf(t)).map((change) => change.kind)).toStrictEqual(["status"]);
        expect(row?.title.map((state) => state.value)).toStrictEqual(["A"]);
        expect(row?.status.map((state) => state.value)).toStrictEqual(["503", "200"]);
    });

    it("records a fact whose kind is off all the same, so switching the kind on later finds no stale change", async () => {
        const t = (current = harness());
        const siteId = await site(t);

        await t.mutation(changes.setSettings, { ...SETTINGS, siteId, title: false });
        await check(t, siteId, { pages: [page("/", { title: "Zwei" })] });

        expect(await changesOf(t)).toHaveLength(0);
        expect((await factsOf(t))[0]?.title.map((state) => state.value)).toStrictEqual(["Zwei", "Start"]);

        await t.mutation(changes.setSettings, { ...SETTINGS, siteId });
        await check(t, siteId, { pages: [page("/", { title: "Zwei" })] });

        expect(await changesOf(t)).toHaveLength(0);
    });

    it("records a facts format it has not seen as a new baseline, with no change and no alert", async () => {
        const t = (current = harness());
        const siteId = await site(t);
        const second = await check(t, siteId, { pages: [page("/", { title: "Ganz anders", vendors: [] })], version: 2 });

        expect(second.queued).toBe(0);
        expect(await changesOf(t)).toHaveLength(0);

        const [row] = await factsOf(t);

        expect(row?.format).toBe(2);
        expect(row?.title.map((state) => state.value)).toStrictEqual(["Ganz anders"]);

        await check(t, siteId, { pages: [page("/", { title: "Wieder anders", vendors: [] })], version: 2 });

        expect(await changesOf(t)).toHaveLength(1);
    });

    it("takes a redelivered batch of the same check in once", async () => {
        const t = (current = harness());
        const siteId = await site(t);
        const runId = await t.run((ctx) => ctx.db.insert("runs", { findings: [], organizationId: ORG, siteId, siteVerified: true, startedAt: ctx.now, state: "running", trigger: "schedule" }));
        const args = { organizationId: ORG, pages: [page("/", { title: "Neu" })], runId, siteId, version: 1 };

        await t.run((ctx) => ctx.runMutation(changes.record, args));
        await t.run((ctx) => ctx.runMutation(changes.record, args));

        expect(await changesOf(t)).toHaveLength(1);
        expect((await factsOf(t))[0]?.title).toHaveLength(2);
    });

    it("keeps nothing for a plan without alerts", async () => {
        const t = (current = harness());
        const siteId = await site(t, { pages: [page()] }, { plan: "free", recipients: [] });

        await check(t, siteId, { pages: [page("/", { title: "Neu" })] });

        expect(await factsOf(t)).toHaveLength(0);
        expect(await changesOf(t)).toHaveLength(0);
    });

    it("keeps at most three states of a fact", async () => {
        const t = (current = harness());
        const siteId = await site(t, { pages: [page("/", { title: "1" })] });

        for (const title of ["2", "3", "4", "5"]) {
            // eslint-disable-next-line no-await-in-loop -- one check after the other
            await check(t, siteId, { pages: [page("/", { title })] });
        }

        expect((await factsOf(t))[0]?.title.map((state) => state.value)).toStrictEqual(["5", "4", "3"]);
    });
});

describe("the texts of the privacy policy and the imprint", () => {
    const edited = ["Datenschutz", "Wir speichern Ihre IP-Adresse.", "Stand: 5.12.2026"];

    it("finds the lines that were added and removed, with the date line left out", async () => {
        const t = (current = harness());
        const siteId = await site(t, { texts: [text("privacy", PRIVACY)] });

        await check(t, siteId, { texts: [text("privacy", edited)] });

        const [found] = await changesOf(t);

        expect(found).toMatchObject({ added: ["Wir speichern Ihre IP-Adresse."], addedCount: 1, kind: "privacy", removed: ["Wir speichern nichts."], removedCount: 1, url: `${HOST}/datenschutz` });
        expect(found?.fromAt).toBeLessThan(found?.toAt ?? 0);
    });

    it("finds nothing when only the date line changed, and nothing for an owner's pattern that takes the changed line out", async () => {
        const t = (current = harness());
        const siteId = await site(t, { texts: [text("privacy", PRIVACY)] });

        await check(t, siteId, { texts: [text("privacy", ["Datenschutz", "Wir speichern nichts.", "Stand: 9.12.2026"])] });

        expect(await changesOf(t)).toHaveLength(0);

        await t.mutation(changes.setSettings, { ...SETTINGS, ignore: ["^Wir speichern"], siteId });
        await check(t, siteId, { texts: [text("privacy", edited)] });

        expect(await changesOf(t)).toHaveLength(0);
    });

    it("with additions only, tells an added line and not a removed one", async () => {
        const t = (current = harness());
        const siteId = await site(t, { texts: [text("privacy", PRIVACY)] });

        await t.mutation(changes.setSettings, { ...SETTINGS, privacy: "additions", siteId });
        await check(t, siteId, { texts: [text("privacy", ["Datenschutz"])] });

        expect(await changesOf(t)).toHaveLength(0);

        await check(t, siteId, { texts: [text("privacy", ["Datenschutz", "Neu."])] });

        expect((await changesOf(t)).map((change) => change.addedCount)).toStrictEqual([1]);
    });

    it("with removals only, tells a removed line and not an added one", async () => {
        const t = (current = harness());
        const siteId = await site(t, { texts: [text("imprint", ["Impressum", "Muster GmbH"])] });

        await t.mutation(changes.setSettings, { ...SETTINGS, imprint: "removals", siteId });
        await check(t, siteId, { texts: [text("imprint", ["Impressum", "Muster GmbH", "Tel. 1"])] });

        expect(await changesOf(t)).toHaveLength(0);

        await check(t, siteId, { texts: [text("imprint", ["Impressum"])] });

        expect((await changesOf(t)).map((change) => [change.kind, change.removedCount])).toStrictEqual([["imprint", 2]]);
    });

    it("keeps the last three versions of each text and no more", async () => {
        const t = (current = harness());
        const siteId = await site(t, { texts: [text("privacy", ["v1"])] });

        for (const version of ["v2", "v3", "v4", "v5"]) {
            // eslint-disable-next-line no-await-in-loop -- one check after the other
            await check(t, siteId, { texts: [text("privacy", [version])] });
        }

        const kept = await t.run((ctx) => ctx.db.query("legal_texts").collect());

        expect(kept.map((row) => row.lines).sort()).toStrictEqual(["v3", "v4", "v5"]);
    });

    it("leaves the last text alone when a check did not read the page, and compares the next one with it", async () => {
        const t = (current = harness());
        const siteId = await site(t, { texts: [text("privacy", PRIVACY)] });

        await check(t, siteId, { pages: [page()] });
        await check(t, siteId, { texts: [text("privacy", edited)] });

        expect((await changesOf(t)).map((change) => change.kind)).toStrictEqual(["privacy"]);
    });

    it("shows the whole diff while both versions are kept, and the kept excerpt once one is gone", async () => {
        const t = (current = harness());
        const siteId = await site(t, { texts: [text("privacy", PRIVACY)] });

        await check(t, siteId, { texts: [text("privacy", edited)] });

        const [found] = await changesOf(t);
        const whole = await t.query(changes.textDiff, { changeId: found!._id });

        expect(whole.isComplete).toBe(true);
        expect(JSON.stringify(whole.parts)).toContain("Wir speichern Ihre IP-Adresse.");

        for (const lines of [["x1"], ["x2"], ["x3"]]) {
            // eslint-disable-next-line no-await-in-loop -- one check after the other
            await check(t, siteId, { texts: [text("privacy", lines)] });
        }

        const excerpt = await t.query(changes.textDiff, { changeId: found!._id });

        expect(excerpt.isComplete).toBe(false);
        expect(JSON.stringify(excerpt.parts)).toContain("Wir speichern nichts.");
    });
});

describe("the alert of a check with changes", () => {
    it("is mailed with before and after and the link to the changes, and goes to a channel with the link, as one message", async () => {
        const t = (current = harness());
        const siteId = await site(t);

        world.dns.set("hooks.slack.com", { A: ["34.200.1.1"] });
        world.answers.set("hooks.slack.com", 200);
        await t.action(alertChannels.add, { kind: "slack", siteId: null, url: "https://hooks.slack.com/services/T000/B000/SLACKSECRETTOKEN" });

        const { queued, runId } = await check(t, siteId, { pages: [page("/", { title: "Neuer Titel" })] });

        expect(queued).toBe(1);
        await t.action(callDeliver, t.queues.sent("alertQueue")[0]!.body as never);

        expect(sentMail).toHaveLength(1);
        expect(sentMail[0]?.subject).toBe("kunde.example.de: 1 geänderte Seite");
        expect(sentMail[0]?.text).toContain("Titel: „Start“ → „Neuer Titel“");
        expect(sentMail[0]?.text).toContain(`https://app.example/sites/${String(siteId)}/changes`);
        expect(world.posts).toHaveLength(1);
        expect(world.posts[0]?.body).toContain("1 geänderte Seite");
        expect(world.posts[0]?.body).toContain(`https://app.example/sites/${String(siteId)}/changes`);
        expect(runId).toBeDefined();
    });

    it("is sent for the changes alone when a change of rules keeps the findings back, and says nothing of the findings", async () => {
        const t = (current = harness());
        const siteId = await site(t);
        const result = await check(t, siteId, { pages: [page("/", { title: "Neuer Titel" })], rulesVersion: 4 });

        expect(result.queued).toBe(1);

        await t.action(callDeliver, t.queues.sent("alertQueue")[0]!.body as never);

        expect(sentMail[0]?.subject).toBe("kunde.example.de: 1 geänderte Seite");
    });

    it("is not queued for a site with no recipient and no channel", async () => {
        const t = (current = harness());
        const siteId = await site(t, { pages: [page()] }, { recipients: [] });
        const result = await check(t, siteId, { pages: [page("/", { title: "Neu" })] });

        expect(result.queued).toBe(0);
        expect(await changesOf(t)).toHaveLength(1);
    });

    it("is not queued when the kind of the change is off, and not for a check that found nothing", async () => {
        const t = (current = harness());
        const siteId = await site(t);

        await t.mutation(changes.setSettings, { ...SETTINGS, siteId, title: false });

        expect((await check(t, siteId, { pages: [page("/", { title: "Neu" })] })).queued).toBe(0);
        expect((await check(t, siteId, { pages: [page("/", { title: "Neu" })] })).queued).toBe(0);
    });

    it("reaches the channels once, however often the mail fails, and the mail when the service is back", async () => {
        const t = (current = harness());
        const siteId = await site(t);

        world.dns.set("hooks.slack.com", { A: ["34.200.1.1"] });
        world.answers.set("hooks.slack.com", 200);
        await t.action(alertChannels.add, { kind: "slack", siteId: null, url: "https://hooks.slack.com/services/T000/B000/SLACKSECRETTOKEN" });
        await check(t, siteId, { pages: [page("/", { title: "Neuer Titel" })] });

        const message = t.queues.sent("alertQueue")[0]!.body as never;

        mailControl.failAfter = 0;
        await expect(t.action(callDeliver, message)).rejects.toThrow("the mail service is down");
        await expect(t.action(callDeliver, message)).rejects.toThrow("the mail service is down");

        expect(world.posts).toHaveLength(1);
        expect(world.posts[0]?.body).toContain("Titel: „Start“ → „Neuer Titel“");

        mailControl.failAfter = undefined;
        await t.action(callDeliver, message);

        expect(sentMail).toHaveLength(1);
        expect(world.posts).toHaveLength(1);
    });

    it("cuts a chat message of thirty changed pages to its limit and keeps the link", async () => {
        const t = (current = harness());
        const siteId = await site(t, { pages: Array.from({ length: 30 }, (_, index) => page(`/seite-${index}`, { title: `Alt ${"y".repeat(150)} ${index}` })) });

        world.dns.set("discord.com", { A: ["34.200.1.1"] });
        world.answers.set("discord.com", 200);
        await t.action(alertChannels.add, { kind: "discord", siteId: null, url: "https://discord.com/api/webhooks/123456/DISCORDSECRETTOKEN" });
        await check(t, siteId, { pages: Array.from({ length: 30 }, (_, index) => page(`/seite-${index}`, { title: `Neu ${"z".repeat(150)} ${index}` })) });
        await t.action(callDeliver, t.queues.sent("alertQueue")[0]!.body as never);

        const content = (JSON.parse(world.posts[0]?.body ?? "{}") as { content: string }).content;

        expect(content.length).toBeLessThanOrEqual(2000);
        expect(content).toContain("30 geänderte Seiten");
        expect(content.endsWith(`<https://app.example/sites/${String(siteId)}/changes>`)).toBe(true);
    });
});

describe("the settings of a site", () => {
    it("are saved by an owner or an admin, with the plain patterns trimmed", async () => {
        const t = (current = harness());
        const siteId = await site(t);

        await t.mutation(changes.setSettings, { ...SETTINGS, ignore: ["  ^Kontakt  ", "_ga_"], privacy: "additions", siteId, title: false });

        expect(await t.query(changes.settings, { siteId })).toMatchObject({ allowed: true, ignore: ["^Kontakt", "_ga_"], imprint: "any", privacy: "additions", title: false });

        const admin = t.withIdentity({ ...owner, orgRole: "admin", userId: "u2" });

        await admin.mutation(changes.setSettings, { ...SETTINGS, siteId });
        expect((await t.query(changes.settings, { siteId })).title).toBe(true);
    });

    it("are refused for a member and a viewer, and readable by both", async () => {
        const t = (current = harness());
        const siteId = await site(t);

        for (const orgRole of ["member", "viewer"]) {
            const other = t.withIdentity({ ...owner, orgRole, userId: "u3" });

            // eslint-disable-next-line no-await-in-loop -- one role after the other
            await expect(other.mutation(changes.setSettings, { ...SETTINGS, siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
            // eslint-disable-next-line no-await-in-loop -- see above
            expect((await other.query(changes.settings, { siteId })).title).toBe(true);
        }
    });

    it("refuse an empty pattern, one over 200 characters, and more than 20", async () => {
        const t = (current = harness());
        const siteId = await site(t);

        await expect(t.mutation(changes.setSettings, { ...SETTINGS, ignore: [" "], siteId })).rejects.toMatchObject({ code: "VALIDATION_ERROR", message: "ignore: a pattern must not be empty" });
        await expect(t.mutation(changes.setSettings, { ...SETTINGS, ignore: ["x".repeat(201)], siteId })).rejects.toMatchObject({ code: "VALIDATION_ERROR", message: "ignore: a pattern is at most 200 characters" });
        await expect(t.mutation(changes.setSettings, { ...SETTINGS, ignore: Array.from({ length: 21 }, (_, index) => `p${index}`), siteId })).rejects.toMatchObject({ code: "VALIDATION_ERROR", message: "ignore: at most 20 patterns" });
        await t.mutation(changes.setSettings, { ...SETTINGS, ignore: Array.from({ length: 20 }, (_, index) => `p${index}`.padEnd(200, "x")), siteId });
    });

    it("are refused on a plan without alerts", async () => {
        const t = (current = harness());
        const siteId = await site(t, { pages: [page()] }, { plan: "free", recipients: [] });

        await expect(t.mutation(changes.setSettings, { ...SETTINGS, siteId })).rejects.toThrow(/Pro and Agency/);
        await expect(t.query(changes.list, { siteId })).resolves.toMatchObject({ allowed: false });
    });

    it("are not found for a site, or a change, that says it belongs to another organisation, though it is stored on the caller's shard", async () => {
        const t = (current = harness());
        const siteId = await site(t, { texts: [text("privacy", PRIVACY)] });

        await check(t, siteId, { texts: [text("privacy", ["Datenschutz", "Wir speichern Ihre IP-Adresse.", "Stand: 5.12.2026"])] });

        const [change] = await changesOf(t);

        await t.run((ctx) => ctx.db.patch("page_changes", change!._id, { organizationId: "org_2" }));

        const other = await t.run((ctx) =>
            ctx.db.insert("sites", {
                address: "https://fremd.example.de",
                cadence: "weekly",
                createdAt: 1,
                createdBy: "u9",
                host: "fremd.example.de",
                language: "de",
                minAlertSeverity: "low",
                name: "Fremd",
                organizationId: "org_2",
                paused: false,
                recipients: [],
                verification: { state: "verified", token: "t" },
            }),
        );

        await expect(t.query(changes.list, { siteId: other })).rejects.toMatchObject({ code: "NOT_FOUND" });
        await expect(t.query(changes.settings, { siteId: other })).rejects.toMatchObject({ code: "NOT_FOUND" });
        await expect(t.mutation(changes.setSettings, { ...SETTINGS, siteId: other })).rejects.toMatchObject({ code: "NOT_FOUND" });
        await expect(t.query(changes.textDiff, { changeId: change!._id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("list the changes of a site, newest first, and of one run, and say what is compared", async () => {
        const t = (current = harness());
        const siteId = await site(t, { pages: [page(), page("/b")], texts: [text("privacy", PRIVACY), text("imprint", ["Impressum"])] });
        const first = await check(t, siteId, { pages: [page("/", { title: "Zwei" })] });

        await check(t, siteId, { pages: [page("/", { title: "Drei" })] });

        const all = await t.query(changes.list, { siteId });

        expect(all.changes.map((change) => change.after)).toStrictEqual(["Drei", "Zwei"]);
        expect(all.watched).toStrictEqual({ pages: 2, texts: 2 });
        expect((await t.query(changes.list, { runId: first.runId, siteId })).changes.map((change) => change.after)).toStrictEqual(["Zwei"]);
    });
});

describe("erasure", () => {
    const rowsOf = async (t: Harness) => ({
        changes: (await changesOf(t)).length,
        facts: (await factsOf(t)).length,
        texts: (await t.run((ctx) => ctx.db.query("legal_texts").collect())).length,
    });

    const filled = async (t: Harness) => {
        const siteId = await site(t, { pages: [page(), page("/b")], texts: [text("privacy", PRIVACY), text("imprint", ["Impressum"])] });

        await check(t, siteId, { pages: [page("/", { title: "Neu" }), page("/b")], texts: [text("privacy", ["Datenschutz", "Anders."])] });

        return siteId;
    };

    it("takes the facts, texts and changes of a site with the site", async () => {
        const t = (current = harness());
        const siteId = await filled(t);

        expect(await rowsOf(t)).toStrictEqual({ changes: 2, facts: 2, texts: 3 });

        await t.mutation(sites.remove, { siteId });
        await t.scheduler.advance(1000);
        await t.scheduler.advance(1000);

        expect(await rowsOf(t)).toStrictEqual({ changes: 0, facts: 0, texts: 0 });
    });

    it("takes them with the organisation", async () => {
        const t = (current = harness());

        await filled(t);

        const erase = lunoraTest(schema, { functions: { "privacy:eraseOrganization": privacy.eraseOrganization }, shardKey: ORG });

        expect(erase).toBeDefined();
        erase.close();
        await t.run((ctx) => ctx.runMutation(privacy.eraseOrganization, { organizationId: ORG }));

        expect(await rowsOf(t)).toStrictEqual({ changes: 0, facts: 0, texts: 0 });
    });

    it("drops the changes older than the plan keeps, and never the facts of a page the checks read rarely", async () => {
        const t = (current = harness());
        const siteId = await site(t, { pages: [page(), page("/selten", { title: "Alt" })] });

        await check(t, siteId, { pages: [page("/", { title: "Neu" })] });
        expect(await changesOf(t)).toHaveLength(1);

        // The pro plan keeps a year of runs. A page that was not read for a year and more still has the facts it had.
        vi.setSystemTime(Date.now() + 400 * DAY);
        await check(t, siteId, { pages: [page("/", { title: "Neu" })] });
        expect(await changesOf(t)).toHaveLength(0);
        expect((await factsOf(t)).map((row) => row.url).sort()).toStrictEqual([`${HOST}/`, `${HOST}/selten`]);

        // Read again, it is compared with what was read of it then, not taken as a first sight.
        await check(t, siteId, { pages: [page("/selten", { title: "Neu" })] });
        expect((await changesOf(t)).map((change) => [change.url, change.before, change.after])).toStrictEqual([[`${HOST}/selten`, "Alt", "Neu"]]);
    });

    it("drops the facts of a page when it leaves the site's page list", async () => {
        const t = (current = harness());
        const siteId = await site(t, { pages: [page("/", {}), page("/weg")] });
        const key = `${HOST}/weg`.replace("https://", "");

        await t.run(async (ctx) => {
            await ctx.db.insert("site_inventory", { firstSeenAt: 1, key, lastAttemptedAt: 1, lastCheckedAt: 1, missedAt: 1, organizationId: ORG, section: "/", siteId, url: `${HOST}/weg` });
            await ctx.runMutation(inventory.miss, { discovery: 2, keys: [key], organizationId: ORG, siteId });
        });

        expect((await factsOf(t)).map((row) => row.url)).toStrictEqual([`${HOST}/`]);
    });
});

describe("a check through the engine", () => {
    const settle = async (t: Harness): Promise<void> => {
        for (let round = 0; round < 3; round += 1) {
            // eslint-disable-next-line no-await-in-loop -- the scheduler runs one round after the other
            await t.scheduler.advance(1000);
        }
    };

    const nextRun = async (t: Harness): Promise<void> => {
        vi.setSystemTime(Date.now() + 8 * DAY);
        await t.scheduler.advance(8 * DAY);
        await settle(t);
    };

    const verified = async (t: Harness) => {
        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "pro" }));

        const siteId = await t.mutation(sites.create, { address: "kunde.example.de", cadence: "weekly", language: "de", minAlertSeverity: "medium", recipients: ["a@example.de"] });

        tokens.set("kunde.example.de", (await t.query(sites.get, { siteId })).site.verification.token);
        await t.action(verification.check, { siteId });

        return siteId;
    };

    const facts = (title: string, privacy: string[] = PRIVACY) => {
        return { pages: [page("/", { title })], texts: [text("privacy", privacy)], version: 1 };
    };

    it("takes the facts of the engine's answer in, and finds what changed in the next check, which is alerted", async () => {
        const t = (current = harness());

        engine.facts = facts("Start");

        const siteId = await verified(t);

        await settle(t);

        // The first check kept the facts and found nothing.
        expect(await factsOf(t)).toHaveLength(1);
        expect(await t.run((ctx) => ctx.db.query("legal_texts").collect())).toHaveLength(1);
        expect(await changesOf(t)).toHaveLength(0);
        expect(t.queues.sent("alertQueue")).toHaveLength(0);

        engine.facts = facts("Neuer Titel", ["Datenschutz", "Wir speichern Ihre IP-Adresse."]);
        await nextRun(t);

        expect((await changesOf(t)).map((change) => [change.kind, change.siteId]).sort()).toStrictEqual([
            ["privacy", siteId],
            ["title", siteId],
        ]);
        expect(t.queues.sent("alertQueue")).toHaveLength(1);
    });

    it("finishes a check whose answer holds no usable facts, and compares nothing", async () => {
        const t = (current = harness());

        engine.facts = { pages: "kaputt", texts: [], version: 1 };
        await verified(t);
        await settle(t);

        const finished = await t.run((ctx) => ctx.db.query("runs").collect());

        expect(finished.map((run) => run.state)).toContain("complete");
        expect(await factsOf(t)).toHaveLength(0);
    });

    it("finishes a check whose engine sends no facts at all, as an older engine does", async () => {
        const t = (current = harness());

        await verified(t);
        await settle(t);

        expect((await t.run((ctx) => ctx.db.query("runs").collect())).map((run) => run.state)).toContain("complete");
        expect(await factsOf(t)).toHaveLength(0);
    });
});
