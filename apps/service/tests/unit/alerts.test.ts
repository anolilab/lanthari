import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as alertChannels from "../../lunora/alert-channels";

import * as alerts from "../../lunora/alerts";
import { verify } from "../../lunora/lib/signing";
import { PURPOSE } from "../../lunora/lib/unsubscribe";
import schema from "../../lunora/schema";
import * as runs from "../../lunora/runs";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { report } from "../support/report";
import { callDeliver, countStub, internal as internalRefs, mailControl, noteHostStub, sentMail } from "../support/internal-shim";

// The owners are read from better-auth, which a unit test has none of.
vi.mock("../../lunora/lib/org-emails", () => ({ memberEmails: async () => [], ownersAndAdmins: async () => ({ emails: ["owner@example.de"], name: "Org" }) }));

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const engine = { next: report() as unknown, status: 200 };
const tokens = new Map<string, string>();

/** What the network answers for the alert channels: addresses for names, a status per host, and what was posted. */
const world = {
    answers: new Map<string, number>(),
    deliveries: [] as { body: string; headers: Record<string, string>; url: string }[],
    dns: new Map<string, { A?: string[]; AAAA?: string[] }>(),
    posts: [] as { body: string; url: string }[],
    webhookStatus: 200,
};

const network = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));

    if (url.hostname === "engine.test" && url.pathname === "/deliver") {
        world.deliveries.push(JSON.parse(String(init?.body)) as never);

        return Response.json({ status: world.webhookStatus });
    }

    if (url.hostname === "engine.test") {
        return engine.status === 200 ? Response.json({ ms: 1, report: engine.next }) : new Response("down", { status: engine.status });
    }

    if (url.hostname === "cloudflare-dns.com") {
        const type = url.searchParams.get("type");
        const entry = world.dns.get(url.searchParams.get("name") ?? "");

        if (type === "A" || type === "AAAA") {
            return entry === undefined ? Response.json({ Status: 3 }) : Response.json({ Answer: (entry[type] ?? []).map((data) => ({ data, type: type === "A" ? 1 : 28 })), Status: 0 });
        }

        return Response.json({ Status: 0 });
    }

    if (world.answers.has(url.hostname)) {
        world.posts.push({ body: String(init?.body), url: String(input) });

        return new Response(null, { status: world.answers.get(url.hostname) });
    }

    const token = tokens.get(url.hostname);

    return url.pathname === "/" && token
        ? new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head></html>`, { headers: { "content-type": "text/html" } })
        : new Response("nope", { status: 404 });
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
    "mail:sendEmail",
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

const harness = (overrides: Record<string, unknown> = {}) =>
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
            "metrics:increment": countStub,
            "referrals:noteHost": noteHostStub,
            "trials:noteHost": noteHostStub,
            ...overrides,
        } as never,
        queues: ["alertQueue"],
        shardKey: ORG,
    }).withIdentity(owner);

type Harness = ReturnType<typeof harness>;
let current: Harness | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T10:00:00Z"));
    engine.next = report();
    engine.status = 200;
    tokens.clear();
    sentMail.length = 0;
    mailControl.failAfter = undefined;
    mailControl.failNext = 0;
    world.answers.clear();
    world.deliveries.length = 0;
    world.dns.clear();
    world.posts.length = 0;
    world.webhookStatus = 200;
});

let restore: (() => void) | undefined;

afterEach(() => {
    restore?.();
    restore = undefined;
    current?.close();
    vi.useRealTimers();
});

const settle = async (t: Harness): Promise<void> => {
    for (let round = 0; round < 3; round += 1) {
        await t.scheduler.advance(1000);
    }
};

const nextRun = async (t: Harness): Promise<void> => {
    vi.setSystemTime(Date.now() + 8 * 24 * 3_600_000);
    await t.scheduler.advance(8 * 24 * 3_600_000);
    await settle(t);
};

const alertSite = async (t: Harness, options: { address?: string; minAlertSeverity?: "high" | "low" | "medium"; plan?: string; recipients?: string[] } = {}) => {
    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: options.plan ?? "pro" }));

    const siteId = await t.mutation(sites.create, {
        address: options.address ?? "kunde.example.de",
        cadence: options.plan === "free" ? "monthly" : "weekly",
        language: "de",
        minAlertSeverity: options.minAlertSeverity ?? "medium",
        recipients: options.plan === "free" ? [] : (options.recipients ?? ["a@example.de"]),
    });

    tokens.set(options.address ?? "kunde.example.de", (await t.query(sites.get, { siteId })).site.verification.token);
    await t.action(verification.check, { siteId });
    engine.next = report({ findings: [{ observation: "Alt `x`", ruleId: "old", severity: "medium" }] });
    await settle(t);

    return siteId;
};

const withNew = (severity: string, rulesVersion = 3) =>
    report({ findings: [{ observation: "Alt `x`", ruleId: "old", severity: "medium" }, { observation: "Neu `y`", ruleId: "fresh", severity }], rulesVersion });

describe("alert queueing", () => {
    it("the first run is the baseline: nothing is sent for what was already there", async () => {
        const t = (current = harness());

        await alertSite(t);

        expect(t.queues.sent("alertQueue")).toHaveLength(0);
    });

    it("a new finding at or above the minimum severity queues one message; a repeat of it queues none", async () => {
        const t = (current = harness());
        const siteId = await alertSite(t);

        engine.next = withNew("high");
        await nextRun(t);

        expect(t.queues.sent("alertQueue")).toHaveLength(1);
        expect(t.queues.sent("alertQueue")[0]?.body).toMatchObject({ kind: "findings", siteId: String(siteId) });

        await nextRun(t);

        expect(t.queues.sent("alertQueue")).toHaveLength(1);
    });

    it("a new finding below the site's minimum severity queues nothing", async () => {
        const t = (current = harness());

        await alertSite(t, { minAlertSeverity: "high" });
        engine.next = withNew("low");
        await nextRun(t);

        expect(t.queues.sent("alertQueue")).toHaveLength(0);
    });

    it("a rules-version change queues nothing: the new finding may come from the rules", async () => {
        const t = (current = harness());

        await alertSite(t);
        engine.next = withNew("high", 4);
        await nextRun(t);

        expect(t.queues.sent("alertQueue")).toHaveLength(0);
    });

    it("a failing site notices once, not once per failed run", async () => {
        const t = (current = harness());

        await alertSite(t);
        engine.status = 503;
        await nextRun(t);
        await nextRun(t);
        await nextRun(t);

        expect(t.queues.sent("alertQueue").map((message) => (message.body as { kind: string }).kind)).toEqual(["failed"]);

        engine.status = 200;
        await nextRun(t);
        engine.status = 503;
        await nextRun(t);

        expect(t.queues.sent("alertQueue")).toHaveLength(2);
    });

    it("the free plan has no alerts", async () => {
        const t = (current = harness());
        const siteId = await alertSite(t, { plan: "free" });

        engine.next = withNew("high");
        await t.mutation(runs.start, { siteId });
        await settle(t);

        expect(t.queues.sent("alertQueue")).toHaveLength(0);
    });
});

describe("delivery", () => {
    const queued = async (t: Harness) => {
        const siteId = await alertSite(t, { recipients: ["a@example.de", "b@example.de"] });

        engine.next = withNew("high");
        await nextRun(t);

        return { message: t.queues.sent("alertQueue")[0]!.body as never, siteId };
    };

    it("sends one mail per recipient with the observation, the report link and a signed unsubscribe link", async () => {
        const t = (current = harness());
        const { message } = await queued(t);

        await t.action(callDeliver, message);

        expect(sentMail.map((mail) => mail.to)).toEqual(["a@example.de", "b@example.de"]);

        const first = sentMail[0]!;
        const link = /https:\/\/app\.example\/unsubscribe\?\S+/.exec(first.text ?? "")?.[0] as string;
        const params = new URL(link).searchParams;

        expect(first.subject).toBe("kunde.example.de: 1 neue Beobachtung");
        expect(first.text).toContain("(hoch)");
        expect(first.text).toContain("https://app.example/sites/");
        expect(first.headers?.["List-Unsubscribe"]).toContain("/unsubscribe?");
        expect(await verify("test-secret", params.get("sig") as string, PURPOSE, params.get("o") as string, params.get("s") as string, params.get("e") as string)).toBe(true);

        // The feed says an alert went to two people, and never to whom.
        const feed = await t.run(async (ctx) => ctx.db.query("saas_activity").collect());
        const sent = feed.filter((row) => row.action === "alert.sent");

        expect(sent).toHaveLength(1);
        expect(sent[0]).toMatchObject({ actorId: "system", meta: { kind: "findings", recipients: 2 }, subjectType: "site" });
        expect(JSON.stringify(feed)).not.toContain("@example.de");
        // The run that raised it finished with its own entry.
        expect(feed.some((row) => row.action === "run.finished" && row.actorId === "system")).toBe(true);
    });

    it("a redelivered queue message sends nothing twice", async () => {
        const t = (current = harness());
        const { message } = await queued(t);

        await t.action(callDeliver, message);
        await t.action(callDeliver, message);

        expect(sentMail).toHaveLength(2);
    });

    it("an unsubscribed recipient gets no mail", async () => {
        const t = (current = harness());
        const { message, siteId } = await queued(t);

        await t.run((ctx) => ctx.runMutation(alerts.unsubscribe, { email: "a@example.de", organizationId: ORG, siteId }));
        await t.action(callDeliver, message);

        expect(sentMail.map((mail) => mail.to)).toEqual(["b@example.de"]);
    });

    it("a downgrade between the run and the mail stops it", async () => {
        const t = (current = harness());
        const { message } = await queued(t);

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 5, organizationId: ORG, plan: "free" }));
        await t.action(callDeliver, message);

        expect(sentMail).toHaveLength(0);
    });
});

describe("delivery to channels", () => {
    const PUBLIC = { A: ["34.200.1.1"] };
    const SLACK = "https://hooks.slack.com/services/T000/B000/SLACKSECRETTOKEN";
    const DISCORD = "https://discord.com/api/webhooks/123456/DISCORDSECRETTOKEN";
    const HOOK = "https://hooks.customer.dev/lanthari-path-secret";
    const TELEGRAM = { chatId: "-1001234567890", token: "123456789:AAEhBOweik6ad7vcR5XBqrZpZQ_vF3jAbCd" };

    const wire = (): void => {
        for (const host of ["hooks.slack.com", "discord.com", "hooks.customer.dev", "api.telegram.org"]) {
            world.dns.set(host, PUBLIC);
            world.answers.set(host, 200);
        }
    };

    const add = async (t: Harness, args: { chatId?: string; kind: "discord" | "slack" | "telegram" | "webhook"; siteId?: never; token?: string; url?: string }) =>
        t.action(alertChannels.add, { siteId: null, ...args });

    /** A site with the given recipients and channels, one new high finding on its next run, and the alert queued for it. */
    const queued = async (t: Harness, recipients: string[], channels: Parameters<typeof add>[1][]) => {
        wire();

        const siteId = await alertSite(t, { recipients });

        for (const channel of channels) {
            // eslint-disable-next-line no-await-in-loop -- a few channels, one after another
            await add(t, channel);
        }

        engine.next = withNew("high");
        await nextRun(t);

        return { message: t.queues.sent("alertQueue")[0]!.body as never, siteId };
    };

    it("alerts a site that has a channel and no recipients, and sends no mail", async () => {
        const t = (current = harness());
        const { message } = await queued(t, [], [{ kind: "slack", url: SLACK }]);

        await t.action(callDeliver, message);

        expect(sentMail).toHaveLength(0);
        expect(world.posts).toHaveLength(1);
        expect(world.posts[0]?.url).toBe(SLACK);
        expect(JSON.parse(world.posts[0]?.body ?? "")).toMatchObject({ blocks: expect.any(Array) });
        expect(world.posts[0]?.body).toContain("1 neue Beobachtung");
    });

    it("sends the mail and every channel, once: a redelivered queue message sends nothing twice", async () => {
        const t = (current = harness());
        const { message } = await queued(t, ["a@example.de"], [{ kind: "slack", url: SLACK }, { kind: "discord", url: DISCORD }, { kind: "webhook", url: HOOK }, { kind: "telegram", ...TELEGRAM }]);

        await t.action(callDeliver, message);
        await t.action(callDeliver, message);

        expect(sentMail).toHaveLength(1);
        expect(world.posts.map((post) => new URL(post.url).hostname).sort()).toEqual(["api.telegram.org", "discord.com", "hooks.slack.com"]);
        expect(world.deliveries).toHaveLength(1);
        expect(world.deliveries[0]?.url).toBe(HOOK);

        const feed = await t.run(async (ctx) => ctx.db.query("saas_activity").collect());

        expect(feed.filter((row) => row.action === "alert.sent" && (row.meta as { channel?: string }).channel !== undefined).map((row) => (row.meta as { channel: string }).channel).sort()).toEqual(["discord", "slack", "telegram", "webhook"]);
        // The feed names the kind of channel, never where it goes.
        expect(JSON.stringify(feed)).not.toContain("SECRETTOKEN");
        expect(JSON.stringify(feed)).not.toContain("lanthari-path-secret");
    });

    it("a mail that fails on every attempt does not silence the channels: they get the alert once, however often the mail is retried", async () => {
        const t = (current = harness());
        const { message } = await queued(t, ["a@example.de"], [{ kind: "slack", url: SLACK }]);

        mailControl.failAfter = 0;
        await expect(t.action(callDeliver, message)).rejects.toThrow("the mail service is down");
        expect(world.posts).toHaveLength(1);

        await expect(t.action(callDeliver, message)).rejects.toThrow("the mail service is down");
        await expect(t.action(callDeliver, message)).rejects.toThrow("the mail service is down");
        expect(world.posts).toHaveLength(1);
        expect(sentMail).toHaveLength(0);

        // The mail's claim was given back each time, so it goes out when the mail service is back, and the channels are not sent again.
        mailControl.failAfter = undefined;
        await t.action(callDeliver, message);
        expect(sentMail).toHaveLength(1);
        expect(world.posts).toHaveLength(1);
    });

    it("channels that fail leave the mail alone, and a retry sends neither again", async () => {
        const t = (current = harness());
        const { message } = await queued(t, ["a@example.de"], [{ kind: "slack", url: SLACK }]);

        world.answers.set("hooks.slack.com", 500);
        await expect(t.action(callDeliver, message)).resolves.toMatchObject({ sent: 1 });
        await t.action(callDeliver, message);

        expect(sentMail).toHaveLength(1);
        expect(world.posts).toHaveLength(1);
    });

    it("a crash on the channel side after the mail went out: the retry sends the channels and not the mail again", async () => {
        // The reference the action calls, with its handler swapped for one that fails once, as the storage might.
        const ref = (internalRefs as never as { alerts: { claimChannels: { handler: (...args: unknown[]) => Promise<unknown> } } }).alerts.claimChannels;
        const original = ref.handler;
        let crashes = 1;

        ref.handler = async (...args: unknown[]) => {
            if (crashes > 0) {
                crashes -= 1;

                throw new Error("storage hiccup");
            }

            return original(...args);
        };
        restore = () => {
            ref.handler = original;
        };

        const t = (current = harness());
        const { message } = await queued(t, ["a@example.de"], [{ kind: "slack", url: SLACK }]);

        await expect(t.action(callDeliver, message)).rejects.toThrow("storage hiccup");
        expect(sentMail).toHaveLength(1);
        expect(world.posts).toHaveLength(0);

        await t.action(callDeliver, message);
        expect(sentMail).toHaveLength(1);
        expect(world.posts).toHaveLength(1);
    });

    it("a mail that fails part-way still sends the channels, and the retry sends nothing more", async () => {
        const t = (current = harness());
        const { message } = await queued(t, ["a@example.de", "b@example.de"], [{ kind: "slack", url: SLACK }]);

        mailControl.failAfter = 1;
        await expect(t.action(callDeliver, message)).rejects.toThrow("the mail service is down");
        mailControl.failAfter = undefined;

        expect(sentMail.map((mail) => mail.to)).toEqual(["a@example.de"]);
        expect(world.posts).toHaveLength(1);

        await t.action(callDeliver, message);

        expect(sentMail).toHaveLength(1);
        expect(world.posts).toHaveLength(1);
    });

    it("a channel that fails stops neither the mail nor the other channels, and the delivery does not throw", async () => {
        const t = (current = harness());
        const { message } = await queued(t, ["a@example.de"], [{ kind: "slack", url: SLACK }, { kind: "discord", url: DISCORD }]);

        world.answers.set("hooks.slack.com", 500);
        await expect(t.action(callDeliver, message)).resolves.toMatchObject({ sent: 1 });

        expect(sentMail).toHaveLength(1);
        expect(world.posts.map((post) => new URL(post.url).hostname).sort()).toEqual(["discord.com", "hooks.slack.com"]);

        const { channels } = await t.query(alertChannels.list, {});

        expect(channels.find((channel) => channel.kind === "slack")).toMatchObject({ enabled: true, failures: 1, lastStatus: "unavailable" });
        expect(channels.find((channel) => channel.kind === "discord")).toMatchObject({ failures: 0, lastStatus: "ok" });
    });

    it("sends a site's own channel only for that site", async () => {
        const t = (current = harness());

        wire();

        const siteId = await alertSite(t, { recipients: [] });

        await t.action(alertChannels.add, { kind: "slack", siteId: siteId as never, url: SLACK });
        await t.action(alertChannels.add, { kind: "discord", siteId: null, url: DISCORD });
        engine.next = withNew("high");
        await nextRun(t);
        await t.action(callDeliver, t.queues.sent("alertQueue")[0]!.body as never);

        expect(world.posts).toHaveLength(2);
    });

    it("keeps one client's findings out of another client's channel: each site's alert goes to its own channel and the all-site one", async () => {
        const t = (current = harness());

        wire();

        const first = await alertSite(t, { address: "erste.example.de", recipients: [] });
        const second = await alertSite(t, { address: "zweite.example.de", recipients: [] });

        // The second site's first check waits its turn behind the first one's.
        vi.setSystemTime(Date.now() + 4 * 60_000);
        await t.scheduler.advance(4 * 60_000);
        await settle(t);

        await t.action(alertChannels.add, { kind: "slack", siteId: first as never, url: SLACK });
        await t.action(alertChannels.add, { kind: "discord", siteId: second as never, url: DISCORD });
        await t.action(alertChannels.add, { kind: "webhook", siteId: null, url: HOOK });
        engine.next = withNew("high");
        await nextRun(t);

        const messages = t.queues.sent("alertQueue").map((message) => message.body as never as { siteId: string });

        expect(messages).toHaveLength(2);

        for (const message of messages) {
            // eslint-disable-next-line no-await-in-loop -- one delivery after another
            await t.action(callDeliver, message as never);
        }

        const slack = world.posts.filter((post) => post.url === SLACK);
        const discord = world.posts.filter((post) => post.url === DISCORD);

        // The first site's channel got the first site's alert and no other, the second's likewise, and the all-site webhook got both.
        expect(slack).toHaveLength(1);
        expect(slack[0]?.body).toContain(`/sites/${String(first)}/runs/`);
        expect(slack[0]?.body).not.toContain(String(second));
        expect(discord).toHaveLength(1);
        expect(discord[0]?.body).toContain(`/sites/${String(second)}/runs/`);
        expect(discord[0]?.body).not.toContain(String(first));
        expect(world.deliveries.map((delivery) => JSON.parse(delivery.body).site.id).sort()).toEqual([String(first), String(second)].sort());
    });

    it("sends nothing to a channel that is turned off", async () => {
        const t = (current = harness());
        const { message } = await queued(t, ["a@example.de"], [{ kind: "slack", url: SLACK }]);
        const [channel] = (await t.query(alertChannels.list, {})).channels;

        await t.mutation(alertChannels.setEnabled, { channelId: channel!.id as never, enabled: false });
        await t.action(callDeliver, message);

        expect(world.posts).toHaveLength(0);
        expect(sentMail).toHaveLength(1);
    });

    it("an alert is queued for a site whose only way out is a channel, and for none that has neither", async () => {
        const t = (current = harness());

        wire();
        await alertSite(t, { recipients: [] });
        engine.next = withNew("high");
        await nextRun(t);
        expect(t.queues.sent("alertQueue")).toHaveLength(0);

        await add(t, { kind: "slack", url: SLACK });
        engine.next = report({ findings: [{ observation: "Alt `x`", ruleId: "old", severity: "medium" }, { observation: "Neu `y`", ruleId: "fresh", severity: "high" }, { observation: "Noch `z`", ruleId: "newer", severity: "high" }], rulesVersion: 3 });
        await nextRun(t);
        expect(t.queues.sent("alertQueue")).toHaveLength(1);
    });
});

describe("the breaker", () => {
    const SLACK = "https://hooks.slack.com/services/T000/B000/SLACKSECRETTOKEN";
    const setup = async (t: Harness) => {
        world.dns.set("hooks.slack.com", { A: ["34.200.1.1"] });
        world.answers.set("hooks.slack.com", 500);

        await alertSite(t, { recipients: [] });
        await t.action(alertChannels.add, { kind: "slack", siteId: null, url: SLACK });

        return (await t.query(alertChannels.list, {})).channels[0]!.id as never;
    };

    it("turns a channel off after ten failed sends in a row and mails the owners once", async () => {
        const t = (current = harness());
        const channelId = await setup(t);

        for (let send = 1; send <= 9; send += 1) {
            // eslint-disable-next-line no-await-in-loop -- each send is the next failure in a row
            await t.action(alertChannels.test, { channelId });
        }

        expect((await t.query(alertChannels.list, {})).channels[0]).toMatchObject({ enabled: true, failures: 9 });
        expect(sentMail).toHaveLength(0);

        await t.action(alertChannels.test, { channelId });

        expect((await t.query(alertChannels.list, {})).channels[0]).toMatchObject({ enabled: false, failures: 10 });
        expect(sentMail).toHaveLength(1);
        expect(sentMail[0]).toMatchObject({ to: "owner@example.de" });
        expect(sentMail[0]?.subject).toContain("Slack");
        expect(sentMail[0]?.text).not.toContain("SLACKSECRETTOKEN");

        // A channel that is off is not the breaker's to trip again: no second mail.
        await t.action(alertChannels.test, { channelId });
        expect(sentMail).toHaveLength(1);
    });

    it("counts a destination that is gone twice", async () => {
        const t = (current = harness());
        const channelId = await setup(t);

        world.answers.set("hooks.slack.com", 404);

        for (let send = 1; send <= 5; send += 1) {
            // eslint-disable-next-line no-await-in-loop -- each send is the next failure in a row
            await t.action(alertChannels.test, { channelId });
        }

        expect((await t.query(alertChannels.list, {})).channels[0]).toMatchObject({ enabled: false, failures: 10, lastStatus: "gone" });
    });

    it("starts the count again after a delivery, and turning the channel back on clears it", async () => {
        const t = (current = harness());
        const channelId = await setup(t);

        for (let send = 1; send <= 4; send += 1) {
            // eslint-disable-next-line no-await-in-loop -- each send is the next failure in a row
            await t.action(alertChannels.test, { channelId });
        }

        world.answers.set("hooks.slack.com", 200);
        await t.action(alertChannels.test, { channelId });
        expect((await t.query(alertChannels.list, {})).channels[0]).toMatchObject({ failures: 0, lastStatus: "ok" });

        world.answers.set("hooks.slack.com", 500);

        for (let send = 1; send <= 10; send += 1) {
            // eslint-disable-next-line no-await-in-loop -- each send is the next failure in a row
            await t.action(alertChannels.test, { channelId });
        }

        expect((await t.query(alertChannels.list, {})).channels[0]).toMatchObject({ enabled: false });

        await t.mutation(alertChannels.setEnabled, { channelId, enabled: true });
        expect((await t.query(alertChannels.list, {})).channels[0]).toMatchObject({ enabled: true, failures: 0 });
    });
});
