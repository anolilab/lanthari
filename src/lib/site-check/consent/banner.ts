import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import * as z from "zod";

import type { BannerAction, BannerDetection, BannerDriver, BannerFrame, BannerPage } from "@/lib/site-check/consent/driver";

/**
 * Runs the maintained consent-tool rules inside a loaded page and reports what they did.
 *
 * The rule library ships a content script for exactly this (its `autoconsent.playwright.js`, used by its own Playwright
 * tests): it runs in the page, asks its host for rules and settings, and reports what it finds and does as messages. This
 * module is that host. It runs the script in the page's main world, in every frame, the way the library's own runner does
 * for browsers other than Chromium. The library's runner for Chromium uses an isolated world through a protocol session,
 * which a structural page type cannot offer, so it is not used.
 *
 * The script is told to never act by itself. It reports a banner, and only when the caller asks for a reject or an accept
 * does the driver send it the order to run that rule. Detection and the answer therefore share one run of the script, and
 * `detect`, `reject` and `accept` can follow each other on one page.
 *
 * Messages come from the checked page's own world, which a hostile page can also write to, so they are read as claims
 * about that page and nothing else: they are parsed against a schema, they never carry code that is run, and the script
 * is configured to evaluate its own snippets inline.
 */

const BINDING = "autoconsentSendMessage";
const PRESENT = "typeof window.autoconsentReceiveMessage === 'function'";

const POLL_MS = 50;
/** How often the driver looks for frames the script is not in yet: a frame that loaded late, or a page that reloaded. */
const INJECT_EVERY_MS = 300;
/** The result of a rule and the report of its click count arrive one after the other; this bounds the wait for the second. */
const DONE_GRACE_MS = 1000;
const MAX_EVENTS = 200;
/** The most documents of one page that get the rules: the rules are about a megabyte each, and a page can make as many frames as it likes. */
const MAX_INIT_ANSWERS = 32;
/** The script waits at least this long between two detection attempts. */
const ATTEMPT_MS = 500;

const DEFAULT_DETECT_TIMEOUT_MS = 6000;
// Longer than the ten seconds a rule waits for a button that never shows up, so that case ends as `rule-failed`.
const DEFAULT_ACTION_TIMEOUT_MS = 12_000;

const messageSchema = z.discriminatedUnion("type", [
    z.object({ type: z.literal("init") }),
    z.object({ cmp: z.string().trim(), type: z.literal("cmpDetected") }),
    z.object({ cmp: z.string().trim(), type: z.literal("popupFound") }),
    z.object({ result: z.boolean(), type: z.literal("optOutResult") }),
    z.object({ result: z.boolean(), type: z.literal("optInResult") }),
    z.object({ totalClicks: z.number(), type: z.literal("autoconsentDone") }),
]);

interface Assets {
    rules: string;
    script: string;
}

/** What the script has told the driver about one frame's current document. */
interface FrameState {
    cmp?: string | undefined;
    /** True once the script's request for settings was answered, so a page that repeats it costs nothing more. */
    initAnswered: boolean;
    /** True once an order was sent to this document. The script's click counter is cumulative, so it then says too little. */
    ordered: boolean;
    popup: boolean;
}

type Order = "optIn" | "optOut";

type EventBody = ({ clicks: number; kind: "done" } | { kind: "result"; ok: boolean; order: Order }) & { frame: BannerFrame };

type BannerEvent = EventBody & { seq: number };

const newFrameState = (): FrameState => {
    return { initAnswered: false, ordered: false, popup: false };
};

interface Located {
    popup?: { frame: BannerFrame; tool: string } | undefined;
    /** False when the script could not run in the main frame at all. */
    scriptRan: boolean;
    /** The name of a rule that matched, if one did. */
    tool?: string | undefined;
}

interface Controller {
    answer: (order: Order, timeoutMs: number) => Promise<BannerAction>;
    detect: (timeoutMs: number) => Promise<BannerDetection>;
    /** Takes one message the script sent from a frame. */
    receive: (frame: BannerFrame, message: unknown) => Promise<void>;
}

interface BannerDriverOptions {
    /** Time limit of `reject` and `accept`, which includes finding the banner. */
    actionTimeoutMs?: number;
    /** Time limit of `detect`. */
    detectTimeoutMs?: number;
}

const sleep = (ms: number): Promise<void> =>
    new Promise((resolve) => {
        setTimeout(resolve, Math.max(0, ms));
    });

/** Waits for a promise and drops its outcome, so a chain of calls goes on after one of them failed. */
const settled = async (promise: Promise<unknown>): Promise<void> => {
    try {
        await promise;
    } catch {
        // The caller of that promise sees the failure.
    }
};

const waitFor = async <T>(check: () => T | undefined, deadline: number): Promise<T | undefined> => {
    for (;;) {
        const found = check();

        if (found !== undefined || Date.now() >= deadline) {
            return found;
        }

        // eslint-disable-next-line no-await-in-loop -- a poll
        await sleep(POLL_MS);
    }
};

const assetCache: { pending: Promise<Assets> | undefined } = { pending: undefined };

/** Where the two files the banner driver reads at run time are, in the installed package. Throws when the package is not installed. */
const autoconsentAssetPaths = (): { rules: string; script: string } => {
    const require = createRequire(import.meta.url);

    return {
        rules: require.resolve("@duckduckgo/autoconsent/rules/rules.json"),
        // The package's exports do not list its content script, so it is found next to the entry point, as its own guide does.
        script: join(dirname(require.resolve("@duckduckgo/autoconsent")), "autoconsent.playwright.js"),
    };
};

const readAssets = async (): Promise<Assets> => {
    const paths = autoconsentAssetPaths();
    const [script, rules] = await Promise.all([readFile(paths.script, "utf8"), readFile(paths.rules, "utf8")]);

    return { rules, script };
};

/** Reads the content script and the rules from the installed package. Read once, since the rules are about a megabyte. */
const loadAssets = async (): Promise<Assets> => {
    assetCache.pending ??= readAssets();

    try {
        return await assetCache.pending;
    } catch (error) {
        assetCache.pending = undefined;

        throw error;
    }
};

const settings = (detectRetries: number) => {
    return {
        // The library reads `null` as "do not act by yourself"; leaving it out would make it reject on its own.
        // eslint-disable-next-line unicorn/no-null
        autoAction: null,
        detectRetries,
        disabledCmps: [],
        // Cosmetic rules only hide a banner and store no choice: they would report a banner as handled that is still there.
        enableCosmeticRules: false,
        enabled: true,
        enableGeneratedRules: true,
        enableHeuristicDetection: false,
        enablePopupMutationObserver: false,
        enablePrehide: false,
        heuristicMode: "off",
        // The script runs in the page world, so its snippets run inline and no code goes through the driver.
        isMainWorld: true,
        logs: { detectionsteps: false, errors: false, evals: false, lifecycle: false, messages: false, rulesteps: false, waits: false },
        prehideTimeout: 0,
        visualTest: false,
    };
};

const createController = (page: BannerPage, assets: Assets, detectRetries: number): Controller => {
    const states = new WeakMap<BannerFrame, FrameState>();
    const events: BannerEvent[] = [];
    let seq = 0;
    let initAnswers = 0;
    let queue: Promise<void> = Promise.resolve();

    const stateOf = (frame: BannerFrame): FrameState => {
        let state = states.get(frame);

        if (!state) {
            state = newFrameState();
            states.set(frame, state);
        }

        return state;
    };

    const record = (event: EventBody): void => {
        events.push({ ...event, seq });
        seq += 1;

        if (events.length > MAX_EVENTS) {
            events.shift();
        }
    };

    /** Sends an order to the script. The call returns when the order is done, which a page reload may never let it. */
    const sendOrder = async (frame: BannerFrame, order: Order): Promise<void> => {
        try {
            await frame.evaluate(`autoconsentReceiveMessage({"type":"${order}"})`);
        } catch {
            // The page reloaded or closed before the script answered; what happened is read from its messages.
        }
    };

    const receive = async (frame: BannerFrame, raw: unknown): Promise<void> => {
        const parsed = messageSchema.safeParse(raw);

        if (!parsed.success) {
            return;
        }

        const message = parsed.data;
        const state = stateOf(frame);

        switch (message.type) {
            case "autoconsentDone": {
                record({ clicks: message.totalClicks, frame, kind: "done" });

                break;
            }
            case "cmpDetected": {
                state.cmp = message.cmp;

                break;
            }
            case "init": {
                // The binding is open to the page, which could ask again and again, or open frames that ask. One answer per
                // document is enough, and a page gets a fixed number of them.
                if (state.initAnswered || initAnswers >= MAX_INIT_ANSWERS) {
                    break;
                }

                state.initAnswered = true;
                initAnswers += 1;

                // The rules are spliced in as the file's own text: parsing and writing back a megabyte per frame is waste.
                await frame.evaluate(
                    `autoconsentReceiveMessage({"type":"initResp","config":${JSON.stringify(settings(detectRetries))},"rules":${assets.rules}})`,
                );

                break;
            }
            case "optInResult": {
                record({ frame, kind: "result", ok: message.result, order: "optIn" });

                break;
            }
            case "optOutResult": {
                record({ frame, kind: "result", ok: message.result, order: "optOut" });

                break;
            }
            case "popupFound": {
                state.cmp = message.cmp;
                state.popup = true;

                break;
            }
            default: {
                break;
            }
        }
    };

    /** Puts the script into the frame's current document unless it is there already. False when it could not run there. */
    const ensure = async (frame: BannerFrame): Promise<boolean> => {
        try {
            if ((await frame.evaluate(PRESENT)) === true) {
                return true;
            }

            // A new document: what was reported about the old one no longer holds.
            states.set(frame, newFrameState());
            await frame.evaluate(assets.script);

            return true;
        } catch {
            return false;
        }
    };

    const popupFrame = (): { frame: BannerFrame; tool: string } | undefined => {
        for (const frame of page.frames()) {
            const state = states.get(frame);

            if (state?.popup) {
                return { frame, tool: state.cmp ?? "" };
            }
        }

        return undefined;
    };

    const detectedTool = (): string | undefined => {
        for (const frame of page.frames()) {
            const tool = states.get(frame)?.cmp;

            if (tool) {
                return tool;
            }
        }

        return undefined;
    };

    const probe = async (frame: BannerFrame): Promise<{ frame: BannerFrame; ok: boolean }> => {
        return { frame, ok: await ensure(frame) };
    };

    /** Stands in for a pass over the frames that outlasts the time limit. */
    const nothingAfter = async (ms: number): Promise<{ frame: BannerFrame; ok: boolean }[]> => {
        await sleep(ms);

        return [];
    };

    const locate = async (deadline: number): Promise<Located> => {
        let isScriptRan = false;
        let nextInjection = 0;

        for (;;) {
            const popup = popupFrame();

            if (popup) {
                return { popup, scriptRan: true, tool: popup.tool };
            }

            if (Date.now() >= nextInjection) {
                nextInjection = Date.now() + INJECT_EVERY_MS;

                // eslint-disable-next-line no-await-in-loop -- one pass per interval, bounded by the time limit
                const results = await Promise.race([Promise.all(page.frames().map((frame) => probe(frame))), nothingAfter(deadline - Date.now())]);

                isScriptRan ||= results.some((result) => result.ok && result.frame === page.mainFrame());
            }

            // A page with no banner cannot be told from one whose banner is late, so the wait lasts to the limit.
            if (Date.now() >= deadline) {
                return { popup: popupFrame(), scriptRan: isScriptRan, tool: detectedTool() };
            }

            // eslint-disable-next-line no-await-in-loop -- a poll
            await sleep(POLL_MS);
        }
    };

    /** Runs one call at a time on this page, so two calls do not read each other's messages. */
    const exclusive = <T>(task: () => Promise<T>): Promise<T> => {
        const turn = (async (): Promise<T> => {
            await queue;

            return task();
        })();

        queue = settled(turn);

        return turn;
    };

    const run = async (order: Order, frame: BannerFrame, deadline: number): Promise<BannerAction> => {
        const from = seq;
        const state = stateOf(frame);
        const isFirstOrder = !state.ordered;

        state.ordered = true;
        void sendOrder(frame, order);

        // Only this order's own result counts: after a timeout the rule may still be running and report later.
        const result = await waitFor(
            () => events.find((event) => event.seq >= from && event.frame === frame && event.kind === "result" && event.order === order),
            deadline,
        );

        if (result?.kind !== "result") {
            return { done: false, reason: "timeout" };
        }

        if (!result.ok) {
            return { done: false, reason: "rule-failed" };
        }

        state.popup = false;

        const done = await waitFor(
            () => events.find((event) => event.seq >= from && event.frame === frame && event.kind === "done"),
            Math.min(deadline, Date.now() + DONE_GRACE_MS),
        );

        // The counter is cumulative in the document, so it is only the count of this order when it was the first one.
        return isFirstOrder && done?.kind === "done" ? { clicks: done.clicks, done: true } : { done: true };
    };

    return {
        answer: (order, timeoutMs) =>
            exclusive(async () => {
                const deadline = Date.now() + timeoutMs;
                const located = await locate(deadline);

                if (located.popup) {
                    return run(order, located.popup.frame, deadline);
                }

                if (!located.scriptRan) {
                    return { done: false, reason: "script-blocked" };
                }

                return { done: false, reason: located.tool ? "not-visible" : "not-recognised" };
            }),
        detect: (timeoutMs) =>
            exclusive(async () => {
                const located = await locate(Date.now() + timeoutMs);

                if (!located.scriptRan) {
                    return { reason: "script-blocked", recognised: false, visible: false };
                }

                if (located.popup) {
                    return { recognised: true, tool: located.popup.tool, visible: true };
                }

                return located.tool ? { recognised: true, tool: located.tool, visible: false } : { recognised: false, visible: false };
            }),
        receive,
    };
};

const createBannerDriver = (options: BannerDriverOptions = {}): BannerDriver => {
    const detectTimeoutMs = options.detectTimeoutMs ?? DEFAULT_DETECT_TIMEOUT_MS;
    const actionTimeoutMs = options.actionTimeoutMs ?? DEFAULT_ACTION_TIMEOUT_MS;
    // After its first attempt the script retries when the page's DOM changes, at most every half second, and gives up after
    // this many tries. Enough for the longest limit, so a banner that appears late on a busy page is still found.
    const detectRetries = Math.ceil(Math.max(detectTimeoutMs, actionTimeoutMs) / ATTEMPT_MS) + 1;
    const controllers = new WeakMap<BannerPage, Promise<Controller | "unavailable">>();

    const setUp = async (page: BannerPage): Promise<Controller | "unavailable"> => {
        try {
            const assets = await loadAssets();
            const controller = createController(page, assets, detectRetries);

            await page.exposeBinding(BINDING, (source, message) => controller.receive(source.frame, message));

            return controller;
        } catch {
            return "unavailable";
        }
    };

    const controllerFor = (page: BannerPage): Promise<Controller | "unavailable"> => {
        let controller = controllers.get(page);

        if (!controller) {
            controller = setUp(page);
            controllers.set(page, controller);
        }

        return controller;
    };

    const answer = async (page: BannerPage, order: Order): Promise<BannerAction> => {
        const controller = await controllerFor(page);

        return controller === "unavailable" ? { done: false, reason: "unavailable" } : controller.answer(order, actionTimeoutMs);
    };

    return {
        accept: (page) => answer(page, "optIn"),
        detect: async (page) => {
            const controller = await controllerFor(page);

            return controller === "unavailable" ? { reason: "unavailable", recognised: false, visible: false } : controller.detect(detectTimeoutMs);
        },
        reject: (page) => answer(page, "optOut"),
    };
};

export type { BannerDriverOptions };
export { autoconsentAssetPaths, createBannerDriver, MAX_INIT_ANSWERS };
