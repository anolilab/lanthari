import type { Browser } from "playwright-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as BrowserSession from "@/lib/site-check/capture/browser-session";
import { collectPage, collectSignals } from "@/lib/site-check/capture/collect";
import { captureState } from "@/lib/site-check/capture/capture-state";
import { consentCaptureOf } from "@/lib/site-check/capture/state-result";
import type { BannerDriver } from "@/lib/site-check/consent/driver";
import askedAgainAfterReject from "@/lib/site-check/rules/consent/asked-again-after-reject";
import { createTimeline, withTimeline } from "@/lib/site-check/timeline";

const world = vi.hoisted(() => ({
    guards: [] as unknown[][],
    headerReads: 0,
    page: undefined as unknown,
    peer: { isRefused: false, reason: "address-not-public" },
}));

// eslint-disable-next-line no-restricted-syntax -- the browser guard needs protocol controls a fake page does not have; the module is replaced by a stand-in that hands out the fake page.
vi.mock(import("@/lib/site-check/capture/browser-session"), async (importOriginal) => {
    const fakeGuardedPage = async (...guard: unknown[]) => {
        world.guards.push(guard);

        return {
            cdp: { on: vi.fn(), send: vi.fn(async () => ({})) },
            mainDocument: () => ({
                headers: () => ({}),
                // Read when a snapshot is built, after its last check: a snapshot that was dropped before that never reads it.
                headersArray: async () => {
                    world.headerReads += 1;

                    return [];
                },
                status: () => 200,
            }),
            page: world.page,
            peerRefusal: async () => (world.peer.isRefused ? world.peer.reason : undefined),
            resetMainDocument: vi.fn(),
        } as unknown as Awaited<ReturnType<typeof BrowserSession.openGuardedPage>>;
    };

    return { ...(await importOriginal<typeof BrowserSession>()), openGuardedPage: fakeGuardedPage };
});

const ORIGIN = "https://example.test/";
const LOAD_SETTLE_MS = 4000;

/** A page on a clock of its own: loads, waits and the banner's click take the time they are given, and nothing else does. */
const fakeBrowser = (
    times: { goto: number; reload: number },
    options: { detects?: ReadonlyArray<boolean>; isBackAfterReload?: boolean; isUpAtFirst?: boolean } = {},
) => {
    let clock = 1_000_000;
    let isBannerUp = options.isUpAtFirst ?? true;
    const waits: number[] = [];
    const counts = { detects: 0, reads: 0 };
    const advance = (ms: number): void => {
        clock += ms;
    };
    // Playwright gives up on the load event at the timeout and the page keeps what it has shown so far.
    const load = (ms: number, options: { timeout: number }): void => {
        advance(Math.min(ms, options.timeout));
    };
    const facts = () => {
        return {
            bannerCoversViewport: isBannerUp,
            buttons: [],
            forms: [],
            hasChallengeMarker: false,
            headings: [],
            links: [],
            meta: [],
            textLength: 5000,
            title: "Start",
            toggles: [],
            viewport: { height: 800, width: 1280 },
        };
    };
    const page = {
        content: async () => "<html></html>",
        evaluate: async (read: unknown) => {
            if (read === collectPage) {
                counts.reads += 1;

                return facts();
            }

            if (read === collectSignals) {
                return { cmpGlobals: [], fingerprint: { audioContext: 0, canvasToDataURL: 0 }, iframes: 0, shadowRoots: 0, tcStrings: [] };
            }

            return [];
        },
        goto: async (_address: string, options: { timeout: number }) => {
            load(times.goto, options);
        },
        on: vi.fn(),
        reload: async (reloadOptions: { timeout: number }) => {
            isBannerUp = options.isBackAfterReload === true ? true : isBannerUp;
            load(times.reload, reloadOptions);
        },
        url: () => ORIGIN,
        waitForLoadState: async () => {},
        waitForTimeout: async (ms: number) => {
            waits.push(ms);
            advance(ms);
        },
    };
    const context = { addInitScript: vi.fn(), close: async () => {}, cookies: async () => [], on: vi.fn() };
    const browser = { close: async () => {}, newContext: async () => context } as unknown as Browser;
    const driver: BannerDriver = {
        accept: async () => ({ done: true }),
        detect: async () => {
            const answer = options.detects?.[counts.detects];

            counts.detects += 1;

            if (answer !== undefined) {
                isBannerUp = answer;
            }

            return { recognised: true, tool: "fake-banner", visible: isBannerUp };
        },
        reject: async () => {
            isBannerUp = false;
            advance(1000);

            return { clicks: 1, done: true };
        },
    };

    world.page = page;
    vi.spyOn(Date, "now").mockImplementation(() => clock);

    return { counts, driver, source: { open: async () => browser }, waits };
};

const askedAgain = async (times: { goto: number; reload: number }, options: Parameters<typeof fakeBrowser>[1] = {}) => {
    const { driver, source, waits } = fakeBrowser(times, options);
    const result = await captureState(ORIGIN, "reject", { createDriver: () => driver, source });

    expect(result.capture.status).toBe("captured");

    return { results: askedAgainAfterReject.evaluate(consentCaptureOf(ORIGIN, { reject: result })), waits };
};

describe("the wait after the reload of a reject state", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("reads a clean result after the full wait as clean", async () => {
        const { results, waits } = await askedAgain({ goto: 1000, reload: 1000 });

        expect(waits.at(-1)).toBe(LOAD_SETTLE_MS);
        expect(results).toStrictEqual([]);
    });

    it("does not read a clean result as clean when a slow reload cut the wait short", async () => {
        const { results, waits } = await askedAgain({ goto: 7500, reload: 9000 });

        expect(waits.at(-1)).toBeLessThan(LOAD_SETTLE_MS);
        expect(results.map((entry) => [entry.state, entry.values.reason])).toStrictEqual([["not-tested", "banner-wait-skipped"]]);
    });

    it("finds the banner that is back after the reload when the wait ran in full", async () => {
        const { results, waits } = await askedAgain({ goto: 1000, reload: 1000 }, { isBackAfterReload: true });

        expect(waits.at(-1)).toBe(LOAD_SETTLE_MS);
        expect(results.map((entry) => entry.state)).toStrictEqual(["found"]);
    });

    it("does not call a banner asked again when a slow reload cut the wait short, though the banner is on the page", async () => {
        const { results, waits } = await askedAgain({ goto: 7500, reload: 9000 }, { isBackAfterReload: true });

        expect(waits.at(-1)).toBeLessThan(LOAD_SETTLE_MS);
        expect(results.map((entry) => [entry.state, entry.values.reason])).toStrictEqual([["not-tested", "banner-wait-skipped"]]);
    });
});

describe("the waits of a state that the time cut short", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    const counted = async (times: { goto: number; reload: number }) => {
        const { driver, source } = fakeBrowser(times);
        const timeline = createTimeline({ rss: () => 0 });

        await withTimeline(timeline, async () => captureState(ORIGIN, "reject", { createDriver: () => driver, source }));

        return timeline.read().counts["wait-cut:reject"] ?? 0;
    };

    it("counts none for a state whose waits all ran in full", async () => {
        await expect(counted({ goto: 1000, reload: 1000 })).resolves.toBe(0);
    });

    it("counts the wait that a slow reload left too little time for", async () => {
        await expect(counted({ goto: 7500, reload: 9000 })).resolves.toBeGreaterThanOrEqual(1);
    });
});

/** The banner that was late on the first load, and what the capture does about it (`lateBanner*` in `capture-state.ts`). */
describe("a banner that is late", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    const capture = async (
        state: "none" | "reject",
        times: { goto: number; reload: number },
        options: Parameters<typeof fakeBrowser>[1],
        budgetMs?: number,
    ) => {
        const { counts, driver, source } = fakeBrowser(times, options);
        const result = await captureState(ORIGIN, state, { createDriver: () => driver, source, ...(budgetMs !== undefined && { budgetMs }) });

        if (result.capture.status !== "captured") {
            throw new Error(`not captured: ${result.capture.reason}`);
        }

        return { counts, snapshots: result.capture.snapshots };
    };

    it("is read again in place of the first read of `none`, when the driver found it only after the wait", async () => {
        const { counts, snapshots } = await capture("none", { goto: 1000, reload: 1000 }, { detects: [true], isUpAtFirst: false });

        expect(snapshots.map((snapshot) => [snapshot.phase, snapshot.bannerCoversViewport])).toStrictEqual([
            ["first-load", true],
            ["after-reload", true],
        ]);
        expect(counts.reads).toBe(3);
        expect(snapshots[0]?.isBannerLate).toBe(true);
        expect(snapshots[1]?.isBannerLate).toBeUndefined();
    });

    it("is not read again in `none` when the banner was there on the first read", async () => {
        const { counts, snapshots } = await capture("none", { goto: 1000, reload: 1000 }, { isUpAtFirst: true });

        expect(snapshots.map((snapshot) => snapshot.phase)).toStrictEqual(["first-load", "after-reload"]);
        expect(counts.reads).toBe(2);
        expect(snapshots[0]?.isBannerLate).toBeUndefined();
    });

    it("is not read again in `none` when too little time is left for the reload", async () => {
        const { counts, snapshots } = await capture("none", { goto: 1000, reload: 1000 }, { detects: [true], isUpAtFirst: false }, 13_500);

        expect(counts.reads).toBe(2);
        expect(snapshots[0]?.isBannerLate).toBeUndefined();
    });

    it("is looked for again after the reload of a reject state, and read again when the driver finds it", async () => {
        const { counts, snapshots } = await capture("reject", { goto: 1000, reload: 1000 }, { detects: [true, true], isUpAtFirst: false });
        const last = snapshots.at(-1);

        expect(counts.detects).toBe(2);
        expect(last?.phase).toBe("after-reload");
        expect(last?.bannerCoversViewport).toBe(true);
        expect(last?.isBannerSearchSkipped).toBeUndefined();
    });

    it("is looked for again after the reload of a reject state, and the read stands when the driver finds nothing", async () => {
        const { counts, snapshots } = await capture("reject", { goto: 1000, reload: 1000 }, { detects: [true, false], isUpAtFirst: false });
        const last = snapshots.at(-1);

        expect(counts.detects).toBe(2);
        expect(last?.bannerCoversViewport).toBe(false);
        expect(last?.isBannerSearchSkipped).toBeUndefined();
    });

    it("is marked as not searched for when too little time is left after the reload of a reject state", async () => {
        const { counts, snapshots } = await capture("reject", { goto: 1000, reload: 8000 }, { detects: [true], isUpAtFirst: false }, 24_000);
        const last = snapshots.at(-1);

        expect(counts.detects).toBe(1);
        expect(last?.isBannerSearchSkipped).toBe(true);
    });

    it("is not looked for after the reload of a reject state when the banner was there on the first read", async () => {
        const { counts, snapshots } = await capture("reject", { goto: 1000, reload: 1000 }, { isUpAtFirst: true });

        expect(counts.detects).toBe(1);
        expect(snapshots.at(-1)?.isBannerSearchSkipped).toBeUndefined();
    });
});

describe("the documents a consent state loads, for a check that follows robots.txt", () => {
    beforeEach(() => {
        world.guards.length = 0;
    });

    afterEach(() => {
        vi.restoreAllMocks();
        world.guards.length = 0;
    });

    type Hooks = { onRefused: (refused: Record<string, unknown>, request?: unknown) => void };
    const guardOptionsOf = (): { isDocumentAllowed?: unknown } => (world.guards[0]?.[3] ?? {}) as { isDocumentAllowed?: unknown };

    it("hands the guard the test of the file when it is given one, and leaves the guard as it was when it is not", async () => {
        const isDocumentAllowed = async (): Promise<boolean> => true;
        const { driver, source } = fakeBrowser({ goto: 1000, reload: 1000 });

        await captureState(ORIGIN, "none", { createDriver: () => driver, isDocumentAllowed, source });
        expect(guardOptionsOf().isDocumentAllowed).toBe(isDocumentAllowed);

        world.guards.length = 0;
        await captureState(ORIGIN, "none", { createDriver: () => driver, source });
        expect(guardOptionsOf().isDocumentAllowed).toBeUndefined();
    });

    it("ends a state whose page the file closes as not tested for a page that was not read, and one the guard refused as blocked", async () => {
        for (const [isClosedBySite, reason] of [
            [true, "page-not-read"],
            [undefined, "blocked"],
        ] as const) {
            const { driver, source } = fakeBrowser({ goto: 1000, reload: 1000 });
            const page = world.page as { goto: (address: string, options: { timeout: number }) => Promise<void> };

            page.goto = async () => {
                const hooks = world.guards.at(-1)?.[2] as Hooks;

                hooks.onRefused({ ...(isClosedBySite !== undefined && { isClosedBySite }), resourceType: "document", url: `${ORIGIN}de/` });
                throw new Error("net::ERR_BLOCKED_BY_CLIENT");
            };

            // eslint-disable-next-line no-await-in-loop -- two states, one after the other
            const result = await captureState(ORIGIN, "none", { createDriver: () => driver, isDocumentAllowed: async () => false, source });

            expect(result.capture).toMatchObject({ reason, status: "not-tested" });
        }
    });

    it.each(["reject", "accept"] as const)(
        "ends %s as a page that was not read when the click led to an address the file closes, though the reload then comes back as an ordinary page",
        async (state) => {
            const { driver, source } = fakeBrowser({ goto: 1000, reload: 1000 });
            const click = async () => {
                // The browser refused the document the click asked for and the page stayed as it was: nothing fails, and the reload that follows loads the page again.
                (world.guards.at(-1)?.[2] as Hooks).onRefused({ isClosedBySite: true, isSubframe: false, resourceType: "document", url: `${ORIGIN}privat/` });

                return { clicks: 1, done: true };
            };
            const closing: BannerDriver = { ...driver, accept: click, reject: click };
            const result = await captureState(ORIGIN, state, { createDriver: () => closing, isDocumentAllowed: async () => false, source });

            expect(result.capture).toMatchObject({ reason: "page-not-read", state, status: "not-tested" });
        },
    );

    it("ends a click state as not tested for a page that was not read when the click's own checks fail because the page left", async () => {
        const { driver, source } = fakeBrowser({ goto: 1000, reload: 1000 });
        const closing: BannerDriver = {
            ...driver,
            reject: async () => {
                (world.guards.at(-1)?.[2] as Hooks).onRefused({ isClosedBySite: true, isSubframe: false, resourceType: "document", url: `${ORIGIN}privat/` });

                return { clicks: 1, done: false, reason: "rule-failed" };
            },
        };
        const result = await captureState(ORIGIN, "reject", { createDriver: () => closing, isDocumentAllowed: async () => false, source });

        expect(result.capture).toMatchObject({ reason: "page-not-read", status: "not-tested" });
    });

    it("keeps a document the guard refused for another reason out of this: the click state is captured as before", async () => {
        const { driver, source } = fakeBrowser({ goto: 1000, reload: 1000 });
        const closing: BannerDriver = {
            ...driver,
            reject: async () => {
                (world.guards.at(-1)?.[2] as Hooks).onRefused({ isSubframe: false, resourceType: "document", url: "http://10.0.0.1/" });

                return { clicks: 1, done: true };
            },
        };
        const result = await captureState(ORIGIN, "reject", { createDriver: () => closing, isDocumentAllowed: async () => true, source });

        expect(result.capture.status).toBe("captured");
    });
});

/** The address a page came from, when the browser says it is not public or says nothing (`openGuardedPage` decides; here the verdict is given). Every step of the state ends on it. */
describe("a state whose page was reached through an address that is not public", () => {
    beforeEach(() => {
        world.headerReads = 0;
    });

    afterEach(() => {
        vi.restoreAllMocks();
        world.peer.isRefused = false;
        world.peer.reason = "address-not-public";
    });

    it("is not tested with the reason, and nothing the page showed is kept, when the verdict is there from the load", async () => {
        world.peer.isRefused = true;

        const { driver, source } = fakeBrowser({ goto: 1000, reload: 1000 });
        const result = await captureState(ORIGIN, "reject", { createDriver: () => driver, source });

        expect(result.capture).toStrictEqual({ reason: "address-not-public", state: "reject", status: "not-tested" });
    });

    it("says the address could not be verified when that is the verdict", async () => {
        world.peer.isRefused = true;
        world.peer.reason = "address-unverified";

        const { driver, source } = fakeBrowser({ goto: 1000, reload: 1000 });
        const result = await captureState(ORIGIN, "none", { createDriver: () => driver, source });

        expect(result.capture).toStrictEqual({ reason: "address-unverified", state: "none", status: "not-tested" });
    });

    it("is not tested when the verdict comes only after the banner was answered: the state ends at once, without the wait and the read that follow the answer", async () => {
        const { counts, driver, source, waits } = fakeBrowser({ goto: 1000, reload: 1000 });
        const answering: BannerDriver = {
            ...driver,
            reject: async () => {
                world.peer.isRefused = true;

                return driver.reject({} as never);
            },
        };
        const result = await captureState(ORIGIN, "reject", { createDriver: () => answering, source });

        expect(result.capture).toStrictEqual({ reason: "address-not-public", state: "reject", status: "not-tested" });
        // Only the checkpoint after the answer can end it here: without it the wait after the click (1.5 s) and the read of that phase would come first.
        expect(waits).toStrictEqual([LOAD_SETTLE_MS]);
        expect(counts.reads).toBe(1);
    });

    it("is not tested when the verdict comes while a page is being read: that snapshot is not built, and the document's headers are not read for it", async () => {
        const { driver, source } = fakeBrowser({ goto: 1000, reload: 1000 });
        const page = world.page as { content: () => Promise<string> };
        const content = page.content;
        let reads = 0;

        // A late response arrives while the second snapshot (after the reload) is read.
        page.content = async () => {
            reads += 1;

            if (reads === 2) {
                world.peer.isRefused = true;
            }

            return content();
        };

        const result = await captureState(ORIGIN, "none", { createDriver: () => driver, source });

        expect(result.capture).toStrictEqual({ reason: "address-not-public", state: "none", status: "not-tested" });
        // Only the first snapshot was built: the check at the end of the second one stops it before the headers are read, which the check at the end of the state would not.
        expect(world.headerReads).toBe(1);
    });
});

describe("a state whose page asked for more hosts than the guard looks up", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        world.guards.length = 0;
    });

    const askForHosts = (hosts: ReadonlyArray<string>) => {
        const { driver, source } = fakeBrowser({ goto: 1000, reload: 1000 });
        const page = world.page as { goto: (address: string, options: { timeout: number }) => Promise<void> };
        const goto = page.goto;

        page.goto = async (address, options) => {
            // The page's script requests the hosts after the document; the guard of the state decides each one.
            const check = world.guards.at(-1)?.[1] as (url: string) => Promise<boolean>;

            for (const host of hosts) {
                // eslint-disable-next-line no-await-in-loop -- one request after the other
                await check(`https://${host}/x.js`);
            }

            await goto(address, options);
        };

        return { driver, source };
    };

    const resolve = async (): Promise<{ address: string }[]> => [{ address: "93.184.216.34" }];

    it.each(["none", "reject"] as const)(
        "is not tested as truncated for %s, never captured as a state that loaded nothing from the hosts past the limit",
        async (state) => {
            const { driver, source } = askForHosts(["a.test", "b.test", "c.test"]);
            const result = await captureState(ORIGIN, state, { createDriver: () => driver, maxHosts: 2, resolve, source });

            expect(result.capture).toStrictEqual({ reason: "truncated", state, status: "not-tested" });
        },
    );

    it("is captured when the page stays within the limit", async () => {
        const { driver, source } = askForHosts(["a.test", "b.test", "a.test"]);
        const result = await captureState(ORIGIN, "none", { createDriver: () => driver, maxHosts: 2, resolve, source });

        expect(result.capture.status).toBe("captured");
    });
});
