import { describe, expect, it } from "vitest";

import type { Transport } from "@/lib/site-check/fetch.server";
import { withHostLedger, hostLedger } from "@/lib/site-check/host-ledger";
import { askStartPage } from "@/lib/site-check/start-answer.server";

const resolve = async () => [{ address: "93.184.216.34", family: 4 }];

const answering = (status: number, headers: Record<string, string> = {}): { calls: string[]; transport: Transport } => {
    const calls: string[] = [];

    return {
        calls,
        transport: async ({ url }) => {
            calls.push(url.href);

            return {
                body: (async function* body() {
                    yield Buffer.from("<title>x</title>");
                })(),
                headers,
                status,
            };
        },
    };
};

describe("askStartPage", () => {
    it("asks the start page once and says nothing when it answers", async () => {
        const site = answering(200, { "content-type": "text/html" });

        await expect(askStartPage("https://example.test", { resolve, transport: site.transport })).resolves.toBeUndefined();
        expect(site.calls).toStrictEqual(["https://example.test/"]);
    });

    it("says rate-limited for a 429 and for a 503 with Retry-After, and tells the check's ledger", async () => {
        const limited = answering(429, { "retry-after": "120" });
        const busy = answering(503, { "retry-after": "5" });

        await withHostLedger(async () => {
            await expect(askStartPage("https://example.test", { resolve, transport: limited.transport })).resolves.toBe("rate-limited");
            expect(hostLedger()?.stopped("https://example.test/robots.txt")).toBe("rate-limited");
        });
        await expect(askStartPage("https://other.test", { resolve, transport: busy.transport })).resolves.toBe("rate-limited");
    });

    it("says redirects for a start page that loops, after the redirect limit and no more", async () => {
        const calls: string[] = [];
        const transport: Transport = async ({ url }) => {
            calls.push(url.pathname);

            return {
                body: (async function* body() {})(),
                headers: { location: url.pathname === "/" ? "https://example.test/weiter" : "https://example.test/" },
                status: 302,
            };
        };

        await expect(askStartPage("https://example.test", { resolve, transport })).resolves.toBe("redirects");
        expect(calls).toHaveLength(6);
    });

    it("says other-site for a start page that leads to another registrable domain, and does not ask that domain", async () => {
        const calls: string[] = [];
        const transport: Transport = async ({ url }) => {
            calls.push(url.href);

            return { body: (async function* body() {})(), headers: { location: "https://signin.other.test/login" }, status: 302 };
        };

        await expect(askStartPage("https://example.test", { resolve, transport })).resolves.toBe("other-site");
        expect(calls).toStrictEqual(["https://example.test/"]);
    });

    it("lets the browsers try a bot challenge: a real browser may pass it, and the page asked for no pause", async () => {
        const site = answering(403, { "cf-mitigated": "challenge", "content-type": "text/html" });

        await expect(askStartPage("https://example.test", { resolve, transport: site.transport })).resolves.toBeUndefined();
    });

    it("lets the browsers try a site that does not answer: the page loads say why", async () => {
        const transport: Transport = async () => {
            throw new Error("boom");
        };

        await expect(askStartPage("https://example.test", { resolve, transport })).resolves.toBeUndefined();
    });
});
