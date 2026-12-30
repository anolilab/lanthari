/* eslint-disable @typescript-eslint/no-unsafe-type-assertion -- fakes of the browser's objects, which are far larger than what the guard uses */
import type { BrowserContext, Page } from "playwright-core";
import { describe, expect, it, vi } from "vitest";

import { addressPolicyOf, NO_ADDRESS_POLICY } from "@/lib/public-url/url";
import { createRequestGuard, guardContext } from "@/lib/site-check/capture/guard";

const answer = (...addresses: string[]) => vi.fn(async () => addresses.map((address) => ({ address })));

const PUBLIC = answer("93.184.216.34");

const LOCAL = [
    "http://localhost/",
    "http://127.0.0.1/",
    "http://10.0.0.1/",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]/",
    "http://localhost:3000/",
    "http://127.0.0.1:3000/",
    "https://printer.local/",
];

describe("createRequestGuard with the default policy", () => {
    it.each(LOCAL)("refuses %s as it does without a policy", async (url) => {
        await expect(createRequestGuard({ resolve: PUBLIC })(url)).resolves.toBe(false);
        await expect(createRequestGuard({ policy: NO_ADDRESS_POLICY, resolve: PUBLIC })(url)).resolves.toBe(false);
        await expect(createRequestGuard({ policy: addressPolicyOf([]), resolve: PUBLIC })(url)).resolves.toBe(false);
    });

    it("refuses a name that resolves to a private address, and lets a public one through", async () => {
        for (const policy of [undefined, NO_ADDRESS_POLICY]) {
            await expect(createRequestGuard({ policy, resolve: answer("10.0.0.5") })("https://intranet.example.test/")).resolves.toBe(false);
            await expect(createRequestGuard({ policy, resolve: PUBLIC })("https://example.test/")).resolves.toBe(true);
        }
    });
});

describe("createRequestGuard with an explicit policy", () => {
    const guard = createRequestGuard({ policy: addressPolicyOf(["localhost:3000", "127.0.0.1:8080"]), resolve: PUBLIC });

    it("lets only the listed pairs through", async () => {
        await expect(guard("http://localhost:3000/app.js")).resolves.toBe(true);
        await expect(guard("http://127.0.0.1:8080/")).resolves.toBe(true);
    });

    it.each([
        "http://localhost:3001/",
        "http://localhost/",
        "http://127.0.0.1:3000/",
        "http://127.0.0.1:8081/",
        "http://10.0.0.1:3000/",
        "http://169.254.169.254/",
        "ws://localhost:3000/",
        "ftp://localhost:3000/",
    ])("still refuses %s: another port, host or scheme than the listed ones", async (url) => {
        await expect(guard(url)).resolves.toBe(false);
    });

    it("keeps the allow option working as it did: a host name, on every port", async () => {
        const legacy = createRequestGuard({ allow: (hostname) => hostname === "localhost", resolve: PUBLIC });

        await expect(legacy("http://localhost:3000/")).resolves.toBe(true);
        await expect(legacy("http://localhost:9999/")).resolves.toBe(true);
        await expect(legacy("http://127.0.0.1:3000/")).resolves.toBe(false);
    });
});

describe("what a policy does not relax in the browser", () => {
    const setup = async (check: (url: string) => Promise<boolean>) => {
        const mainFrame = { page: (): Page => page };
        const page = { mainFrame: () => mainFrame } as unknown as Page;
        const embedded = { page: (): Page => page };
        let route: ((route: unknown) => Promise<void>) | undefined;
        let webSocket: ((socket: unknown) => Promise<void>) | undefined;
        const context = {
            addInitScript: vi.fn(),
            route: vi.fn(async (_pattern: string, run: (route: unknown) => Promise<void>) => {
                route = run;
            }),
            routeWebSocket: vi.fn(async (_pattern: string, run: (socket: unknown) => Promise<void>) => {
                webSocket = run;
            }),
        } as unknown as BrowserContext;
        const onRefused = vi.fn();

        await guardContext(context, page, check, { onRefused }, { refuseFrames: true });

        return {
            embeddedRequest: async (url: string) => {
                const handled = { abort: vi.fn(), continue: vi.fn() };

                await route?.({ ...handled, request: () => ({ frame: () => embedded, resourceType: () => "document", url: () => url }) });

                return handled;
            },
            onRefused,
            socket: async (url: string) => {
                const open = { close: vi.fn(), url: () => url };

                await webSocket?.(open);

                return open;
            },
        };
    };

    it("refuses a WebSocket even to an address the policy lists", async () => {
        const check = createRequestGuard({ policy: addressPolicyOf(["localhost:3000"]), resolve: PUBLIC });
        const { onRefused, socket } = await setup(check);
        const open = await socket("ws://localhost:3000/hot-reload");

        expect(open.close).toHaveBeenCalledWith({ code: 1008, reason: "refused" });
        expect(onRefused).toHaveBeenCalledWith({ resourceType: "websocket", url: "ws://localhost:3000/hot-reload" });
    });

    it("refuses a frame even when the address it loads is listed", async () => {
        const check = createRequestGuard({ policy: addressPolicyOf(["localhost:3000"]), resolve: PUBLIC });
        const { embeddedRequest, onRefused } = await setup(check);
        const handled = await embeddedRequest("http://localhost:3000/embed");

        expect(handled.abort).toHaveBeenCalledWith("blockedbyclient");
        expect(handled.continue).not.toHaveBeenCalled();
        expect(onRefused).toHaveBeenCalledWith(expect.objectContaining({ isFrameRefused: true }), expect.anything());
    });
});
