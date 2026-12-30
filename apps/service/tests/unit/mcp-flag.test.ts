import { afterEach, describe, expect, it, vi } from "vitest";

import { isMcpEnabled, mcpEndpoint, mcpOrigin, mcpResource } from "../../lunora/mcp/catalog";

/** The one definition of the MCP flag: on by default, off with `MCP_ENABLED=0`, and off (with one log line) without a usable base URL. */

const URL_OK = "https://app.example";

afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
});

describe("isMcpEnabled", () => {
    it("is on when the flag is not set, empty or anything but 0", () => {
        expect(isMcpEnabled({ BETTER_AUTH_URL: URL_OK })).toBe(true);
        expect(isMcpEnabled({ BETTER_AUTH_URL: URL_OK, MCP_ENABLED: "" })).toBe(true);
        expect(isMcpEnabled({ BETTER_AUTH_URL: URL_OK, MCP_ENABLED: "1" })).toBe(true);
    });

    it("is off with MCP_ENABLED=0, and says nothing about it", () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

        expect(isMcpEnabled({ BETTER_AUTH_URL: URL_OK, MCP_ENABLED: "0" })).toBe(false);
        expect(isMcpEnabled({ MCP_ENABLED: "0" })).toBe(false);
        expect(error).not.toHaveBeenCalled();
    });

    it("is on for a loopback origin over http, as in development", () => {
        expect(isMcpEnabled({ BETTER_AUTH_URL: "http://localhost:5173" })).toBe(true);
        expect(isMcpEnabled({ BETTER_AUTH_URL: "http://127.0.0.1:8787" })).toBe(true);
    });

    it("is off, without throwing, when the base URL is missing, not a URL, or plain http outside loopback (the provider would refuse it)", () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);

        for (const BETTER_AUTH_URL of [undefined, "", "not a url", "http://app.example"]) {
            expect(isMcpEnabled({ BETTER_AUTH_URL })).toBe(false);
            expect(mcpEndpoint({ BETTER_AUTH_URL })).toBeUndefined();
            expect(mcpOrigin({ BETTER_AUTH_URL })).toBeUndefined();
        }
    });

    it("logs one error event per isolate, however often it is asked", async () => {
        const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const fresh = await import("../../lunora/mcp/catalog");

        for (let index = 0; index < 5; index += 1) {
            expect(fresh.isMcpEnabled({})).toBe(false);
        }

        expect(error).toHaveBeenCalledTimes(1);
        expect(String(error.mock.calls[0]?.[0])).toContain("mcp.disabled_no_origin");
        expect(String(error.mock.calls[0]?.[0])).toContain("BETTER_AUTH_URL");
    });
});

describe("mcpResource", () => {
    it("is the origin of the base URL plus /mcp, whatever path the base URL carries", () => {
        expect(mcpResource({ BETTER_AUTH_URL: "https://app.example/ignored/path" })).toBe("https://app.example/mcp");
    });

    it("still refuses a missing base URL when called directly: the callers ask isMcpEnabled first", () => {
        expect(() => mcpResource({})).toThrow(/BETTER_AUTH_URL/u);
    });
});
