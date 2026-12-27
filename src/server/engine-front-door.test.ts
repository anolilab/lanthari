import type { Server } from "node:http";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Check } from "@/server/engine-server";
import { createEngineServer } from "@/server/engine-server";
import { publicResolver } from "@/server/engine-fixture";

/**
 * The engine's front door judges an address with the default policy, which lets nothing local through: a port, a loopback name or address, a
 * private or link-local address is refused with the reason `checkUrl` gives, and no check and no scan starts. Nothing a client sends can name a policy.
 */

const check = vi.fn<Check>(async () => ({ report: { ok: "report" }, startLoaded: true }));
const batchScan = vi.fn(async () => ({ error: "no_pages" as const, ok: false as const }));
const server: Server = createEngineServer(check, { accessibility: batchScan, resolve: publicResolver, secrets: [] });

const post = async (path: string, value: unknown): Promise<unknown> => {
    const address = server.address();

    if (typeof address !== "object" || address === null) {
        throw new Error("the engine server is not listening");
    }

    const response = await fetch(`http://127.0.0.1:${String(address.port)}${path}`, {
        body: JSON.stringify(value),
        headers: { "content-type": "application/json" },
        method: "POST",
    });

    return response.json();
};

const REFUSED = [
    ["http://localhost", "blocked_host"],
    ["http://127.0.0.1", "blocked_host"],
    ["http://10.0.0.1", "blocked_host"],
    ["http://169.254.169.254", "blocked_host"],
    ["http://localhost:3000", "port"],
    ["http://127.0.0.1:8080", "port"],
    ["http://10.0.0.1:8080", "port"],
] as const;

beforeAll(async () => new Promise<void>((resolve) => void server.listen(0, "127.0.0.1", resolve)));

afterAll(async () => new Promise<void>((resolve) => void server.close(() => resolve())));

describe("the engine's front door", () => {
    it.each(REFUSED)("refuses %s for a check with the reason %s", async (url, reason) => {
        check.mockClear();

        await expect(post("/check", { url })).resolves.toStrictEqual({ reason, refused: "checkUrl" });
        expect(check).not.toHaveBeenCalled();
    });

    it.each(REFUSED)("refuses %s for an accessibility batch with the reason %s", async (origin, reason) => {
        batchScan.mockClear();

        await expect(post("/accessibility", { origin, pages: [`${origin}/a`] })).resolves.toStrictEqual({ reason, refused: "checkUrl" });
        expect(batchScan).not.toHaveBeenCalled();
    });
});
