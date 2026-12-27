import type { Server } from "node:http";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { ResolveAddresses } from "@/lib/public-url/guard";
import type { Check } from "@/server/engine-server";
import { createEngineServer } from "@/server/engine-server";

/**
 * The engine's front door resolves the host name of the start address before anything starts, and refuses a name that has a non-public address,
 * with the reason of a literal one. The resolver is injected: no test here asks DNS.
 */

const PUBLIC = "93.184.216.34";

const names = new Map<string, string[] | Error>();

const resolve: ResolveAddresses = async (hostname) => {
    const answer = names.get(hostname);

    if (answer === undefined || answer instanceof Error) {
        throw answer ?? Object.assign(new Error("not found"), { code: "ENOTFOUND" });
    }

    return answer.map((address) => {
        return { address };
    });
};

const check = vi.fn<Check>(async () => ({ report: { ok: "report" }, startLoaded: true }));
const batchScan = vi.fn(async () => ({ error: "no_pages" as const, ok: false as const }));
const server: Server = createEngineServer(check, { accessibility: batchScan, resolve, secrets: [] });

const post = async (path: string, value: unknown, on: Server = server): Promise<{ body: unknown; status: number }> => {
    const address = on.address();

    if (typeof address !== "object" || address === null) {
        throw new Error("the engine server is not listening");
    }

    const response = await fetch(`http://127.0.0.1:${String(address.port)}${path}`, {
        body: JSON.stringify(value),
        headers: { "content-type": "application/json" },
        method: "POST",
    });

    return { body: await response.json(), status: response.status };
};

beforeAll(async () => {
    await new Promise<void>((done) => void server.listen(0, "127.0.0.1", done));
});

afterAll(async () => {
    await new Promise((done) => void server.close(done));
});

const PRIVATE_ANSWERS: ReadonlyArray<readonly [string, string]> = [
    ["10.x", "10.0.0.1"],
    ["172.16.x", "172.16.0.1"],
    ["172.31.x", "172.31.255.254"],
    ["192.168.x", "192.168.0.1"],
    ["link-local", "169.254.169.254"],
    ["loopback", "127.0.0.1"],
    ["shared (CGNAT)", "100.64.0.1"],
    ["unspecified", "0.0.0.0"],
    ["multicast", "224.0.0.1"],
    ["IPv6 loopback", "::1"],
    ["IPv6 unique-local", "fc00::1"],
    ["IPv6 unique-local (fd)", "fd00::1"],
    ["IPv6 link-local", "fe80::1"],
    ["IPv6 mapped private", "::ffff:10.0.0.1"],
    ["IPv6 mapped private (hex)", "::ffff:a00:1"],
];

describe("a name that resolves to a private address", () => {
    it.each(PRIVATE_ANSWERS)("is refused up front when it resolves to a %s address", async (_kind, address) => {
        check.mockClear();
        names.set("points-inside.example.test", [address]);

        const { body, status } = await post("/check", { url: "https://points-inside.example.test/page" });

        expect(status).toBe(200);
        expect(body).toStrictEqual({ reason: "blocked_host", refused: "checkUrl" });
        expect(check).not.toHaveBeenCalled();
    });

    it("is refused when one of two answers is private", async () => {
        check.mockClear();
        names.set("mixed.example.test", [PUBLIC, "10.0.0.1"]);

        await expect(post("/check", { url: "https://mixed.example.test" })).resolves.toMatchObject({ body: { reason: "blocked_host", refused: "checkUrl" } });
        expect(check).not.toHaveBeenCalled();
    });

    it("is refused for the accessibility batch as well", async () => {
        batchScan.mockClear();
        names.set("batch.example.test", ["192.168.0.1"]);

        const { body } = await post("/accessibility", { origin: "https://batch.example.test", pages: ["https://batch.example.test/a"] });

        expect(body).toStrictEqual({ reason: "blocked_host", refused: "checkUrl" });
        expect(batchScan).not.toHaveBeenCalled();
    });
});

describe("a name that does not resolve to a private address", () => {
    it("starts the check for a public name", async () => {
        check.mockClear();
        names.set("public.example.test", [PUBLIC, "2606:4700:4700::1111"]);

        await expect(post("/check", { url: "https://public.example.test" })).resolves.toMatchObject({ body: { startLoaded: true }, status: 200 });
        expect(check).toHaveBeenCalledTimes(1);
    });

    it.each([
        ["does not exist", new Error("no such name")],
        ["answers with nothing", [] as string[]],
    ])("is not refused here when it %s: that stays the check's own finding", async (_why, answer) => {
        check.mockClear();
        names.set("dead.example.test", answer);

        await expect(post("/check", { url: "https://dead.example.test" })).resolves.toMatchObject({ body: { startLoaded: true } });
        expect(check).toHaveBeenCalledTimes(1);
    });

    it("is not refused here when the lookup fails: the connection judges it again", async () => {
        check.mockClear();
        names.set("flaky.example.test", Object.assign(new Error("server failure"), { code: "ESERVFAIL" }));

        await expect(post("/check", { url: "https://flaky.example.test" })).resolves.toMatchObject({ body: { startLoaded: true } });
        expect(check).toHaveBeenCalledTimes(1);
    });
});

describe("an address that was refused before the name is asked", () => {
    it.each([
        "http://localhost",
        "http://127.0.0.1",
        "http://2130706433",
        "http://0x7f.1",
        "http://[::ffff:a00:1]",
        "http://[fd00::1]",
        "http://[::ffff:169.254.169.254]",
        "https://metadata.google.internal",
        "http://localhost:3000",
    ])("%s is refused as it was, and DNS is not asked", async (url) => {
        const asked = vi.fn(resolve);
        const own = createEngineServer(check, { resolve: asked, secrets: [] });

        await new Promise<void>((done) => void own.listen(0, "127.0.0.1", done));

        try {
            const { body } = await post("/check", { url }, own);

            expect(body).toMatchObject({ refused: "checkUrl" });
            expect(asked).not.toHaveBeenCalled();
        } finally {
            await new Promise((done) => void own.close(done));
        }
    });
});
