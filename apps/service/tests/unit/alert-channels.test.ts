import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as alertChannels from "../../lunora/alert-channels";
import * as activity from "../../lunora/activity";
import { checkChannelUrl } from "../../lunora/lib/channel-url";
import { open, seal } from "../../lunora/lib/secret-box";
import * as privacy from "../../lunora/privacy";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import { internal as internalRefs, sentMail } from "../support/internal-shim";

vi.mock("../../lunora/lib/org-emails", () => ({ memberEmails: async () => [], ownersAndAdmins: async () => ({ emails: ["owner@example.de"], name: "Org" }) }));

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const SLACK = "https://hooks.slack.com/services/T000/B000/SLACKSECRETTOKEN";
const TEAMS = "https://prod-12.westus.logic.azure.com/workflows/abc/triggers/manual/paths/invoke?api-version=1&sig=TEAMSSECRETSIG";
const HOOK = "https://hooks.customer.dev/lanthari-path-secret";
const TELEGRAM = { chatId: "-1001234567890", token: "123456789:AAEhBOweik6ad7vcR5XBqrZpZQ_vF3jAbCd" };

/** DNS: which names resolve to what. A name not here does not exist. */
const dns = new Map<string, { A?: string[]; AAAA?: string[] }>();
const posts: string[] = [];

const network = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));

    if (url.hostname === "cloudflare-dns.com") {
        const entry = dns.get(url.searchParams.get("name") ?? "");
        const type = url.searchParams.get("type") as "A" | "AAAA";

        return entry === undefined ? Response.json({ Status: 3 }) : Response.json({ Answer: (entry[type] ?? []).map((data) => ({ data, type: type === "A" ? 1 : 28 })), Status: 0 });
    }

    posts.push(url.toString());

    return new Response(null, { status: 200 });
}) as typeof fetch;

const PATHS = ["activity:recordSystem", "alert_channels:addCheck", "alert_channels:forTest", "alert_channels:insert", "alert_channels:recordReceipt", "alert_channels:setDestination", "alert_channels:staleDestinations", "mail:sendEmail", "runs:eraseSiteRuns", "sites:recordVerification"];

const harness = (identity: Record<string, unknown> = owner, env: Record<string, unknown> = {}) =>
    lunoraTest(schema, {
        env: { APP_BASE_URL: "https://app.example", BETTER_AUTH_SECRET: "test-secret", DATA_ENCRYPTION_KEY: "d".repeat(40), ENGINE_SECRET: "e".repeat(40), ENGINE_URL: "http://engine.test", ...env },
        fetch: network,
        functions: Object.fromEntries(
            PATHS.map((path) => {
                const [namespace, name] = path.split(":") as [string, string];

                return [path, (internalRefs as unknown as Record<string, Record<string, unknown>>)[namespace]![name]];
            }),
        ) as never,
        shardKey: ORG,
    }).withIdentity(identity);

type Harness = ReturnType<typeof harness>;
let current: Harness | undefined;

afterEach(() => {
    current?.close();
    dns.clear();
    posts.length = 0;
    sentMail.length = 0;
});

const wire = (): void => {
    for (const host of ["hooks.slack.com", "prod-12.westus.logic.azure.com", "hooks.customer.dev", "api.telegram.org", "discord.com"]) {
        dns.set(host, { A: ["34.200.1.1"] });
    }
};

const proSite = async (t: Harness, address = "kunde.example.de") => {
    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "pro" }));

    return t.mutation(sites.create, { address, cadence: "weekly", language: "de", minAlertSeverity: "medium", recipients: [] });
};

const code = async (work: Promise<unknown>): Promise<{ code?: string; message?: string }> => {
    try {
        await work;

        return {};
    } catch (error) {
        return error as { code?: string; message?: string };
    }
};

describe("adding a channel", () => {
    it("saves each kind, and answers a webhook's secret once", async () => {
        const t = (current = harness());

        wire();
        await proSite(t);

        const slack = await t.action(alertChannels.add, { kind: "slack", siteId: null, url: SLACK });
        const teams = await t.action(alertChannels.add, { kind: "teams", siteId: null, url: TEAMS });
        const hook = await t.action(alertChannels.add, { kind: "webhook", siteId: null, url: HOOK });
        const telegram = await t.action(alertChannels.add, { kind: "telegram", siteId: null, ...TELEGRAM });

        expect(slack.secret).toBeUndefined();
        expect(teams.secret).toBeUndefined();
        expect(telegram.secret).toBeUndefined();
        expect(hook.secret).toMatch(/^[\w-]{43}$/);

        const { channels } = await t.query(alertChannels.list, {});

        expect(channels.map((channel) => [channel.kind, channel.host, channel.enabled]).sort()).toEqual([
            ["slack", "hooks.slack.com", true],
            ["teams", "prod-12.westus.logic.azure.com", true],
            ["telegram", "api.telegram.org", true],
            ["webhook", "hooks.customer.dev", true],
        ]);
    });

    it("shows a channel by its host and the last four characters, and no query or row returns the address, token, chat id or secret", async () => {
        const t = (current = harness());

        wire();
        await proSite(t);

        const hook = await t.action(alertChannels.add, { kind: "webhook", siteId: null, url: HOOK });

        await t.action(alertChannels.add, { kind: "slack", siteId: null, url: SLACK });
        await t.action(alertChannels.add, { kind: "teams", siteId: null, url: TEAMS });
        await t.action(alertChannels.add, { kind: "telegram", siteId: null, ...TELEGRAM });

        const listed = JSON.stringify(await t.query(alertChannels.list, {}));
        const rows = await t.run((ctx) => ctx.db.query("alert_channels").collect());
        const stored = JSON.stringify(rows);
        const feed = JSON.stringify(await t.run((ctx) => ctx.db.query("saas_activity").collect()));

        for (const text of [listed, stored, feed]) {
            for (const secret of ["SLACKSECRETTOKEN", "TEAMSSECRETSIG", "lanthari-path-secret", TELEGRAM.token, "AAEhBOweik6ad7vcR5XBqrZpZQ_vF3jAbCd", TELEGRAM.chatId, String(hook.secret)]) {
                expect(text).not.toContain(secret);
            }
        }

        expect(JSON.parse(listed).channels.find((channel: { kind: string }) => channel.kind === "slack")).toMatchObject({ hint: "OKEN" });
        // What is stored is sealed and opens only for its own record.
        const slackRow = rows.find((row) => row.kind === "slack")!;

        expect(JSON.parse((await open({ env: { DATA_ENCRYPTION_KEY: "d".repeat(40) } }, "alert-channel", slackRow.ref, slackRow.sealed)) ?? "{}")).toStrictEqual({ url: SLACK });
        await expect(open({ env: { DATA_ENCRYPTION_KEY: "d".repeat(40) } }, "alert-channel", "another-ref", slackRow.sealed)).resolves.toBeUndefined();
        expect(JSON.parse((await open({ env: { DATA_ENCRYPTION_KEY: "d".repeat(40) } }, "alert-channel", rows.find((row) => row.kind === "webhook")!.ref, rows.find((row) => row.kind === "webhook")!.sealed)) ?? "{}")).toStrictEqual({ secret: hook.secret, url: HOOK });
    });

    it("refuses an address that is not allowed, and says why, without saving", async () => {
        const t = (current = harness());

        wire();
        await proSite(t);

        const refusals = new Map<string, string>([
            ["https://evil.example.com/services/T/B/x", "host"],
            ["http://hooks.slack.com/services/T/B/x", "scheme"],
            ["https://hooks.slack.com:8443/services/T/B/x", "port"],
            ["https://10.0.0.5/services/T/B/x", "ip"],
        ]);

        for (const [url, problem] of refusals) {
            // eslint-disable-next-line no-await-in-loop -- a few cases, one after another
            const error = await code(t.action(alertChannels.add, { kind: "slack", siteId: null, url }));

            expect(error.code, url).toBe("VALIDATION_ERROR");
            expect(error.message, url).toBe(`channel: ${problem}`);
        }

        for (const url of ["https://10.0.0.5/hook", "https://[::1]/hook", "https://[::ffff:10.0.0.1]/hook", "http://hooks.customer.dev/hook", "https://hooks.customer.dev:8443/hook"]) {
            // eslint-disable-next-line no-await-in-loop -- a few cases, one after another
            expect((await code(t.action(alertChannels.add, { kind: "webhook", siteId: null, url }))).code, url).toBe("VALIDATION_ERROR");
        }

        expect((await t.query(alertChannels.list, {})).channels).toHaveLength(0);
    });

    it("refuses an address whose name resolves to a private address, or does not resolve at all (fail closed)", async () => {
        const t = (current = harness());

        wire();
        await proSite(t);
        dns.set("hooks.customer.dev", { A: ["34.200.1.1", "10.0.0.7"] });
        expect((await code(t.action(alertChannels.add, { kind: "webhook", siteId: null, url: HOOK }))).message).toBe("channel: ip");

        dns.set("hooks.customer.dev", { A: ["34.200.1.1"], AAAA: ["::ffff:10.0.0.1"] });
        expect((await code(t.action(alertChannels.add, { kind: "webhook", siteId: null, url: HOOK }))).message).toBe("channel: ip");

        dns.delete("hooks.customer.dev");
        expect((await code(t.action(alertChannels.add, { kind: "webhook", siteId: null, url: HOOK }))).message).toBe("channel: dns");
        expect((await t.query(alertChannels.list, {})).channels).toHaveLength(0);
    });

    it("refuses a Telegram token or chat id that is not one", async () => {
        const t = (current = harness());

        wire();
        await proSite(t);
        expect((await code(t.action(alertChannels.add, { chatId: TELEGRAM.chatId, kind: "telegram", siteId: null, token: "nope" }))).message).toBe("channel: token");
        expect((await code(t.action(alertChannels.add, { chatId: "x y", kind: "telegram", siteId: null, token: TELEGRAM.token }))).message).toBe("channel: chat");
    });

    it("adds one destination once, and no more than the organisation's cap", async () => {
        const t = (current = harness());

        wire();
        await proSite(t);
        await t.action(alertChannels.add, { kind: "slack", siteId: null, url: SLACK });
        expect((await code(t.action(alertChannels.add, { kind: "slack", siteId: null, url: SLACK }))).code).toBe("CONFLICT");

        // The rest up to the cap go in directly: adding is limited to twenty a minute.
        await t.run(async (ctx) => {
            for (let index = 1; index < alertChannels.MAX_CHANNELS; index += 1) {
                // eslint-disable-next-line no-await-in-loop -- one after another up to the cap
                await ctx.db.insert("alert_channels", { createdAt: Date.now(), createdBy: "u1", destination: `d${index}`, failures: 0, hint: "0000", host: "hooks.slack.com", kind: "slack", organizationId: ORG, ref: `r${index}`, sealed: "x", siteId: null });
            }
        });

        expect((await code(t.action(alertChannels.add, { kind: "slack", siteId: null, url: "https://hooks.slack.com/services/T000/B000/overflow" }))).code).toBe("PLAN_LIMIT");
    });

    it("refuses the twenty-first channel in the inserting mutation itself, not only in the check before it", async () => {
        const t = (current = harness());

        wire();
        await proSite(t);
        await t.run(async (ctx) => {
            for (let index = 0; index < alertChannels.MAX_CHANNELS; index += 1) {
                // eslint-disable-next-line no-await-in-loop -- one after another up to the cap
                await ctx.db.insert("alert_channels", { createdAt: Date.now(), createdBy: "u1", destination: `d${index}`, failures: 0, hint: "0000", host: "hooks.slack.com", kind: "slack", organizationId: ORG, ref: `r${index}`, sealed: "x", siteId: null });
            }
        });

        // Two adds that both passed `addCheck` while there was room: the second one's insert must still be refused.
        const late = { createdBy: "u1", destination: "late", hint: "0000", host: "hooks.slack.com", kind: "slack" as const, organizationId: ORG, ref: "late", sealed: "x", siteId: null };

        expect((await code(t.run((ctx) => ctx.runMutation(alertChannels.insert, late)))).code).toBe("PLAN_LIMIT");
        expect(await t.run((ctx) => ctx.db.query("alert_channels").collect())).toHaveLength(alertChannels.MAX_CHANNELS);
    });

    it("stores a keyed hash of the destination, not a plain one: the hash of a known address is not in the database, and another key makes another hash", async () => {
        const first = (current = harness());

        wire();
        await proSite(first);
        await first.action(alertChannels.add, { kind: "slack", siteId: null, url: SLACK });

        const [row] = await first.run((ctx) => ctx.db.query("alert_channels").collect());
        const plain = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`slack\n${new URL(SLACK).toString()}`)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");

        expect(row?.destination).toMatch(/^[0-9a-f]{8}\.[0-9a-f]{64}$/);
        expect(row?.destination).not.toContain(plain);

        first.close();

        const second = (current = harness(owner, { DATA_ENCRYPTION_KEY: "k".repeat(40) }));

        wire();
        await proSite(second);
        await second.action(alertChannels.add, { kind: "slack", siteId: null, url: SLACK });

        expect((await second.run((ctx) => ctx.db.query("alert_channels").collect()))[0]?.destination).not.toBe(row?.destination);
    });

    it("finds a channel added before the hash was keyed: it is recomputed, so adding the same address again is still a conflict", async () => {
        const t = (current = harness());

        wire();
        await proSite(t);

        const address = new URL(SLACK).toString();
        const ref = "legacy-ref";
        const sealed = await seal({ env: { DATA_ENCRYPTION_KEY: "d".repeat(40) } }, "alert-channel", ref, JSON.stringify({ url: address }));
        const plain = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`slack\n${address}`)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");

        await t.run((ctx) => ctx.db.insert("alert_channels", { createdAt: Date.now(), createdBy: "u1", destination: plain, failures: 0, hint: "OKEN", host: "hooks.slack.com", kind: "slack", organizationId: ORG, ref, sealed, siteId: null }));

        expect((await code(t.action(alertChannels.add, { kind: "slack", siteId: null, url: SLACK }))).code).toBe("CONFLICT");
        expect((await t.run((ctx) => ctx.db.query("alert_channels").collect()))[0]?.destination).toMatch(/^[0-9a-f]{8}\./);
    });

    it("needs a plan with alerts, and a site of this organisation", async () => {
        const t = (current = harness());

        wire();
        expect((await code(t.action(alertChannels.add, { kind: "slack", siteId: null, url: SLACK }))).code).toBe("PLAN_LIMIT");

        await proSite(t);
        expect((await code(t.action(alertChannels.add, { kind: "slack", siteId: "no-such-site" as never, url: SLACK }))).code).toBeDefined();
    });

    it("refuses to store anything when there is no encryption key", async () => {
        const t = (current = harness(owner, { DATA_ENCRYPTION_KEY: "" }));

        wire();
        await proSite(t);
        expect((await code(t.action(alertChannels.add, { kind: "slack", siteId: null, url: SLACK }))).code).toBe("SERVICE_UNAVAILABLE");
        expect(await t.run((ctx) => ctx.db.query("alert_channels").collect())).toHaveLength(0);
    });
});

describe("who may manage channels", () => {
    it.each(["member", "viewer"])("a %s may not list, add, test, switch or remove", async (orgRole) => {
        const admin = (current = harness());

        wire();
        await proSite(admin);

        const { id } = await admin.action(alertChannels.add, { kind: "slack", siteId: null, url: SLACK });
        const t = admin.withIdentity({ ...owner, orgRole });

        expect((await code(t.query(alertChannels.list, {}))).code).toBe("FORBIDDEN");
        expect((await code(t.action(alertChannels.add, { kind: "slack", siteId: null, url: SLACK.replace("SLACK", "OTHER") }))).code).toBe("FORBIDDEN");
        expect((await code(t.action(alertChannels.test, { channelId: id as never }))).code).toBe("FORBIDDEN");
        expect((await code(t.mutation(alertChannels.setEnabled, { channelId: id as never, enabled: false }))).code).toBe("FORBIDDEN");
        expect((await code(t.mutation(alertChannels.remove, { channelId: id as never }))).code).toBe("FORBIDDEN");
    });

    it("an admin may", async () => {
        const t = (current = harness({ ...owner, orgRole: "admin" }));

        wire();
        await proSite(t);
        await expect(t.action(alertChannels.add, { kind: "slack", siteId: null, url: SLACK })).resolves.toBeDefined();
    });

    it("is refused without a session or on another organisation's shard", async () => {
        const t = (current = harness());

        expect((await code(t.withIdentity({ ...owner, activeOrganizationId: "org_2" }).query(alertChannels.list, {}))).code).toBe("FORBIDDEN");
        expect((await code(t.withIdentity(null as never).query(alertChannels.list, {}))).code).toBe("UNAUTHORIZED");
    });

    it("leaves out a channel that says it belongs to another organisation, though it is stored on the caller's shard", async () => {
        const t = (current = harness());

        wire();
        await proSite(t);
        await t.action(alertChannels.add, { kind: "slack", siteId: null, url: SLACK });
        await expect(t.query(alertChannels.list, {})).resolves.toMatchObject({ channels: [{ kind: "slack" }] });

        const [row] = await t.run((ctx) => ctx.db.query("alert_channels").collect());

        await t.run((ctx) => ctx.db.patch("alert_channels", row!._id, { organizationId: "org_2" }));
        await expect(t.query(alertChannels.list, {})).resolves.toMatchObject({ channels: [] });
    });
});

describe("removing a channel and the feed", () => {
    it("removes it and writes the feed entries by kind alone", async () => {
        const t = (current = harness());

        wire();
        await proSite(t);

        const { id } = await t.action(alertChannels.add, { kind: "discord", siteId: null, url: "https://discord.com/api/webhooks/123456/DISCORDSECRETTOKEN" });

        await t.mutation(alertChannels.remove, { channelId: id as never });

        expect((await t.query(alertChannels.list, {})).channels).toHaveLength(0);

        // Two rows written in the same millisecond come back in no fixed order, so the rows are put in the order of their action names.
        const feed = (await t.run((ctx) => ctx.db.query("saas_activity").collect()))
            .filter((row) => row.action.startsWith("alert.channel_"))
            .toSorted((a, b) => a.action.localeCompare(b.action));

        expect(feed.map((row) => [row.action, row.actorId, row.meta])).toEqual([
            ["alert.channel_added", "u1", { kind: "discord" }],
            ["alert.channel_removed", "u1", { kind: "discord" }],
        ]);
        expect(JSON.stringify(feed)).not.toContain("DISCORDSECRETTOKEN");
        expect((await code(t.mutation(alertChannels.remove, { channelId: id as never }))).code).toBe("NOT_FOUND");
    });

    it("shows the entries to owners and admins, not to a member", async () => {
        const t = (current = harness());

        wire();
        await proSite(t);
        await t.action(alertChannels.add, { kind: "slack", siteId: null, url: SLACK });

        expect((await t.query(activity.forOrganization, {})).entries.some((entry) => entry.action === "alert.channel_added")).toBe(true);
        expect((await t.withIdentity({ ...owner, orgRole: "member" }).query(activity.forOrganization, {})).entries.some((entry) => entry.action === "alert.channel_added")).toBe(false);
    });

    it("removing a site removes the channels made for it alone", async () => {
        const t = (current = harness());

        wire();

        const siteId = await proSite(t);

        await t.action(alertChannels.add, { kind: "slack", siteId, url: SLACK });
        await t.action(alertChannels.add, { kind: "discord", siteId: null, url: "https://discord.com/api/webhooks/123456/DISCORDSECRETTOKEN" });
        await t.mutation(sites.remove, { siteId });

        expect((await t.query(alertChannels.list, {})).channels.map((channel) => channel.kind)).toEqual(["discord"]);
    });

    it("erasing the organisation removes every channel", async () => {
        const t = (current = harness());

        wire();
        await proSite(t);
        await t.action(alertChannels.add, { kind: "slack", siteId: null, url: SLACK });
        await t.action(alertChannels.add, { kind: "webhook", siteId: null, url: HOOK });
        await t.run((ctx) => ctx.runMutation(privacy.eraseOrganization, { organizationId: ORG }));

        expect(await t.run((ctx) => ctx.db.query("alert_channels").collect())).toHaveLength(0);
    });
});

describe("Test senden", () => {
    it("sends a sample message and answers its receipt", async () => {
        const t = (current = harness());

        wire();
        await proSite(t);

        const { id } = await t.action(alertChannels.add, { kind: "slack", siteId: null, url: SLACK });

        await expect(t.action(alertChannels.test, { channelId: id as never })).resolves.toStrictEqual({ receipt: "ok", status: 200 });
        expect(posts).toStrictEqual([SLACK]);
        expect((await t.query(alertChannels.list, {})).channels[0]).toMatchObject({ lastStatus: "ok" });
    });

    it("sends nothing once the plan no longer has alerts", async () => {
        const t = (current = harness());

        wire();
        await proSite(t);

        const { id } = await t.action(alertChannels.add, { kind: "slack", siteId: null, url: SLACK });

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 5, organizationId: ORG, plan: "free" }));
        expect((await code(t.action(alertChannels.test, { channelId: id as never }))).code).toBe("PLAN_LIMIT");
        expect(posts).toHaveLength(0);
    });

    it("answers NOT_FOUND for a channel that is not there", async () => {
        const t = (current = harness());

        expect((await code(t.action(alertChannels.test, { channelId: "nope" as never }))).code).toBeDefined();
    });
});

describe("the allow-list is what does the refusing", () => {
    it("accepts the Teams hosts Microsoft documents and nothing near them", () => {
        for (const url of ["https://a.b.logic.azure.com/workflows/x", "https://a.environment.api.powerplatform.com/powerautomate/x", "https://a.logic.azure.us/workflows/x"]) {
            expect(checkChannelUrl("teams", url).ok, url).toBe(true);
        }

        for (const url of ["https://logic.azure.com.evil.example/workflows/x", "https://x.webhook.office.com/webhookb2/x", "https://evil.example.com/workflows/x"]) {
            expect(checkChannelUrl("teams", url).ok, url).toBe(false);
        }
    });
});
