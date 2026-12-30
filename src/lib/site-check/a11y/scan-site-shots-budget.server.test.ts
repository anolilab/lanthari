/* eslint-disable @typescript-eslint/no-unsafe-type-assertion -- fakes of the browser's objects, which are far larger than what the scan uses */
import type { Browser, BrowserContext, Page, Response } from "playwright-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { notScannedPage } from "@/lib/site-check/a11y/page";
import { scanBatch, TOTAL_BUDGET_MS } from "@/lib/site-check/a11y/scan-site.server";
import type { A11yPage } from "@/lib/site-check/a11y/types";

/**
 * How the pictures of violations share the scan's time with the pages still to come, at the real defaults: a 45 second budget, 10 pages one after the
 * other with the probes (a check's sample) and 60 pages with 3 tabs and no probes (a batch). The browser, the page guard, the load, the axe pass, the
 * probes and the pictures are fakes with the durations of a real page; the clock is a fake one, so the numbers do not depend on the machine.
 */

const mocks = vi.hoisted(() => {
    return { addShots: vi.fn(), guardedPage: vi.fn(), loadDocument: vi.fn(), runProbes: vi.fn(), scanPage: vi.fn() };
});

vi.mock(import("@/lib/site-check/capture/browser-session"), async (importOriginal) => {
    return {
        ...(await importOriginal<typeof import("@/lib/site-check/capture/browser-session")>()),
        guardedPage: mocks.guardedPage,
        loadDocument: mocks.loadDocument,
    } as never;
});
vi.mock(import("@/lib/site-check/a11y/run.server"), async (importOriginal) => {
    return { ...(await importOriginal<typeof import("@/lib/site-check/a11y/run.server")>()), scanPage: mocks.scanPage } as never;
});
vi.mock(import("@/lib/site-check/a11y/shots.server"), async (importOriginal) => {
    return { ...(await importOriginal<typeof import("@/lib/site-check/a11y/shots.server")>()), addShots: mocks.addShots } as never;
});
vi.mock(import("@/lib/site-check/a11y/probes.server"), async (importOriginal) => {
    return { ...(await importOriginal<typeof import("@/lib/site-check/a11y/probes.server")>()), runProbes: mocks.runProbes } as never;
});

const ORIGIN = "https://example.test";
/** What a page takes to load and to run axe on it, a probe pass on it, and one picture's worth of the time a picture budget allows. */
const PAGE_MS = 2500;
const PROBES_MS = 4000;
const SHOTS_MS = 2000;

const wait = async (ms: number): Promise<void> => {
    await new Promise<void>((resolve) => {
        setTimeout(resolve, ms);
    });
};

const fakeBrowser = (): Browser =>
    ({
        close: vi.fn(async () => {}),
        newContext: vi.fn(async () => {
            return { close: vi.fn(async () => {}) } as unknown as BrowserContext;
        }),
    }) as unknown as Browser;

const fakeLoading = (): void => {
    mocks.guardedPage.mockImplementation(async () => {
        const holder: { url: string } = { url: "" };
        const page = {
            evaluate: async () => {
                return { hasMarker: false, textLength: 5000, title: "Seite" };
            },
            url: () => holder.url,
            waitForTimeout: async () => {},
        } as unknown as Page;

        return {
            guarded: { cdp: {}, mainDocument: () => undefined, page, peerRefusal: async () => undefined, resetMainDocument() {}, holder },
            refusal: { isRefused: false },
        };
    });
    mocks.loadDocument.mockImplementation(async ({ holder }: { holder: { url: string } }, _refusal: unknown, url: string): Promise<Response | string> => {
        holder.url = url;

        return { headers: () => ({ "content-type": "text/html" }), status: () => 200 } as unknown as Response;
    });
    mocks.scanPage.mockImplementation(async (page: { url: () => string }, role: A11yPage["role"]): Promise<A11yPage> => {
        await wait(PAGE_MS);

        return { ...notScannedPage(page.url(), role), state: "scanned" };
    });
    mocks.runProbes.mockImplementation(async () => {
        await wait(PROBES_MS);

        return {};
    });
};

/** The least a picture needs (`MIN_SHOT_MS` of `shots.server.ts`): under it `addShots` takes none, so a budget under it is no picture. */
const MIN_SHOT_MS = 1500;

interface Result {
    elapsedMs: number;
    pictured: number;
    scanned: number;
}

const runScan = async (count: number, options: { probes: boolean; tabs: number }): Promise<Result> => {
    const pictured: number[] = [];

    mocks.addShots.mockImplementation(async (_page: unknown, scanned: A11yPage, { budgetMs }: { budgetMs: number }) => {
        if (budgetMs >= MIN_SHOT_MS) {
            pictured.push(budgetMs);
            await wait(Math.min(SHOTS_MS, budgetMs));
        }

        return { clean: true, page: scanned };
    });

    let finishedAt = 0;
    const pending = scanBatch(
        ORIGIN,
        Array.from({ length: count }, (_unused, index) => `${ORIGIN}/page-${String(index)}`),
        { screenshots: true, tabs: options.tabs },
        {
            probes: options.probes,
            robots: async () => () => true,
            resolve: async () => [{ address: "93.184.216.34" }],
            settleMs: 0,
            source: { open: async () => fakeBrowser() },
        },
    ).then((answer) => {
        finishedAt = Date.now();

        return answer;
    });

    await vi.advanceTimersByTimeAsync(TOTAL_BUDGET_MS + 10_000);

    const outcome = await pending;

    if (!outcome.ok) {
        throw new Error(outcome.error);
    }

    return { elapsedMs: finishedAt, pictured: pictured.length, scanned: outcome.scan.pages.filter((page) => page.state === "scanned").length };
};

describe("the pictures of a scan at the real budget", () => {
    beforeEach(() => {
        vi.useFakeTimers({ now: 0 });
        for (const mock of Object.values(mocks)) {
            mock.mockReset();
        }

        fakeLoading();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("takes pictures on a sample of 10 pages read one after the other with the probes, and does not run over the budget", async () => {
        const result = await runScan(10, { probes: true, tabs: 1 });

        // Before the cap on what the pages to come keep back: 1 picture (the last page's) and 8 pages scanned. Now 3 and 6, in the same time.
        expect(result.pictured).toBeGreaterThanOrEqual(3);
        expect(result.elapsedMs).toBeLessThanOrEqual(TOTAL_BUDGET_MS);
    });

    it("takes pictures on a batch of 60 pages read with 3 tabs, and does not run over the budget", async () => {
        const result = await runScan(60, { probes: false, tabs: 3 });

        // Before the cap: no picture at all, 48 pages scanned (page 0 alone had to keep back 60 seconds for the others, a budget of 45). Now 18 and 36.
        expect(result.pictured).toBeGreaterThanOrEqual(10);
        expect(result.elapsedMs).toBeLessThanOrEqual(TOTAL_BUDGET_MS);
    });

    it("keeps the pictures to a share of the time: with a picture on every page the batch still scans at least half the pages it scans without any", async () => {
        const without = await (async () => {
            mocks.addShots.mockImplementation(async (_page: unknown, scanned: A11yPage) => ({ clean: true, page: scanned }));

            const pending = scanBatch(
                ORIGIN,
                Array.from({ length: 60 }, (_unused, index) => `${ORIGIN}/page-${String(index)}`),
                { tabs: 3 },
                {
                    probes: false,
                    robots: async () => () => true,
                    resolve: async () => [{ address: "93.184.216.34" }],
                    settleMs: 0,
                    source: { open: async () => fakeBrowser() },
                },
            );

            await vi.advanceTimersByTimeAsync(TOTAL_BUDGET_MS + 10_000);

            const outcome = await pending;

            return outcome.ok ? outcome.scan.pages.filter((page) => page.state === "scanned").length : 0;
        })();
        const withPictures = await runScan(60, { probes: false, tabs: 3 });

        expect(withPictures.scanned).toBeGreaterThanOrEqual(Math.floor(without * 0.5));
    });
});
