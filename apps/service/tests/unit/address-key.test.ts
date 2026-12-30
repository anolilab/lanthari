import { describe, expect, it } from "vitest";

import { addressKey } from "../../lunora/lib/address-key";

describe("addressKey", () => {
    it("keeps an IPv4 address", () => {
        expect(addressKey("203.0.113.7")).toBe("203.0.113.7");
    });

    it("keys an IPv6 address by its /64, however it is written", () => {
        expect(addressKey("2001:db8:12:34:aaaa:bbbb:cccc:dddd")).toBe("2001:db8:12:34::/64");
        expect(addressKey("2001:0DB8:0012:0034::1")).toBe("2001:db8:12:34::/64");
        expect(addressKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
        expect(addressKey("2001:db8:12:34:1::")).toBe(addressKey("2001:db8:12:34:ffff::1"));
    });
});
