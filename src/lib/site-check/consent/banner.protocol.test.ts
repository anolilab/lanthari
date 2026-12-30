import { describe, expect, it } from "vitest";

import { createBannerDriver, MAX_INIT_ANSWERS } from "@/lib/site-check/consent/banner";
import type { BannerFrame, BannerPage } from "@/lib/site-check/consent/driver";

/**
 * The driver against a stand-in page that plays the rule library's content script, so these tests run without a
 * browser. They cover what a real page cannot be made to do on cue: a page that repeats a request, results that arrive
 * for another order, and messages of the wrong shape.
 */

type Send = (message: unknown) => Promise<unknown>;

const ORDER = /^autoconsentReceiveMessage\(\{"type":"(optIn|optOut)"\}\)$/u;

interface Hooks {
    /** Runs when the content script is put into the page; plays what the script would then report. */
    onInject?: (send: Send) => Promise<void>;
    /** Runs when the driver orders the script to opt in or out. */
    onOrder?: (order: string, send: Send) => Promise<void>;
}

const createStandIn = (hooks: Hooks) => {
    const expressions: string[] = [];
    let binding: ((source: { frame: BannerFrame }, message: unknown) => unknown) | undefined;
    let isInjected = false;

    const frame: BannerFrame = { evaluate: async () => undefined };
    const send: Send = async (message) => binding?.({ frame }, message);

    frame.evaluate = async (expression) => {
        expressions.push(expression);

        if (expression.startsWith("typeof ")) {
            return isInjected;
        }

        const order = ORDER.exec(expression)?.[1];

        if (order) {
            await hooks.onOrder?.(order, send);
        } else if (!expression.startsWith("autoconsentReceiveMessage(")) {
            // Anything else is the content script itself.
            isInjected = true;
            setTimeout(() => {
                void hooks.onInject?.(send);
            }, 0);
        }

        return undefined;
    };

    const page: BannerPage = {
        exposeBinding: async (_name, callback) => {
            binding = callback;
        },
        frames: () => [frame],
        mainFrame: () => frame,
    };

    return { expressions, page, send };
};

const driver = createBannerDriver({ actionTimeoutMs: 3000, detectTimeoutMs: 700 });

const reportsBanner =
    (extra?: (send: Send) => Promise<void>) =>
    async (send: Send): Promise<void> => {
        await send({ cmp: "stand-in-rule", type: "cmpDetected" });
        await send({ cmp: "stand-in-rule", type: "popupFound" });
        await extra?.(send);
    };

describe("banner driver protocol", () => {
    it("answers the script's request for settings once per document, however often the page repeats it", async () => {
        const { expressions, page } = createStandIn({
            onInject: async (send) => {
                await Promise.all(Array.from({ length: 5 }, async () => send({ type: "init" })));
            },
        });

        await expect(driver.detect(page)).resolves.toStrictEqual({ recognised: false, visible: false });
        expect(expressions.filter((expression) => expression.startsWith('autoconsentReceiveMessage({"type":"initResp"'))).toHaveLength(1);
    });

    it("stops answering settings requests after a fixed number of documents, however many frames the page opens", async () => {
        const injected = new Set<number>();
        let answers = 0;
        let binding: ((source: { frame: BannerFrame }, message: unknown) => unknown) | undefined;
        const frames: BannerFrame[] = Array.from({ length: MAX_INIT_ANSWERS * 3 }, (_unused, index): BannerFrame => {
            const frame: BannerFrame = {
                evaluate: async (expression) => {
                    if (expression.startsWith("typeof ")) {
                        return injected.has(index);
                    }

                    if (expression.startsWith('autoconsentReceiveMessage({"type":"initResp"')) {
                        answers += 1;
                    } else if (!expression.startsWith("autoconsentReceiveMessage(")) {
                        injected.add(index);
                        setTimeout(() => {
                            void binding?.({ frame }, { type: "init" });
                        }, 0);
                    }

                    return undefined;
                },
            };

            return frame;
        });
        const [main = { evaluate: async () => undefined }] = frames;
        const page: BannerPage = {
            exposeBinding: async (_name, callback) => {
                binding = callback;
            },
            frames: () => frames,
            mainFrame: () => main,
        };

        await driver.detect(page);

        expect(answers).toBe(MAX_INIT_ANSWERS);
    });

    it("ignores messages of the wrong shape", async () => {
        const { page } = createStandIn({
            onInject: async (send) => {
                await send({ cmp: 5, type: "popupFound" });
                await send({ type: "popupFound" });
                await send("popupFound");
                await send(undefined);
                await send({ code: "1", type: "eval" });
            },
        });

        await expect(driver.detect(page)).resolves.toStrictEqual({ recognised: false, visible: false });
    });

    it("reports a recognised banner by the rule's own name", async () => {
        const { page } = createStandIn({ onInject: reportsBanner() });

        await expect(driver.detect(page)).resolves.toStrictEqual({ recognised: true, tool: "stand-in-rule", visible: true });
    });

    it("reports the click count of the first order", async () => {
        const { page } = createStandIn({
            onInject: reportsBanner(),
            onOrder: async (_order, send) => {
                await send({ result: true, type: "optOutResult" });
                await send({ totalClicks: 2, type: "autoconsentDone" });
            },
        });

        await expect(driver.reject(page)).resolves.toStrictEqual({ clicks: 2, done: true });
    });

    it("does not take the result of the other order for its own answer", async () => {
        const { page } = createStandIn({
            onInject: reportsBanner(),
            onOrder: async (_order, send) => {
                // A late result of an earlier opt-in arrives first; the opt-out itself then fails.
                await send({ result: true, type: "optInResult" });
                await send({ result: false, type: "optOutResult" });
            },
        });

        await expect(driver.reject(page)).resolves.toStrictEqual({ done: false, reason: "rule-failed" });
    });

    it("gives no click count for an order after an earlier one on the same page", async () => {
        const { page, send } = createStandIn({
            onInject: reportsBanner(),
            onOrder: async (order, hookSend) => {
                if (order === "optOut") {
                    await hookSend({ result: false, type: "optOutResult" });
                } else {
                    await hookSend({ result: true, type: "optInResult" });
                    await hookSend({ totalClicks: 5, type: "autoconsentDone" });
                }
            },
        });

        await expect(driver.reject(page)).resolves.toStrictEqual({ done: false, reason: "rule-failed" });

        // The banner is still there after a failed reject, so the accept goes to the same document.
        await send({ cmp: "stand-in-rule", type: "popupFound" });

        await expect(driver.accept(page)).resolves.toStrictEqual({ done: true });
    });

    it("says a banner is not visible when a rule matched but never found it shown", async () => {
        const { page } = createStandIn({
            onInject: async (send) => {
                await send({ cmp: "stand-in-rule", type: "cmpDetected" });
            },
        });

        await expect(driver.detect(page)).resolves.toStrictEqual({ recognised: true, tool: "stand-in-rule", visible: false });
        await expect(driver.reject(page)).resolves.toStrictEqual({ done: false, reason: "not-visible" });
    });

    it("says script-blocked when the script cannot be put into the main frame", async () => {
        const { page } = createStandIn({});
        const refused: BannerFrame = {
            evaluate: async () => {
                throw new Error("refused");
            },
        };
        const refusing: BannerPage = { ...page, frames: () => [refused], mainFrame: () => refused };

        await expect(driver.detect(refusing)).resolves.toStrictEqual({ reason: "script-blocked", recognised: false, visible: false });
        await expect(driver.accept(refusing)).resolves.toStrictEqual({ done: false, reason: "script-blocked" });
    });
});
