import { describe, expect, it } from "vitest";

import { sendOnce } from "../../lunora/lib/send-once";

/** The shared send-once rule: one claim, one mail per address, and the claim goes back only when nothing was sent. */

const harness = (options: { claimed?: boolean; failOn?: string } = {}) => {
    const log = { events: [] as { event: string; fields?: Record<string, unknown> }[], released: [] as string[], sent: [] as string[] };
    const deps = {
        claim: async () => options.claimed ?? true,
        log: (event: string, fields?: Record<string, unknown>) => {
            log.events.push({ event, ...(fields === undefined ? {} : { fields }) });
        },
        release: async (key: string) => {
            log.released.push(key);
        },
        send: async ({ to }: { subject: string; text: string; to: string }) => {
            if (to === options.failOn) {
                throw new Error("provider down");
            }

            log.sent.push(to);
        },
    };

    return { deps, log };
};

const mailTo = (_context: unknown, to: string) => ({ subject: `for ${to}`, text: "x" });

describe("sendOnce", () => {
    it("sends one mail to each address and counts them", async () => {
        const { deps, log } = harness();

        expect(await sendOnce(deps, "k", async () => ({ emails: ["a@x", "b@x"] }), mailTo)).toEqual({ claimed: true, sent: 2 });
        expect(log.sent).toEqual(["a@x", "b@x"]);
    });

    it("sends nothing when the claim is already taken", async () => {
        const { deps, log } = harness({ claimed: false });

        expect(await sendOnce(deps, "k", async () => ({ emails: ["a@x"] }), mailTo)).toEqual({ claimed: false, sent: 0 });
        expect(log.sent).toEqual([]);
        expect(log.released).toEqual([]);
    });

    it("gives the claim back when the first send fails, so the retry sends", async () => {
        const { deps, log } = harness({ failOn: "a@x" });

        await expect(sendOnce(deps, "k", async () => ({ emails: ["a@x", "b@x"] }), mailTo)).rejects.toThrow("provider down");
        expect(log.released).toEqual(["k"]);
    });

    it("gives the claim back when the lookup fails before anything went out", async () => {
        const { deps, log } = harness();

        await expect(
            sendOnce(
                deps,
                "k",
                async () => {
                    throw new Error("lookup failed");
                },
                mailTo,
            ),
        ).rejects.toThrow("lookup failed");
        expect(log.released).toEqual(["k"]);
    });

    it("keeps the claim when a send fails after another one went out: a partial send is not repeated", async () => {
        const { deps, log } = harness({ failOn: "b@x" });

        await expect(sendOnce(deps, "k", async () => ({ emails: ["a@x", "b@x"] }), mailTo)).rejects.toThrow("provider down");
        expect(log.sent).toEqual(["a@x"]);
        expect(log.released).toEqual([]);
        expect(log.events).toEqual([{ event: "mail.partial_send", fields: { error: "Error", sent: 1, total: 2 } }]);
    });
});
