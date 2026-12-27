import { describe, expect, it } from "vitest";

import { hashVisitor } from "../../lunora/lib/visitor-hash";
import { addressRange, mayCreateOrganization, ORGANIZATION_CREATE_PATH, ORGANIZATIONS_PER_RANGE_PER_DAY } from "../../lunora/lib/range-cap";

/** The counter of `lunora/abuse.ts`, as a map: refuses once a key's limit is used up. */
const counter = () => {
    const used = new Map<string, number>();

    return {
        keys: used,
        take: async (key: string, limit: number): Promise<boolean> => {
            const count = used.get(key) ?? 0;

            if (count >= limit) {
                return false;
            }

            used.set(key, count + 1);

            return true;
        },
    };
};

const SECRET = "test-secret-of-the-worker";
const hash = (range: string) => hashVisitor(SECRET, range);
const create = (ip: string | undefined, take: ReturnType<typeof counter>["take"]) => mayCreateOrganization({ ip, path: ORGANIZATION_CREATE_PATH }, take, hash);

describe("address ranges", () => {
    it("groups IPv4 by /24, IPv6 by /64, and an IPv4-mapped address as IPv4", () => {
        expect(addressRange("203.0.113.7")).toBe("203.0.113.0/24");
        expect(addressRange("203.0.113.250")).toBe("203.0.113.0/24");
        expect(addressRange("203.0.114.7")).toBe("203.0.114.0/24");
        expect(addressRange("2001:db8:1:2:aaaa::1")).toBe(addressRange("2001:DB8:1:2:bbbb::9"));
        expect(addressRange("2001:db8:1:2::1")).not.toBe(addressRange("2001:db8:1:3::1"));
        expect(addressRange("::ffff:203.0.113.9")).toBe("203.0.113.0/24");
    });

    it("has no range for a missing or loopback address", () => {
        expect(addressRange(undefined)).toBeUndefined();
        expect(addressRange("")).toBeUndefined();
        expect(addressRange("127.0.0.1")).toBeUndefined();
        expect(addressRange("::1")).toBeUndefined();
        expect(addressRange("::ffff:127.0.0.1")).toBeUndefined();
    });
});

describe("free organisations per range", () => {
    it("lets a range create its share per day and refuses the next, whatever address in the range it comes from", async () => {
        const { take } = counter();

        for (let index = 0; index < ORGANIZATIONS_PER_RANGE_PER_DAY; index += 1) {
            expect(await create(`203.0.113.${index + 1}`, take)).toBe(true);
        }

        expect(await create("203.0.113.200", take)).toBe(false);
    });

    it("counts another range separately", async () => {
        const { take } = counter();

        for (let index = 0; index < ORGANIZATIONS_PER_RANGE_PER_DAY; index += 1) {
            await create("203.0.113.1", take);
        }

        expect(await create("203.0.114.1", take)).toBe(true);
        expect(await create("2001:db8:1:2::1", take)).toBe(true);
    });

    it("stops one IPv6 /64 rotating through its addresses", async () => {
        const { take } = counter();

        for (let index = 0; index < ORGANIZATIONS_PER_RANGE_PER_DAY; index += 1) {
            await create(`2001:db8:1:2:${index.toString(16)}::1`, take);
        }

        expect(await create("2001:db8:1:2:ffff::1", take)).toBe(false);
    });

    it("counts nothing for other requests or when there is no address", async () => {
        const { keys, take } = counter();

        expect(await mayCreateOrganization({ ip: "203.0.113.1", path: "/sign-in/email" }, take, hash)).toBe(true);
        expect(await create(undefined, take)).toBe(true);
        expect(keys.size).toBe(0);
    });
});

describe("the range in the counter key", () => {
    it("is a keyed hash, never the range: the key holds no address, and the same range gets the same key", async () => {
        const { keys, take } = counter();

        await create("203.0.113.7", take);
        await create("203.0.113.99", take);
        await create("2001:db8:1:2::1", take);

        const stored = [...keys.keys()];

        expect(stored).toHaveLength(2);
        expect(stored.every((key) => /^org:range:[A-Za-z0-9_-]{22}$/.test(key))).toBe(true);
        expect(stored.join()).not.toMatch(/203|0\.113|db8/);
        expect(keys.get(`org:range:${await hash("203.0.113.0/24")}`)).toBe(2);
    });

    it("counts nothing under a clear address when there is no secret: the call rejects", async () => {
        const { keys, take } = counter();

        await expect(mayCreateOrganization({ ip: "203.0.113.7", path: ORGANIZATION_CREATE_PATH }, take, (range) => hashVisitor("", range))).rejects.toThrow("no secret");
        expect(keys.size).toBe(0);
    });
});
