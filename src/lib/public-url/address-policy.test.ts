import { describe, expect, it } from "vitest";

import { createHostGuard } from "@/lib/public-url/guard";
import { addressPolicyOf, checkUrl, NO_ADDRESS_POLICY } from "@/lib/public-url/url";

/** What `checkUrl` answered before the policy existed, for each input: the default policy must give exactly these. */
const TODAY: ReadonlyArray<[string, ReturnType<typeof checkUrl>]> = [
    ["https://example.test/", { url: new URL("https://example.test/") }],
    ["http://example.test/page?a=1", { url: new URL("http://example.test/page?a=1") }],
    ["http://localhost/", { error: "blocked_host" }],
    ["http://127.0.0.1/", { error: "blocked_host" }],
    ["http://10.0.0.1/", { error: "blocked_host" }],
    ["http://169.254.169.254/latest/meta-data/", { error: "blocked_host" }],
    ["http://[::1]/", { error: "blocked_host" }],
    ["https://printer.local/", { error: "blocked_host" }],
    ["http://localhost:3000/", { error: "port" }],
    ["http://127.0.0.1:8080/", { error: "port" }],
    ["http://10.0.0.1:8080/", { error: "port" }],
    ["https://example.test:8443/", { error: "port" }],
    ["http://intranet/", { error: "invalid_url" }],
    ["ftp://example.test/", { error: "invalid_url" }],
    ["https://user:pw@example.test/", { error: "invalid_url" }],
    ["", { error: "invalid_url" }],
    ["not a url", { error: "invalid_url" }],
];

describe("checkUrl with the default policy", () => {
    it.each(TODAY)("answers %j as it always did", (input, expected) => {
        expect(checkUrl(input)).toStrictEqual(expected);
        expect(checkUrl(input, NO_ADDRESS_POLICY)).toStrictEqual(expected);
    });

    it("lets a policy built from no entries do the same", () => {
        for (const [input, expected] of TODAY) {
            expect(checkUrl(input, addressPolicyOf([]))).toStrictEqual(expected);
        }
    });
});

describe("checkUrl with an explicit policy", () => {
    const policy = addressPolicyOf(["localhost:3000", "127.0.0.1:8080", "[::1]:9000", "Dev.Example.test.:4000"]);

    it.each(["http://localhost:3000/page", "http://127.0.0.1:8080/", "http://[::1]:9000/", "http://dev.example.test:4000/", "https://localhost:3000/"])(
        "lets %s through",
        (input) => {
            expect(checkUrl(input, policy)).toStrictEqual({ url: new URL(input) });
        },
    );

    it.each([
        ["http://localhost:3001/", "port"],
        ["http://localhost/", "blocked_host"],
        ["http://127.0.0.1:8081/", "port"],
        ["http://127.0.0.1:3000/", "port"],
        ["http://[::1]:9001/", "port"],
        ["http://dev.example.test:4001/", "port"],
        ["http://10.0.0.1:3000/", "port"],
        ["http://169.254.169.254:8080/", "port"],
        ["http://10.0.0.1/", "blocked_host"],
        ["https://example.test:3000/", "port"],
    ])("still refuses %s", (input, error) => {
        expect(checkUrl(input, policy)).toStrictEqual({ error });
    });

    it("still refuses credentials and other schemes for a listed pair", () => {
        expect(checkUrl("http://user:pw@localhost:3000/", policy)).toStrictEqual({ error: "invalid_url" });
        expect(checkUrl("ftp://localhost:3000/", policy)).toStrictEqual({ error: "invalid_url" });
    });

    it("judges a default port by its scheme", () => {
        const defaults = addressPolicyOf(["localhost:80"]);

        expect(checkUrl("http://localhost/", defaults)).toStrictEqual({ url: new URL("http://localhost/") });
        expect(checkUrl("https://localhost/", defaults)).toStrictEqual({ error: "blocked_host" });
    });

    it("does not change what the host guard says: a name is judged by its addresses, never by a port", async () => {
        const answer = async () => [{ address: "127.0.0.1" }];

        await expect(createHostGuard(answer)("localhost")).resolves.toBe(false);
    });
});

describe("addressPolicyOf", () => {
    it.each([
        "localhost",
        "localhost:0",
        "localhost:65536",
        "::1:3000",
        "a b:3000",
        "http://localhost:3000",
        "localhost:3000/path",
        "user@localhost:3000",
        ":3000",
    ])("rejects the entry %j", (entry) => {
        expect(() => addressPolicyOf([entry])).toThrow("Not a host:port pair");
    });

    it("answers for the host name alone through allowsHost, without a port", () => {
        const policy = addressPolicyOf(["localhost:3000"]);

        expect(policy.allowsHost("LOCALHOST")).toBe(true);
        expect(policy.allowsHost("127.0.0.1")).toBe(false);
        expect(NO_ADDRESS_POLICY.allowsHost("localhost")).toBe(false);
    });
});
