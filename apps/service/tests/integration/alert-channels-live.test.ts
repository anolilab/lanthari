import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { createServer } from "node:http";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createOrganization, ENGINE_SECRET, rpc, signIn, stackUp } from "./harness";
import { report } from "../support/report";

/**
 * Alert channels through the real dev worker and the real engine. The chat providers' hosts are never reached: the worker is
 * started with `ALERT_CHANNEL_TEST_ORIGIN` (development only), which sends chat messages to a receiver of this test, on the path
 * the provider's own address has. The webhook goes through the real engine; the tests that reach a real address do so only for the
 * site named in `ENGINE_LIVE_TARGET`, as the live run tests do, and send it nothing but a request to a path it does not have.
 *
 * Needs the stack (`pnpm service:dev`, or an own stack on other ports with `LANTHARI_URL`, `ENGINE_URL`) and the receiver's origin in
 * `ALERT_CHANNEL_TEST_ORIGIN` in `.dev.vars` (the example has it). The tests that reach a real address are in
 * `alert-channels-target-live.test.ts`.
 */
const up = await stackUp();
const devVar = (name: string): string => {
    try {
        return new RegExp(`^${name}="?([^"\\n]*)"?$`, "m").exec(readFileSync(".dev.vars", "utf8"))?.[1] ?? "";
    } catch {
        return "";
    }
};
const ENGINE_URL = process.env["ENGINE_URL"] ?? devVar("ENGINE_URL");
/** Where the worker was told to send chat messages (`.dev.vars`): the receiver of this test listens there. */
const origin = devVar("ALERT_CHANNEL_TEST_ORIGIN");

interface Received {
    body: string;
    path: string;
}

const received: Received[] = [];
let answer = 200;
const receiver = createServer((request: IncomingMessage, response) => {
    const chunks: Buffer[] = [];

    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
        received.push({ body: Buffer.concat(chunks).toString("utf8"), path: request.url ?? "" });
        response.writeHead(answer);
        response.end("ok");
    });
});

const SLACK = "https://hooks.slack.com/services/T000/B000/LIVESLACKSECRET";
const DISCORD = "https://discord.com/api/webhooks/123456/LIVEDISCORDSECRET";
const TELEGRAM = { chatId: "-1001234567890", token: "123456789:AAEhBOweik6ad7vcR5XBqrZpZQ_vF3jAbCd" };

const waitFor = async <T>(read: () => T | undefined, ms = 40_000): Promise<T> => {
    const deadline = Date.now() + ms;

    for (;;) {
        const value = read();

        if (value !== undefined) {
            return value;
        }

        if (Date.now() > deadline) {
            throw new Error("timed out");
        }

        // eslint-disable-next-line no-await-in-loop -- polling
        await new Promise((resolve) => setTimeout(resolve, 200));
    }
};

describe.skipIf(!up || origin === "")("alert channels through the real dev worker and engine", () => {
    beforeAll(async () => {
        await new Promise<void>((resolve) => receiver.listen(Number(new URL(origin).port), "127.0.0.1", resolve));
    });

    afterAll(async () => {
        await new Promise((resolve) => receiver.close(resolve));
    });

    it("sends a new high finding to Slack, Discord and Telegram, tests a channel, and never returns the address or the secret", async () => {
        const owner = await signIn("it-channels-owner@example.com", "Channels Owner");
        const organizationId = await createOrganization(owner, "Kanal Agentur");
        const base = report({ findings: [{ observation: "Alt `x`", ruleId: "old", severity: "medium" }] });
        const next = report({ findings: [{ observation: "Alt `x`", ruleId: "old", severity: "medium" }, { observation: "Neu `https://kanal.example.de/`", ruleId: "fresh-high", severity: "high" }] });

        // The seed puts the organisation on the Agency plan; a channel needs a plan with alerts.
        const first = await rpc(owner, "dev:seedDemo", { sites: [{ address: "basis.example.de", name: "Basis", recipients: [], reports: [JSON.stringify(base)], verified: true }] }, organizationId);

        expect(first.ok, first.message).toBe(true);

        for (const args of [
            { kind: "slack", siteId: null, url: SLACK },
            { kind: "discord", siteId: null, url: DISCORD },
            { kind: "telegram", siteId: null, ...TELEGRAM },
        ]) {
            // eslint-disable-next-line no-await-in-loop -- one after another
            const added = await rpc(owner, "alert_channels:add", args, organizationId);

            expect(added.ok, added.message).toBe(true);
        }

        const listed = await rpc<{ channels: { id: string; kind: string }[] }>(owner, "alert_channels:list", {}, organizationId);
        const text = JSON.stringify(listed.value);

        expect(listed.value?.channels).toHaveLength(3);

        for (const secret of ["LIVESLACKSECRET", "LIVEDISCORDSECRET", TELEGRAM.token, TELEGRAM.chatId]) {
            expect(text).not.toContain(secret);
        }

        // "Test senden" reaches the receiver on the provider's own path.
        const slack = listed.value?.channels.find((channel) => channel.kind === "slack");
        const tested = await rpc<{ receipt: string }>(owner, "alert_channels:test", { channelId: slack?.id }, organizationId);

        expect(tested.value?.receipt).toBe("ok");
        expect(received.at(-1)?.path).toBe("/services/T000/B000/LIVESLACKSECRET");
        expect(received.at(-1)?.body).toContain("Testnachricht");

        // A new high finding on a second site: the channels get it, with no recipient on the site.
        received.length = 0;

        const second = await rpc(owner, "dev:seedDemo", { sites: [{ address: "kanal.example.de", name: "Kanal Site", recipients: [], reports: [JSON.stringify(base), JSON.stringify(next)], verified: true }] }, organizationId);

        expect(second.ok, second.message).toBe(true);

        await waitFor(() => (received.length >= 3 ? true : undefined));

        const paths = received.map((entry) => entry.path).sort();

        expect(paths).toContain("/services/T000/B000/LIVESLACKSECRET");
        expect(paths).toContain("/api/webhooks/123456/LIVEDISCORDSECRET");
        expect(paths).toContain(`/bot${TELEGRAM.token}/sendMessage`);
        expect(received.find((entry) => entry.path.startsWith("/services/"))?.body).toContain("1 neue Beobachtung");
        expect(JSON.parse(received.find((entry) => entry.path.startsWith("/bot"))?.body ?? "{}")).toMatchObject({ chat_id: TELEGRAM.chatId, parse_mode: "HTML" });

        // A receiver that answers 500: the send is recorded as unavailable and the channel stays on.
        answer = 500;

        const failed = await rpc<{ receipt: string }>(owner, "alert_channels:test", { channelId: slack?.id }, organizationId);

        answer = 200;
        expect(failed.value?.receipt).toBe("unavailable");

        const after = await rpc<{ channels: { enabled: boolean; failures: number; kind: string; lastStatus: string }[] }>(owner, "alert_channels:list", {}, organizationId);

        expect(after.value?.channels.find((channel) => channel.kind === "slack")).toMatchObject({ enabled: true, failures: 1, lastStatus: "unavailable" });
    }, 120_000);

    it("refuses at once an address that resolves to a private one, an address outside the provider's hosts, and an IP literal", async () => {
        const owner = await signIn("it-channels-guard@example.com", "Channels Guard");
        const organizationId = await createOrganization(owner, "Guard Agentur");

        await rpc(owner, "dev:seedDemo", { sites: [{ address: "guard.example.de", name: "Guard", recipients: [], reports: [JSON.stringify(report())], verified: true }] }, organizationId);

        const attempt = async (args: Record<string, unknown>) => rpc(owner, "alert_channels:add", { siteId: null, ...args }, organizationId);

        expect((await attempt({ kind: "webhook", url: "https://127.0.0.1/hook" })).message).toBe("channel: ip");
        expect((await attempt({ kind: "webhook", url: "http://anolilab.com/hook" })).message).toBe("channel: scheme");
        expect((await attempt({ kind: "webhook", url: "https://anolilab.com:8443/hook" })).message).toBe("channel: port");
        expect((await attempt({ kind: "slack", url: "https://anolilab.com/services/T/B/x" })).message).toBe("channel: host");
        expect((await attempt({ kind: "slack", url: "https://hooks.slack.com.anolilab.com/services/T/B/x" })).message).toBe("channel: host");
    }, 120_000);
});

const signed = (body: string): Record<string, string> => {
    const timestamp = String(Date.now());

    return { "content-type": "application/json", "x-engine-signature": `v1=${createHmac("sha256", ENGINE_SECRET ?? "").update(`${timestamp}.${body}`).digest("hex")}`, "x-engine-timestamp": timestamp };
};

describe.skipIf(!up || ENGINE_SECRET === undefined)("the engine's delivery endpoint, called as the service does", () => {
    const deliver = async (url: string, headers?: Record<string, string>): Promise<Response> => {
        const body = JSON.stringify({ body: '{"event":"alert.test"}', headers: { "content-type": "application/json" }, url });

        return fetch(`${ENGINE_URL}/deliver`, { body, headers: headers ?? signed(body), method: "POST" });
    };

    it("refuses a request that is not signed", async () => {
        expect((await deliver("https://anolilab.com/x", { "content-type": "application/json" })).status).toBe(401);
    });

    it.each([
        ["an IP literal", "https://127.0.0.1/hook"],
        ["the metadata address", "https://169.254.169.254/latest/meta-data"],
        ["http", "http://hooks.customer.dev/hook"],
        ["another port", "https://hooks.customer.dev:8443/hook"],
    ])("refuses %s without connecting", async (_name, url) => {
        const response = await deliver(url);

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toStrictEqual({ reason: "blocked", status: 0 });
    });
});
