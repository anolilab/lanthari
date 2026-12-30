import { describe, expect, it } from "vitest";

import { currentKeyId, isSecretBoxAvailable, keyedHash, open, SECRET_BOX_UNAVAILABLE, seal, sealedState } from "../../lunora/lib/secret-box";

const source = { env: { DATA_ENCRYPTION_KEY: "k".repeat(40) } };

describe("secret box", () => {
    it("opens what it sealed", async () => {
        const sealed = await seal(source, "payout-details", "org-1", "DE89 3704 0044 0532 0130 00");

        expect(sealed).not.toContain("DE89");
        expect(await open(source, "payout-details", "org-1", sealed)).toBe("DE89 3704 0044 0532 0130 00");
    });

    it("seals the same text differently each time", async () => {
        expect(await seal(source, "payout-details", "org-1", "same")).not.toBe(await seal(source, "payout-details", "org-1", "same"));
    });

    it("does not open as another kind", async () => {
        const sealed = await seal(source, "payout-details", "org-1", "secret");

        expect(await open(source, "alert-channel", "org-1", sealed)).toBeUndefined();
    });

    it("does not open for another record", async () => {
        const sealed = await seal(source, "payout-details", "org-1", "secret");

        expect(await open(source, "payout-details", "org-2", sealed)).toBeUndefined();
    });

    it("does not open when any byte changed", async () => {
        const sealed = await seal(source, "payout-details", "org-1", "secret");
        const middle = Math.floor(sealed.length / 2);
        const flipped = `${sealed.slice(0, middle)}${sealed[middle] === "A" ? "B" : "A"}${sealed.slice(middle + 1)}`;

        expect(await open(source, "payout-details", "org-1", flipped)).toBeUndefined();
        expect(await open(source, "payout-details", "org-1", sealed.slice(0, -2))).toBeUndefined();
    });

    it("does not open with another secret", async () => {
        const sealed = await seal(source, "payout-details", "org-1", "secret");

        expect(await open({ env: { DATA_ENCRYPTION_KEY: "j".repeat(40) } }, "payout-details", "org-1", sealed)).toBeUndefined();
    });

    it("does not open a text that is not a sealed one", async () => {
        expect(await open(source, "payout-details", "org-1", "")).toBeUndefined();
        expect(await open(source, "payout-details", "org-1", "plain text")).toBeUndefined();
        expect(await open(source, "payout-details", "org-1", "v1.")).toBeUndefined();
        expect(await open(source, "payout-details", "org-1", "v1.!!!")).toBeUndefined();
    });

    it("throws a fixed code without a usable secret, and opens nothing", async () => {
        const sealed = await seal(source, "payout-details", "org-1", "secret");

        for (const missing of [{ env: {} }, {}, { env: { DATA_ENCRYPTION_KEY: "short" } }, { env: { DATA_ENCRYPTION_KEY: "" } }]) {
            await expect(seal(missing, "payout-details", "org-1", "secret")).rejects.toThrow(SECRET_BOX_UNAVAILABLE);
            expect(await isSecretBoxAvailable(missing)).toBe(false);
            expect(await open(missing, "payout-details", "org-1", sealed)).toBeUndefined();
        }

        expect(await isSecretBoxAvailable(source)).toBe(true);
    });

    it("carries text beyond ASCII and an empty text", async () => {
        const text = "Müller & Söhne — 東京 🙂";

        expect(await open(source, "k", "r", await seal(source, "k", "r", text))).toBe(text);
        expect(await open(source, "k", "r", await seal(source, "k", "r", ""))).toBe("");
    });
});

describe("rotating the key", () => {
    const oldKey = { env: { DATA_ENCRYPTION_KEY: "o".repeat(40) } };
    const newKey = { env: { DATA_ENCRYPTION_KEY: "n".repeat(40) } };
    const rotated = { env: { DATA_ENCRYPTION_KEY: "n".repeat(40), DATA_ENCRYPTION_KEY_PREVIOUS: "o".repeat(40) } };

    it("names the key in the sealed text, and the name tells nothing of the secret", async () => {
        const sealed = await seal(oldKey, "payout-details", "org-1", "secret");
        const other = await seal(newKey, "payout-details", "org-1", "secret");

        expect(sealed).toMatch(/^v2\.[0-9a-f]{8}\.[\w-]+$/);
        expect(sealed.split(".")[1]).not.toBe(other.split(".")[1]);
        expect(sealed.split(".")[1]).toBe((await seal(oldKey, "payout-details", "org-2", "x")).split(".")[1]);
        expect(sealed).not.toContain("o".repeat(8));
    });

    it("opens what was sealed under the old key once it is set as the previous one, and seals under the new one", async () => {
        const sealed = await seal(oldKey, "payout-details", "org-1", "DE89");

        expect(await open(newKey, "payout-details", "org-1", sealed)).toBeUndefined();
        expect(await open(rotated, "payout-details", "org-1", sealed)).toBe("DE89");

        const resealed = await seal(rotated, "payout-details", "org-1", "DE89");

        expect(await open(newKey, "payout-details", "org-1", resealed)).toBe("DE89");
        expect(await open(oldKey, "payout-details", "org-1", resealed)).toBeUndefined();
    });

    it("keeps reading the first format, which names no key, under either key", async () => {
        const legacy = (await seal(oldKey, "payout-details", "org-1", "DE89")).replace(/^v2\.[0-9a-f]{8}\./, "v1.");

        expect(await open(oldKey, "payout-details", "org-1", legacy)).toBe("DE89");
        expect(await open(rotated, "payout-details", "org-1", legacy)).toBe("DE89");
        expect(await open(newKey, "payout-details", "org-1", legacy)).toBeUndefined();
    });

    it("ignores a previous key that is too short, and never seals under the previous key", async () => {
        const sealed = await seal(oldKey, "payout-details", "org-1", "DE89");

        expect(await open({ env: { ...newKey.env, DATA_ENCRYPTION_KEY_PREVIOUS: "short" } }, "payout-details", "org-1", sealed)).toBeUndefined();
        // reading still works with the previous key alone; writing does not
        expect(await open({ env: { DATA_ENCRYPTION_KEY_PREVIOUS: "o".repeat(40) } }, "payout-details", "org-1", sealed)).toBe("DE89");
        await expect(seal({ env: { DATA_ENCRYPTION_KEY_PREVIOUS: "o".repeat(40) } }, "payout-details", "org-1", "x")).rejects.toThrow(SECRET_BOX_UNAVAILABLE);
    });

    it("tells from the key id alone whether a stored text can be opened, without opening it", async () => {
        const sealed = await seal(oldKey, "payout-details", "org-1", "DE89");
        const legacy = sealed.replace(/^v2\.[0-9a-f]{8}\./, "v1.");

        expect(await sealedState(oldKey, sealed)).toBe("readable");
        expect(await sealedState(rotated, sealed)).toBe("readable");
        expect(await sealedState(newKey, sealed)).toBe("unreadable");
        expect(await sealedState({ env: {} }, sealed)).toBe("unreadable");
        expect(await sealedState(newKey, legacy)).toBe("unknown");
        expect(await sealedState(newKey, "plain text")).toBe("unreadable");
    });
});

describe("keyedHash", () => {
    const source = { env: { DATA_ENCRYPTION_KEY: "a".repeat(40) } };

    it("is stable for one key and text, and differs by text, purpose and key", async () => {
        const hash = await keyedHash(source, "purpose", "text");

        expect(hash).toMatch(/^[0-9a-f]{8}\.[0-9a-f]{64}$/);
        expect(await keyedHash(source, "purpose", "text")).toBe(hash);
        expect(await keyedHash(source, "purpose", "other")).not.toBe(hash);
        expect(await keyedHash(source, "another", "text")).not.toBe(hash);
        expect(await keyedHash({ env: { DATA_ENCRYPTION_KEY: "b".repeat(40) } }, "purpose", "text")).not.toBe(hash);
        expect((await keyedHash(source, "purpose", "text")).split(".")[0]).toBe(await currentKeyId(source));
    });

    it("needs a usable secret", async () => {
        await expect(keyedHash({ env: {} }, "purpose", "text")).rejects.toThrow(SECRET_BOX_UNAVAILABLE);
        expect(await currentKeyId({ env: {} })).toBeUndefined();
    });
});
