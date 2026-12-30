import { describe, expect, it, vi } from "vitest";

import { advanceBreaker, BREAKER_LIMIT, receiptOf } from "../../lunora/lib/channel-breaker";
import { bodyFor, MAX_LISTED, MAX_WEBHOOK_FINDINGS } from "../../lunora/lib/channel-payload";
import type { AlertMessage } from "../../lunora/lib/channel-payload";
import { sendToChannel } from "../../lunora/lib/channel-send";
import type { ChannelTarget, SendDeps } from "../../lunora/lib/channel-send";
import { checkChannelUrl, HOST_RULES, isTelegramChat, isTelegramToken } from "../../lunora/lib/channel-url";
import { isPublicAddress } from "../../lunora/lib/public-address";
import { signWebhook, verifyWebhook } from "../../lunora/lib/webhook-sign";

const MESSAGE: AlertMessage = {
    event: "findings.new",
    findings: [{ page: "https://kunde.example.de/impressum", ruleId: "legal.imprint", severity: "high", title: "Impressum fehlt" }],
    host: "kunde.example.de",
    locale: "de",
    reportUrl: "https://app.example/sites/s1/runs/r1",
    runId: "r1",
    siteId: "s1",
    siteName: "Kunde",
};

const SLACK = "https://hooks.slack.com/services/T000/B000/XXXXXXXX";

/** A fake network: DNS-over-HTTPS answers from `dns`, every other request is recorded and answered with `answer`. */
const network = (dns: Record<string, { A?: string[]; AAAA?: string[]; fail?: boolean }>, answer: () => Response = () => new Response("ok", { status: 200 })) => {
    const posts: { init: RequestInit | undefined; url: string }[] = [];
    const lookups: string[] = [];
    const fetchFn = async (input: string, init?: RequestInit): Promise<Response> => {
        const url = new URL(input);

        if (url.hostname === "cloudflare-dns.com") {
            const name = url.searchParams.get("name") ?? "";
            const type = url.searchParams.get("type") as "A" | "AAAA";
            const entry = dns[name];

            lookups.push(`${name} ${type}`);

            if (entry === undefined || entry.fail === true) {
                return Response.json({ Status: entry === undefined ? 3 : 2 });
            }

            return Response.json({ Answer: (entry[type] ?? []).map((data) => ({ data, type: type === "A" ? 1 : 28 })), Status: 0 });
        }

        posts.push({ init, url: input });

        return answer();
    };

    return { fetchFn, lookups, posts };
};

const deps = (fetchFn: SendDeps["fetch"], overrides: Partial<SendDeps> = {}): SendDeps => ({ deliver: async () => ({ status: 200 }), fetch: fetchFn, now: () => 1_700_000_000_000, ...overrides });

describe("the destination of a chat alert", () => {
    it.each([
        ["slack", SLACK],
        ["slack", "https://hooks.slack.com/triggers/T000/123/abc"],
        ["discord", "https://discord.com/api/webhooks/123456/abcDEF"],
        ["discord", "https://discordapp.com/api/webhooks/123456/abcDEF"],
        ["googlechat", "https://chat.googleapis.com/v1/spaces/AAAA/messages?key=k&token=t"],
        ["teams", "https://prod-12.westus.logic.azure.com/workflows/abc/triggers/manual/paths/invoke?api-version=1&sig=x"],
        ["teams", "https://env.aa.environment.api.powerplatform.com/powerautomate/automations/direct/workflows/abc/triggers/manual/paths/invoke?sig=x"],
        ["teams", "https://env.cu.environment.api.powerplatform.com/powerautomate/automations/direct/cu/20/workflows/abc/triggers/manual/paths/invoke"],
        ["webhook", "https://hooks.customer.dev/lanthari"],
    ] as const)("accepts %s at %s", (kind, url) => {
        expect(checkChannelUrl(kind, url).ok).toBe(true);
    });

    it.each([
        ["a chat host outside the allow-list", "slack", "https://evil.example.com/services/T/B/x", "host"],
        ["a look-alike host", "slack", "https://hooks.slack.com.evil.example.com/services/T/B/x", "host"],
        ["a host that only ends like an allowed one", "slack", "https://evilhooks.slack.com/services/T/B/x", "host"],
        ["a Slack host with the wrong path", "slack", "https://hooks.slack.com/api/anything", "path"],
        ["a retired Office 365 connector host", "teams", "https://contoso.webhook.office.com/webhookb2/abc", "host"],
        ["the bare Teams suffix", "teams", "https://logic.azure.com/workflows/abc", "host"],
        ["a Teams host with another host's path", "teams", "https://prod-12.westus.logic.azure.com/powerautomate/abc", "path"],
        ["Discord's other paths", "discord", "https://discord.com/api/v10/users/@me", "path"],
        ["a trailing dot", "slack", "https://hooks.slack.com./services/T/B/x", "host"],
        ["http", "slack", "http://hooks.slack.com/services/T/B/x", "scheme"],
        ["another port", "slack", "https://hooks.slack.com:8443/services/T/B/x", "port"],
        ["credentials", "slack", "https://user:pw@hooks.slack.com/services/T/B/x", "credentials"],
        ["a private IPv4 literal", "webhook", "https://10.0.0.5/hook", "ip"],
        ["a loopback literal", "webhook", "https://127.0.0.1/hook", "ip"],
        ["the metadata address", "webhook", "https://169.254.169.254/latest", "ip"],
        ["an IPv6 literal", "webhook", "https://[::1]/hook", "ip"],
        ["an IPv4-mapped literal", "webhook", "https://[::ffff:10.0.0.1]/hook", "ip"],
        ["a decimal IPv4 literal", "webhook", "https://2130706433/hook", "ip"],
        ["a name inside a network", "webhook", "https://intranet.local/hook", "host"],
        ["localhost", "webhook", "https://localhost/hook", "host"],
        ["a name with no dot", "webhook", "https://printer/hook", "host"],
        ["a trailing dot on a webhook host", "webhook", "https://hooks.customer.dev./hook", "host"],
        ["text that is no address", "webhook", "not a url", "invalid"],
    ] as const)("refuses %s", (_name, kind, url, problem) => {
        expect(checkChannelUrl(kind, url)).toStrictEqual({ ok: false, problem });
    });

    it("takes its allow-list from the rules it is given, so a test can route it", () => {
        const rules = { ...HOST_RULES, slack: [{ exact: ["hooks.slack.test"], pathPrefix: ["/services/"] }] };

        expect(checkChannelUrl("slack", "https://hooks.slack.test/services/a", rules).ok).toBe(true);
        expect(checkChannelUrl("slack", SLACK, rules).ok).toBe(false);
    });

    it("reads Telegram's token and chat id by their shapes", () => {
        expect(isTelegramToken("123456789:AAEhBOweik6ad7vcR5XBqrZpZQ_vF3jAbCd")).toBe(true);
        expect(isTelegramToken("not-a-token")).toBe(false);
        expect(isTelegramChat("-1001234567890")).toBe(true);
        expect(isTelegramChat("@lanthari_alerts")).toBe(true);
        expect(isTelegramChat("me; drop")).toBe(false);
    });
});

describe("public addresses", () => {
    it.each(["10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.0.1", "127.0.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fc00::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "::ffff:a00:1", "::ffff:7f00:1", "64:ff9b::a00:1", "2002::1", "2001:db8::1", "not an address"])("%s is not public", (address) => {
        expect(isPublicAddress(address)).toBe(false);
    });

    it.each(["93.184.216.34", "1.1.1.1", "172.32.0.1", "2606:4700:4700::1111", "::ffff:5db8:d822"])("%s is public", (address) => {
        expect(isPublicAddress(address)).toBe(true);
    });
});

describe("sending to a chat provider (the Worker's path)", () => {
    const slack: ChannelTarget = { kind: "slack", url: SLACK };
    const PUBLIC = { A: ["34.200.1.1"], AAAA: ["2606:4700::1"] };

    it("gives the DNS lookups and the send one deadline: a lookup that eats the time leaves none for the send", async () => {
        // Each step takes 60 ms and honours its signal; the deadline is 100 ms. With a deadline per step, 60 + 60 would pass.
        // The clock is virtual: setTimeout is faked, and AbortSignal.timeout (a native timer the fake clock does not reach) is replaced by a
        // signal on the same fake clock. So machine load cannot move a step across the deadline.
        vi.useFakeTimers({ toFake: ["clearTimeout", "setTimeout"] });
        vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
            const controller = new AbortController();

            setTimeout(() => controller.abort(new DOMException("The operation timed out.", "TimeoutError")), ms);

            return controller.signal;
        });

        try {
            const posts: string[] = [];
            const slowFetch = async (input: string, init?: RequestInit): Promise<Response> => {
                await new Promise<void>((resolve, reject) => {
                    const timer = setTimeout(resolve, 60);

                    init?.signal?.addEventListener("abort", () => {
                        clearTimeout(timer);
                        reject(new Error("aborted"));
                    });
                });

                if (new URL(input).hostname === "cloudflare-dns.com") {
                    return Response.json({ Answer: [{ data: "34.200.1.1", type: 1 }], Status: 0 });
                }

                posts.push(input);

                return new Response("ok", { status: 200 });
            };

            const pending = sendToChannel({ kind: "slack", url: SLACK }, MESSAGE, deps(slowFetch, { timeoutMs: 100 }));

            await vi.advanceTimersByTimeAsync(1000);

            await expect(pending).resolves.toStrictEqual({ receipt: "unavailable", status: 0 });
            expect(posts).toHaveLength(0);
        } finally {
            vi.useRealTimers();
            vi.restoreAllMocks();
        }
    });

    it("posts the message to the provider's address, without following redirects, after resolving it", async () => {
        const net = network({ "hooks.slack.com": PUBLIC });
        const outcome = await sendToChannel(slack, MESSAGE, deps(net.fetchFn));

        expect(outcome).toStrictEqual({ receipt: "ok", status: 200 });
        expect(net.posts).toHaveLength(1);
        expect(net.posts[0]?.url).toBe(SLACK);
        expect(net.posts[0]?.init).toMatchObject({ method: "POST", redirect: "manual" });
        expect(net.lookups.sort()).toStrictEqual(["hooks.slack.com A", "hooks.slack.com AAAA"]);
    });

    // Each case below must send nothing.
    it.each([
        ["10/8", ["10.0.0.5"]],
        ["172.16/12", ["172.16.4.4"]],
        ["192.168/16", ["192.168.1.2"]],
        ["127/8", ["127.0.0.1"]],
        ["169.254/16, the metadata address", ["169.254.169.254"]],
        ["CGNAT", ["100.64.1.1"]],
        ["one private among public addresses", ["34.200.1.1", "10.0.0.5"]],
    ])("sends nothing when the name resolves (A) to %s", async (_name, addresses) => {
        const net = network({ "hooks.slack.com": { A: addresses } });

        await expect(sendToChannel(slack, MESSAGE, deps(net.fetchFn))).resolves.toStrictEqual({ receipt: "rejected", status: 0 });
        expect(net.posts).toHaveLength(0);
    });

    it.each([
        ["::1", ["::1"]],
        ["fc00::/7", ["fd12:3456::1"]],
        ["fe80::/10", ["fe80::1"]],
        ["an IPv4-mapped address", ["::ffff:10.0.0.1"]],
        ["an IPv4-mapped address in hex", ["::ffff:a9fe:a9fe"]],
    ])("sends nothing when the name resolves (AAAA) to %s", async (_name, addresses) => {
        const net = network({ "hooks.slack.com": { A: ["34.200.1.1"], AAAA: addresses } });

        await expect(sendToChannel(slack, MESSAGE, deps(net.fetchFn))).resolves.toStrictEqual({ receipt: "rejected", status: 0 });
        expect(net.posts).toHaveLength(0);
    });

    it("fails closed when the DNS answer is missing, failed or empty", async () => {
        for (const dns of [{}, { "hooks.slack.com": { fail: true } }, { "hooks.slack.com": {} }]) {
            const net = network(dns);

            // eslint-disable-next-line no-await-in-loop -- a few cases, one after another
            await expect(sendToChannel(slack, MESSAGE, deps(net.fetchFn))).resolves.toStrictEqual({ receipt: "unavailable", status: 0 });
            expect(net.posts).toHaveLength(0);
        }
    });

    it.each([
        ["http", "http://hooks.slack.com/services/T/B/x"],
        ["another port", "https://hooks.slack.com:8443/services/T/B/x"],
        ["a host outside the allow-list", "https://evil.example.com/services/T/B/x"],
        ["an IP literal", "https://10.0.0.5/services/T/B/x"],
    ])("sends nothing to %s, and does not even look the name up", async (_name, url) => {
        const net = network({ "evil.example.com": PUBLIC, "hooks.slack.com": PUBLIC });

        await expect(sendToChannel({ kind: "slack", url }, MESSAGE, deps(net.fetchFn))).resolves.toStrictEqual({ receipt: "rejected", status: 0 });
        expect(net.posts).toHaveLength(0);
        expect(net.lookups).toHaveLength(0);
    });

    it("counts a redirect as a failure and follows nothing", async () => {
        const net = network({ "hooks.slack.com": PUBLIC }, () => new Response(null, { headers: { location: "https://169.254.169.254/" }, status: 302 }));

        await expect(sendToChannel(slack, MESSAGE, deps(net.fetchFn))).resolves.toStrictEqual({ receipt: "rejected", status: 302 });
        expect(net.posts).toHaveLength(1);
    });

    it("answers every receipt state", async () => {
        const receipts = new Map<number, string>();

        for (const status of [200, 204, 404, 410, 400, 401, 429, 500, 503]) {
            const net = network({ "hooks.slack.com": PUBLIC }, () => new Response(status === 204 ? null : "x", { status }));

            // eslint-disable-next-line no-await-in-loop -- a few statuses, one after another
            receipts.set(status, (await sendToChannel(slack, MESSAGE, deps(net.fetchFn))).receipt);
        }

        expect(Object.fromEntries(receipts)).toStrictEqual({ 200: "ok", 204: "ok", 400: "rejected", 401: "rejected", 404: "gone", 410: "gone", 429: "rejected", 500: "unavailable", 503: "unavailable" });
    });

    it("reports a send that throws as unavailable, never as an error", async () => {
        const net = network({ "hooks.slack.com": PUBLIC }, () => {
            throw new Error("socket closed");
        });

        await expect(sendToChannel(slack, MESSAGE, deps(net.fetchFn))).resolves.toStrictEqual({ receipt: "unavailable", status: 0 });
    });

    it("sends Telegram through the Bot API with the token in the path and the chat id in the body", async () => {
        const net = network({ "api.telegram.org": PUBLIC });
        const token = "123456789:AAEhBOweik6ad7vcR5XBqrZpZQ_vF3jAbCd";

        await expect(sendToChannel({ chatId: "-1001234567890", kind: "telegram", token }, MESSAGE, deps(net.fetchFn))).resolves.toStrictEqual({ receipt: "ok", status: 200 });
        expect(net.posts[0]?.url).toBe(`https://api.telegram.org/bot${token}/sendMessage`);
        expect(JSON.parse(String(net.posts[0]?.init?.body))).toMatchObject({ chat_id: "-1001234567890", parse_mode: "HTML" });
    });

    it("refuses a Telegram token or chat id that is not one, before any request", async () => {
        const net = network({ "api.telegram.org": PUBLIC });

        await expect(sendToChannel({ chatId: "-100", kind: "telegram", token: "../../etc" }, MESSAGE, deps(net.fetchFn))).resolves.toMatchObject({ receipt: "rejected" });
        await expect(sendToChannel({ chatId: "x y", kind: "telegram", token: "123456789:AAEhBOweik6ad7vcR5XBqrZpZQ_vF3jAbCd" }, MESSAGE, deps(net.fetchFn))).resolves.toMatchObject({ receipt: "rejected" });
        expect(net.lookups).toHaveLength(0);
    });

    it("routes a development-only test origin without a DNS check, keeping the provider's path", async () => {
        const net = network({});

        await sendToChannel(slack, MESSAGE, deps(net.fetchFn, { testOrigin: "http://127.0.0.1:9999" }));
        expect(net.posts[0]?.url).toBe("http://127.0.0.1:9999/services/T000/B000/XXXXXXXX");
        expect(net.lookups).toHaveLength(0);
    });

    it("still refuses a destination outside the allow-list when a test origin is set", async () => {
        const net = network({});

        await expect(sendToChannel({ kind: "slack", url: "https://evil.example.com/services/a" }, MESSAGE, deps(net.fetchFn, { testOrigin: "http://127.0.0.1:9999" }))).resolves.toMatchObject({ receipt: "rejected" });
        expect(net.posts).toHaveLength(0);
    });
});

describe("sending to a webhook (the engine's path)", () => {
    const hook: ChannelTarget = { kind: "webhook", secret: "whsec_test_secret", url: "https://hooks.customer.dev/lanthari" };

    it("hands the engine the address, the exact body and a signature over it", async () => {
        const calls: { body: string; headers: Record<string, string>; url: string }[] = [];
        const outcome = await sendToChannel(hook, MESSAGE, deps(async () => new Response("never"), { deliver: async (input) => (calls.push(input), { status: 204 }) }));

        expect(outcome).toStrictEqual({ receipt: "ok", status: 204 });
        expect(calls).toHaveLength(1);
        expect(calls[0]?.url).toBe("https://hooks.customer.dev/lanthari");
        expect(JSON.parse(calls[0]?.body ?? "")).toMatchObject({ event: "findings.new", findings: [{ rule: "legal.imprint", severity: "high", title: "Impressum fehlt" }], site: { host: "kunde.example.de" }, version: 1 });
        expect(calls[0]?.headers["x-lanthari-event"]).toBe("findings.new");
        await expect(verifyWebhook("whsec_test_secret", calls[0]?.headers["x-lanthari-signature"] ?? "", calls[0]?.body ?? "", 1_700_000_000)).resolves.toBe(true);
    });

    it("uses the Worker's own fetch for nothing: the engine is the only way out", async () => {
        const net = network({});

        await sendToChannel(hook, MESSAGE, deps(net.fetchFn));
        expect(net.posts).toHaveLength(0);
        expect(net.lookups).toHaveLength(0);
    });

    it.each([
        ["a private IPv4 literal", "https://10.0.0.5/hook"],
        ["an IPv6 loopback literal", "https://[::1]/hook"],
        ["an IPv4-mapped literal", "https://[::ffff:10.0.0.1]/hook"],
        ["http", "http://hooks.customer.dev/hook"],
        ["another port", "https://hooks.customer.dev:8443/hook"],
    ])("never asks the engine to send to %s", async (_name, url) => {
        let asked = 0;

        await expect(sendToChannel({ ...hook, url }, MESSAGE, deps(async () => new Response(), { deliver: async () => (asked += 1, { status: 200 }) }))).resolves.toStrictEqual({ receipt: "rejected", status: 0 });
        expect(asked).toBe(0);
    });

    it("maps what the engine says: no answer, a refused address, a gone endpoint", async () => {
        const answer = async (status: number, reason?: "blocked" | "error" | "timeout") => (await sendToChannel(hook, MESSAGE, deps(async () => new Response(), { deliver: async () => ({ ...(reason === undefined ? {} : { reason }), status }) }))).receipt;

        await expect(answer(0, "timeout")).resolves.toBe("unavailable");
        await expect(answer(0, "error")).resolves.toBe("unavailable");
        await expect(answer(0, "blocked")).resolves.toBe("rejected");
        await expect(answer(410)).resolves.toBe("gone");
        await expect(answer(302)).resolves.toBe("rejected");
    });
});

describe("the signature", () => {
    it("matches a known vector (HMAC-SHA256 of `t.body`, checked with openssl)", async () => {
        const body = '{"event":"alert.test","version":1}';

        await expect(signWebhook("whsec_test_secret", 1_700_000_000, body)).resolves.toBe("t=1700000000,v1=83ef96db17abf8ead624cb04bf28b5b6ef6d7d79c56e12d48a4864f14d9205b8");
    });

    it("verifies a good signature and refuses a changed body, another secret, and one that is too old or too new", async () => {
        const body = '{"a":1}';
        const header = await signWebhook("secret", 1_700_000_000, body);

        await expect(verifyWebhook("secret", header, body, 1_700_000_100)).resolves.toBe(true);
        await expect(verifyWebhook("secret", header, '{"a":2}', 1_700_000_100)).resolves.toBe(false);
        await expect(verifyWebhook("other", header, body, 1_700_000_100)).resolves.toBe(false);
        await expect(verifyWebhook("secret", header, body, 1_700_000_000 + 301)).resolves.toBe(false);
        await expect(verifyWebhook("secret", header, body, 1_700_000_000 - 301)).resolves.toBe(false);
        await expect(verifyWebhook("secret", "garbage", body, 1_700_000_000)).resolves.toBe(false);
    });
});

describe("receipts and the breaker", () => {
    it("maps an answer to its receipt", () => {
        expect([200, 202, 299, 301, 302, 400, 403, 404, 410, 429, 500, 502].map((status) => receiptOf(status))).toStrictEqual(["ok", "ok", "ok", "rejected", "rejected", "rejected", "rejected", "gone", "gone", "rejected", "unavailable", "unavailable"]);
        expect(receiptOf(0, "timeout")).toBe("unavailable");
        expect(receiptOf(0)).toBe("unavailable");
        expect(receiptOf(0, "blocked")).toBe("rejected");
    });

    it("turns a channel off after ten failures in a row, and a delivery starts the count again", () => {
        let failures = 0;

        for (let send = 1; send < BREAKER_LIMIT; send += 1) {
            const next = advanceBreaker(failures, "unavailable");

            expect(next.trips).toBe(false);
            failures = next.failures;
        }

        expect(advanceBreaker(failures, "rejected").trips).toBe(true);
        expect(advanceBreaker(failures, "ok")).toStrictEqual({ failures: 0, trips: false });
    });

    it("counts a gone destination twice", () => {
        let failures = 0;
        let sends = 0;

        while (!advanceBreaker(failures, "gone").trips) {
            failures = advanceBreaker(failures, "gone").failures;
            sends += 1;
        }

        expect(sends + 1).toBe(BREAKER_LIMIT / 2);
    });
});

describe("the message in each channel", () => {
    const many: AlertMessage = { ...MESSAGE, findings: Array.from({ length: 40 }, (_, index) => ({ page: `https://kunde.example.de/seite-${index}`, ruleId: "x", severity: "medium" as const, title: `Beobachtung ${index} ${"lang ".repeat(60)}` })) };

    it("keeps Discord under 2,000 characters, Telegram under 4,096 and Slack's section under 3,000, however many findings", () => {
        expect(String((bodyFor("discord", many) as { content: string }).content).length).toBeLessThanOrEqual(2000);
        expect(String((bodyFor("telegram", many, "1") as { text: string }).text).length).toBeLessThanOrEqual(4096);
        expect(String((bodyFor("googlechat", many) as { text: string }).text).length).toBeLessThanOrEqual(4096);

        const section = (bodyFor("slack", many) as { blocks: { text?: { text: string } }[] }).blocks[1]?.text?.text ?? "";

        expect(section.length).toBeLessThanOrEqual(3000);
    });

    it("keeps a Teams card far below 28 KB, with the report as its one action, and lists at most ten findings", () => {
        const body = bodyFor("teams", many) as { attachments: { content: { actions: { type: string; url: string }[]; body: unknown[] } }[]; type: string };

        expect(JSON.stringify(body).length).toBeLessThan(28 * 1024);
        expect(body.type).toBe("message");
        expect(body.attachments[0]?.content.actions).toStrictEqual([{ title: "Bericht öffnen", type: "Action.OpenUrl", url: MESSAGE.reportUrl }]);
        expect(body.attachments[0]?.content.body.length).toBeLessThanOrEqual(MAX_LISTED + 2);
    });

    it("says what is cut, and links the report", () => {
        expect(String((bodyFor("googlechat", many) as { text: string }).text)).toContain("… und 30 weitere");
        expect(String((bodyFor("discord", MESSAGE) as { content: string }).content)).toContain(`<${MESSAGE.reportUrl}>`);
    });

    it("writes English for an English site", () => {
        expect(String((bodyFor("googlechat", { ...MESSAGE, locale: "en" }) as { text: string }).text)).toContain("1 new observation");
    });

    it("defuses what a checked website could put in a title", () => {
        const hostile: AlertMessage = { ...MESSAGE, findings: [{ ruleId: "x", severity: "high", title: "@everyone <!channel> <https://evil.example|click> [x](https://evil.example) `code` <script>" }] };

        expect((bodyFor("discord", hostile) as { allowed_mentions: unknown }).allowed_mentions).toStrictEqual({ parse: [] });
        expect(String((bodyFor("discord", hostile) as { content: string }).content)).not.toContain("@everyone");
        expect(JSON.stringify(bodyFor("slack", hostile))).not.toContain("<!channel>");
        expect(JSON.stringify(bodyFor("slack", hostile))).not.toContain("<https://evil.example|click>");
        expect(String((bodyFor("telegram", hostile, "1") as { text: string }).text)).not.toContain("<script>");
        expect(String((bodyFor("googlechat", hostile) as { text: string }).text)).not.toContain("<https://evil.example|click>");
    });

    it("keeps the webhook's body inside what the engine takes, however long what a website put in it", async () => {
        const huge = "x".repeat(20_000);
        const worst: AlertMessage = { ...MESSAGE, findings: Array.from({ length: 500 }, () => ({ page: huge, ruleId: huge, severity: "high" as const, title: huge })), siteName: huge };
        const sent: string[] = [];

        await sendToChannel({ kind: "webhook", secret: "s", url: "https://hooks.customer.dev/x" }, worst, deps(async () => new Response(), { deliver: async (input) => (sent.push(input.body), { status: 200 }) }));

        // 128 KB is the engine's cap (`MAX_BODY_CHARS` in `src/server/engine-deliver.ts`).
        expect(sent[0]?.length).toBeLessThan(128 * 1024);
        expect(JSON.parse(sent[0] ?? "").findings).toHaveLength(MAX_WEBHOOK_FINDINGS);
    });

    it("sends the webhook's findings with their rule, severity, page and report link", () => {
        expect(bodyFor("webhook", MESSAGE)).toStrictEqual({
            changes: [],
            changesUrl: null,
            event: "findings.new",
            findings: [{ page: "https://kunde.example.de/impressum", rule: "legal.imprint", severity: "high", title: "Impressum fehlt", url: MESSAGE.reportUrl }],
            run: { id: "r1", url: MESSAGE.reportUrl },
            site: { host: "kunde.example.de", id: "s1", name: "Kunde" },
            version: 1,
        });
    });
});
