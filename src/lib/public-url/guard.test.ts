import { describe, expect, it, vi } from "vitest";

import { createHostGuard, judgeHost, resolvesToPublic } from "@/lib/public-url/guard";

const answer = (...addresses: string[]) =>
    vi.fn(async () =>
        addresses.map((address) => {
            return { address };
        }),
    );

describe("resolvesToPublic", () => {
    it("accepts a host whose addresses are all public", async () => {
        await expect(resolvesToPublic("example.test", answer("93.184.216.34", "2606:4700:4700::1111"))).resolves.toBe(true);
    });

    it("refuses a host that resolves to a private address", async () => {
        await expect(resolvesToPublic("intranet.example.test", answer("10.0.0.5"))).resolves.toBe(false);
    });

    it("refuses a host with one private address among public ones", async () => {
        await expect(resolvesToPublic("mixed.example.test", answer("93.184.216.34", "127.0.0.1"))).resolves.toBe(false);
    });

    it("refuses a host that resolves to nothing or fails to resolve", async () => {
        await expect(resolvesToPublic("empty.example.test", answer())).resolves.toBe(false);
        await expect(
            resolvesToPublic("gone.example.test", async () => {
                throw new Error("ENOTFOUND");
            }),
        ).resolves.toBe(false);
    });

    it("answers for a public address literal without asking DNS", async () => {
        const resolve = answer();

        await expect(resolvesToPublic("8.8.8.8", resolve)).resolves.toBe(true);
        expect(resolve).not.toHaveBeenCalled();
    });

    it("refuses a private address literal, with or without brackets", async () => {
        await expect(resolvesToPublic("[::1]", answer("::1"))).resolves.toBe(false);
        await expect(resolvesToPublic("127.0.0.1", answer("127.0.0.1"))).resolves.toBe(false);
    });
});

describe("createHostGuard", () => {
    it("asks DNS once per host during one check", async () => {
        const resolve = answer("93.184.216.34");
        const guard = createHostGuard(resolve);

        await expect(guard("example.test")).resolves.toBe(true);
        await expect(guard("example.test")).resolves.toBe(true);
        await expect(guard("other.test")).resolves.toBe(true);
        expect(resolve).toHaveBeenCalledTimes(2);
    });
});

describe("createHostGuard with a limit on hosts", () => {
    it("refuses a new host past the limit without asking DNS, and keeps answering for the hosts it already knows", async () => {
        const resolve = answer("93.184.216.34");
        const onLimit = vi.fn();
        const guard = createHostGuard(resolve, { maxHosts: 2, onLimit });

        await expect(guard("a.test")).resolves.toBe(true);
        await expect(guard("b.test")).resolves.toBe(true);
        await expect(guard("c.test")).resolves.toBe(false);
        await expect(guard("d.test")).resolves.toBe(false);
        await expect(guard("a.test")).resolves.toBe(true);
        expect(resolve).toHaveBeenCalledTimes(2);
        expect(onLimit).toHaveBeenCalledTimes(2);
    });

    it("never lets a host through because of the limit, and does not remember a refused one", async () => {
        const resolve = answer("93.184.216.34");
        const guard = createHostGuard(resolve, { maxHosts: 0 });

        await expect(guard("a.test")).resolves.toBe(false);
        expect(resolve).not.toHaveBeenCalled();

        // A refused host takes no place in the cache: the host that was asked first stays known, and the refused one is neither looked up nor remembered.
        const asked = answer("93.184.216.34");
        const roomForOne = createHostGuard(asked, { maxHosts: 1 });

        await expect(roomForOne("a.test")).resolves.toBe(true);
        await expect(roomForOne("b.test")).resolves.toBe(false);
        await expect(roomForOne("b.test")).resolves.toBe(false);
        await expect(roomForOne("a.test")).resolves.toBe(true);
        expect(asked).toHaveBeenCalledTimes(1);
    });

    it("has no limit unless asked for one", async () => {
        const resolve = answer("93.184.216.34");
        const guard = createHostGuard(resolve);

        for (let index = 0; index < 600; index += 1) {
            // eslint-disable-next-line no-await-in-loop -- one host after the other
            await guard(`h${String(index)}.test`);
        }

        expect(resolve).toHaveBeenCalledTimes(600);
    });
});

describe("judgeHost", () => {
    it("keeps the checked addresses with the verdict", async () => {
        await expect(judgeHost("example.test", answer("93.184.216.34", "10.0.0.1"))).resolves.toStrictEqual({
            addresses: ["93.184.216.34", "10.0.0.1"],
            verdict: "private",
        });
        await expect(judgeHost("example.test", answer("93.184.216.34"))).resolves.toStrictEqual({ addresses: ["93.184.216.34"], verdict: "public" });
    });

    it.each([
        "10.0.0.1",
        "172.16.0.1",
        "172.31.255.254",
        "192.168.0.1",
        "169.254.169.254",
        "127.0.0.1",
        "100.64.0.1",
        "0.0.0.0",
        "224.0.0.1",
        "::1",
        "::",
        "fc00::1",
        "fd00::1",
        "fe80::1",
        "ff02::1",
        "::ffff:10.0.0.1",
        "::ffff:a00:1",
        "64:ff9b::a00:1",
    ])("judges a name that resolves to %s as private", async (address) => {
        await expect(judgeHost("name.example.test", answer(address))).resolves.toMatchObject({ verdict: "private" });
    });

    it("tells a name with no address and a failed lookup apart from a private one", async () => {
        await expect(judgeHost("empty.example.test", answer())).resolves.toStrictEqual({ addresses: [], verdict: "no-address" });
        await expect(
            judgeHost("gone.example.test", async () => {
                throw new Error("ENOTFOUND");
            }),
        ).resolves.toStrictEqual({ addresses: [], verdict: "error" });
    });

    it("judges an address literal without asking DNS", async () => {
        const resolve = answer("93.184.216.34");

        await expect(judgeHost("[fd00::1]", resolve)).resolves.toMatchObject({ verdict: "private" });
        await expect(judgeHost("8.8.8.8", resolve)).resolves.toMatchObject({ verdict: "public" });
        expect(resolve).not.toHaveBeenCalled();
    });

    it("gives up on a lookup that takes longer than the limit", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout"] });

        try {
            const judged = judgeHost("slow.example.test", async () => new Promise(() => undefined), 3000);

            await vi.advanceTimersByTimeAsync(3000);
            await expect(judged).resolves.toStrictEqual({ addresses: [], verdict: "error" });
        } finally {
            vi.useRealTimers();
        }
    });
});
