import { describe, expect, it } from "vitest";

import { BASE, serverUp } from "./harness";

const up = await serverUp();

/**
 * The anonymous free check. Only the refusals that come before the engine are reachable here: a success (or any request that
 * passes the bot check) would make the local engine check a public site, which these tests never do.
 */
const check = async (body: unknown, raw = false): Promise<{ json: Record<string, unknown>; status: number; cacheControl: string | null }> => {
    const response = await fetch(`${BASE}/api/check`, { body: raw ? (body as string) : JSON.stringify(body), headers: { "content-type": "application/json", origin: BASE }, method: "POST" });

    return { cacheControl: response.headers.get("cache-control"), json: (await response.json().catch(() => ({}))) as Record<string, unknown>, status: response.status };
};

describe.skipIf(!up)("public free check: refusals before any engine work (real dev worker)", () => {
    it("refuses a local, private, IP, internal or malformed address with the fixed code bad_address, even with a token", async () => {
        const addresses = [
            "localhost",
            "http://localhost",
            "127.0.0.1",
            "http://127.0.0.1",
            "10.0.0.1",
            "192.168.1.10",
            "169.254.169.254",
            "[::1]",
            "http://[::1]/",
            "2130706433",
            "0x7f000001",
            "printer.local",
            "intranet.internal",
            "router.home",
            "host.example",
            "singlelabel",
            "example.com:8080",
            "https://user:secret@example.com",
            "ftp://example.com",
            "javascript:alert(1)",
            "",
            "   ",
            "not a url at all",
        ];

        for (const address of addresses) {
            const result = await check({ address, token: "any-token" });

            expect(result, address).toMatchObject({ cacheControl: "no-store", json: { code: "bad_address" }, status: 400 });
            expect(Object.keys(result.json), address).toEqual(["code"]);
        }
    }, 60_000);

    it("answers bad_address for a body that is not JSON, has no address or an address of the wrong type", async () => {
        for (const body of [{}, { address: 42 }, { address: null }, { address: ["example.com"] }]) {
            expect(await check(body), JSON.stringify(body)).toMatchObject({ json: { code: "bad_address" }, status: 400 });
        }

        expect(await check("not json{", true)).toMatchObject({ json: { code: "bad_address" }, status: 400 });
    });

    it("an over-long address is cut at 2048 characters and refused, not passed on", async () => {
        expect(await check({ address: `${"a".repeat(3000)}.example.com`, token: "any-token" })).toMatchObject({ json: { code: "bad_address" } });
    });

    it("a public-looking address without a usable token is refused with bot_check_failed before anything else runs", async () => {
        const address = "bot-check.invalid-for-test.de";

        // No token, a non-string token, and a token over 2048 characters all fail closed without asking Cloudflare.
        for (const body of [{ address }, { address, token: "" }, { address, token: 123 }, { address, token: null }, { address, token: "t".repeat(2049) }]) {
            const result = await check(body);

            expect(result, JSON.stringify(body).slice(0, 80)).toMatchObject({ cacheControl: "no-store", json: { code: "bot_check_failed" }, status: 403 });
            expect(Object.keys(result.json)).toEqual(["code"]);
        }
    });

    it("the address is validated before the bot check: a bad address without a token is bad_address, not bot_check_failed", async () => {
        expect(await check({ address: "localhost" })).toMatchObject({ json: { code: "bad_address" }, status: 400 });
    });

    it("only POST is served", async () => {
        const response = await fetch(`${BASE}/api/check`, { method: "GET" });

        expect(response.status).not.toBe(200);
        expect(await response.text()).not.toContain("report");
    });
});
