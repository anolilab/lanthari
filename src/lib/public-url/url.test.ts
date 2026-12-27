import { describe, expect, it } from "vitest";

import { checkUrl, isPublicIp } from "@/lib/public-url/url";

describe("isPublicIp", () => {
    it.each(["8.8.8.8", "1.1.1.1", "93.184.216.34", "2606:4700:4700::1111"])("accepts the public address %s", (ip) => {
        expect(isPublicIp(ip)).toBe(true);
    });

    it.each([
        "127.0.0.1",
        "10.0.0.1",
        "172.16.0.1",
        "192.168.1.1",
        "169.254.169.254",
        "100.64.0.1",
        "0.0.0.0",
        "224.0.0.1",
        "::1",
        "fe80::1",
        "fc00::1",
        "::ffff:127.0.0.1",
        "::ffff:10.0.0.1",
        "64:ff9b::7f00:1",
    ])("refuses the non-public address %s", (ip) => {
        expect(isPublicIp(ip)).toBe(false);
    });
});

describe("checkUrl", () => {
    it("accepts a plain https URL", () => {
        expect(checkUrl("https://example.test/path")).toStrictEqual({ url: new URL("https://example.test/path") });
    });

    it.each(["", "not a url", "ftp://example.test/", "https://user:pw@example.test/", `https://example.test/${"a".repeat(2100)}`])(
        "rejects %j as invalid",
        (input) => {
            expect(checkUrl(input)).toStrictEqual({ error: "invalid_url" });
        },
    );

    it("rejects a port other than the default", () => {
        expect(checkUrl("https://example.test:8443/")).toStrictEqual({ error: "port" });
    });

    it.each(["http://127.0.0.1/", "http://[::1]/", "http://169.254.169.254/", "http://localhost/", "https://printer.local/", "http://10.0.0.5/"])(
        "blocks %s",
        (input) => {
            expect(checkUrl(input)).toStrictEqual({ error: "blocked_host" });
        },
    );
});
