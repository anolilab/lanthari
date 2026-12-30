/* eslint-disable @typescript-eslint/no-unsafe-type-assertion -- fakes of the browser's objects, which are far larger than what the scan uses */
import type { Browser, BrowserContext, Page, Response } from "playwright-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { notScannedPage } from "@/lib/site-check/a11y/page";
import { scanBatch, scanSample } from "@/lib/site-check/a11y/scan-site.server";
import type { A11yPage } from "@/lib/site-check/a11y/types";
import { GuardUnavailableError } from "@/lib/site-check/capture/guard";
import type { HttpScan, NotRunReason } from "@/lib/site-check/http-types";
import { HTML_HEADERS } from "@/lib/site-check/rules/seo/fixtures";

/**
 * The pages of an accessibility run read side by side. The browser, the page guard, the load and the axe pass are fakes, so the test
 * sees what the scan does with its contexts: how many pages are in flight at once, in which order the results stand, and what a page
 * that fails does to the others.
 */

const mocks = vi.hoisted(() => {
    return { guardedPage: vi.fn(), loadDocument: vi.fn(), scanPage: vi.fn() };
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

const ORIGIN = "https://example.test";

const START = `<!doctype html><html lang="de"><head><title>Start</title></head><body><main><h1>Start</h1></main>
<footer><a href="/impressum">Impressum</a> <a href="/datenschutz">Datenschutz</a> <a href="/barrierefreiheit">Barrierefreiheit</a> <a href="/kontakt">Kontakt</a></footer></body></html>`;

const httpScan = (): HttpScan => {
    return { origin: ORIGIN, pages: [{ body: START, finalUrl: `${ORIGIN}/`, headers: { ...HTML_HEADERS }, role: "start", status: 200, url: `${ORIGIN}/` }] };
};

/** The selection in order: the start page, then what its footer links to. */
const SELECTION = ["/", "/impressum", "/datenschutz", "/barrierefreiheit", "/kontakt"].map((path) => `${ORIGIN}${path}`);

interface Counters {
    closed: number;
    contexts: number;
    /** The most pages that were in their axe pass at the same moment. */
    maxRunning: number;
    opened: number;
    running: number;
}

/** A browser whose contexts are counted, whose pages take the time `delayOf` says, and for which `newContext` fails when `failOpen` says so. */
const fakeBrowser = (options: { delayOf?: (url: string) => number; failOpen?: (opened: number) => boolean } = {}): { browser: Browser; counters: Counters } => {
    const counters: Counters = { closed: 0, contexts: 0, maxRunning: 0, opened: 0, running: 0 };
    const browser = {
        close: vi.fn(async () => {}),
        newContext: vi.fn(async () => {
            counters.opened += 1;

            if (options.failOpen?.(counters.opened) === true) {
                throw new Error("the provider refused another context");
            }

            counters.contexts += 1;

            let isClosed = false;

            return {
                // Closing twice is allowed, as in the browser: a page closes its own context and the deadline cleanup closes what was registered.
                close: vi.fn(async () => {
                    if (!isClosed) {
                        isClosed = true;
                        counters.closed += 1;
                    }
                }),
            } as unknown as BrowserContext;
        }),
    } as unknown as Browser;

    mocks.scanPage.mockImplementation(async (page: { url: () => string }, role: A11yPage["role"]): Promise<A11yPage> => {
        const url = page.url();

        counters.running += 1;
        counters.maxRunning = Math.max(counters.maxRunning, counters.running);
        await new Promise<void>((resolve) => {
            setTimeout(resolve, options.delayOf?.(url) ?? 20);
        });
        counters.running -= 1;

        return { ...notScannedPage(url, role), state: "scanned" };
    });

    return { browser, counters };
};

/** The page the guard hands out is told apart by the address `loadDocument` was given. */
const fakeLoading = (
    reasons: Record<string, NotRunReason> = {},
    peer: { isRefused: () => boolean; reason?: NotRunReason } = { isRefused: () => false },
): void => {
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
            guarded: {
                cdp: {},
                mainDocument: () => undefined,
                page,
                peerRefusal: async () => (peer.isRefused() ? (peer.reason ?? "address-not-public") : undefined),
                resetMainDocument() {},
                holder,
            },
            refusal: { isRefused: false },
        };
    });
    mocks.loadDocument.mockImplementation(async ({ holder }: { holder: { url: string } }, _refusal: unknown, url: string): Promise<NotRunReason | Response> => {
        holder.url = url;

        return (
            reasons[url] ??
            ({
                headers: () => {
                    return { "content-type": "text/html" };
                },
                status: () => 200,
            } as unknown as Response)
        );
    });
};

const run = async (browser: Browser, tabs?: number) => {
    const outcome = await scanSample(
        ORIGIN,
        { tabs },
        {
            budgetMs: 60_000,
            load: async () => httpScan(),
            probes: false,
            resolve: async () => [{ address: "93.184.216.34" }],
            settleMs: 0,
            source: { open: async () => browser },
        },
    );

    if (!outcome.ok) {
        throw new Error(outcome.error);
    }

    return outcome.scan.pages;
};

describe("scanSample for a check that follows robots.txt", () => {
    beforeEach(() => {
        mocks.guardedPage.mockReset();
        mocks.loadDocument.mockReset();
        mocks.scanPage.mockReset();
        fakeLoading();
    });

    const isDocumentAllowed = async (): Promise<boolean> => true;

    const sample = async (browser: Browser, respectRobots: true | undefined) => {
        const outcome = await scanSample(
            ORIGIN,
            {},
            {
                budgetMs: 60_000,
                load: async () => ({ ...httpScan(), robots: { body: "User-agent: *\nDisallow: /kontakt\nDisallow: /impressum\n", kind: "rules" as const } }),
                probes: false,
                resolve: async () => [{ address: "93.184.216.34" }],
                ...(respectRobots === true && { respectRobots: { isDocumentAllowed } }),
                settleMs: 0,
                source: { open: async () => browser },
            },
        );

        if (!outcome.ok) {
            throw new Error(outcome.error);
        }

        return outcome;
    };

    it("opens no page the file closes: each comes back in its place as a page that was not read", async () => {
        const { browser, counters } = fakeBrowser();
        const outcome = await sample(browser, true);

        expect(outcome.scan.pages.map((page) => [page.url, page.state, page.reason])).toStrictEqual([
            [SELECTION[0], "scanned", undefined],
            [SELECTION[1], "not-scanned", "page-not-read"],
            [SELECTION[2], "scanned", undefined],
            [SELECTION[3], "scanned", undefined],
            [SELECTION[4], "not-scanned", "page-not-read"],
        ]);
        expect(counters.opened).toBe(3);
        expect(outcome.attempted).toStrictEqual([SELECTION[0], SELECTION[2], SELECTION[3]]);
    });

    it("holds the documents the browser requests to the file of their own host, and only for a check that follows it", async () => {
        await sample(fakeBrowser().browser, true);
        expect(mocks.guardedPage.mock.calls.length).toBeGreaterThan(0);
        // The test the caller gave is the one the page opener gets, not one made on the way.
        expect(mocks.guardedPage.mock.calls.every((call) => call[2] === isDocumentAllowed)).toBe(true);

        mocks.guardedPage.mockClear();
        fakeLoading();
        await sample(fakeBrowser().browser, undefined);
        expect(mocks.guardedPage.mock.calls.every((call) => call[2] === undefined)).toBe(true);
    });

    it("opens every page of the selection when the check does not follow the file, as a verified check does", async () => {
        const { browser, counters } = fakeBrowser();
        const outcome = await sample(browser, undefined);

        expect(outcome.scan.pages.every((page) => page.state === "scanned")).toBe(true);
        expect(counters.opened).toBe(5);
    });
});

describe("scanSample for a page that moved on after its load was judged", () => {
    beforeEach(() => {
        mocks.guardedPage.mockReset();
        mocks.loadDocument.mockReset();
        mocks.scanPage.mockReset();
        fakeLoading();
    });

    it("does not take what axe read from the browser's error page: a document the file closed is a page that was not read, one the guard refused is blocked, also when axe fails there", async () => {
        const { browser } = fakeBrowser();
        const refusals = new Map<string, { isClosed?: boolean; isRefused: boolean }>();
        const load = mocks.loadDocument.getMockImplementation();
        const scan = mocks.scanPage.getMockImplementation();

        mocks.loadDocument.mockImplementation(
            async (guarded: { holder: { url: string } }, refusal: { isClosed?: boolean; isRefused: boolean }, url: string) => {
                refusals.set(url, refusal);

                return load?.(guarded, refusal, url);
            },
        );
        mocks.scanPage.mockImplementation(async (page: { url: () => string }, role: A11yPage["role"]) => {
            const refusal = refusals.get(page.url());

            // The load was fine; what the guard refused comes during the settle and the axe pass, as a script's own navigation does.
            if (page.url() === SELECTION[1] && refusal !== undefined) {
                refusal.isClosed = true;
            }

            if (page.url() === SELECTION[2] && refusal !== undefined) {
                refusal.isRefused = true;
            }

            if (page.url() === SELECTION[3] && refusal !== undefined) {
                // The page the browser left cannot be read any more: axe fails there.
                refusal.isClosed = true;

                throw new Error("Execution context was destroyed");
            }

            if (page.url() === SELECTION[4]) {
                throw new Error("axe failed on a page that stayed");
            }

            return scan?.(page, role, {});
        });

        const pages = await run(browser);

        expect(pages.map((page) => [page.url, page.state, page.reason])).toStrictEqual([
            [SELECTION[0], "scanned", undefined],
            [SELECTION[1], "not-scanned", "page-not-read"],
            [SELECTION[2], "not-scanned", "blocked"],
            [SELECTION[3], "not-scanned", "page-not-read"],
            [SELECTION[4], "not-scanned", "error"],
        ]);
    });
});

describe("scanSample with several tabs", () => {
    beforeEach(() => {
        mocks.guardedPage.mockReset();
        mocks.loadDocument.mockReset();
        mocks.scanPage.mockReset();
        fakeLoading();
    });

    it("reads 3 pages at once with 3 tabs, and keeps the results in the order of the selection however the pages finish", async () => {
        // The first page is the slowest, so the pages do not finish in the order they started.
        const { browser, counters } = fakeBrowser({ delayOf: (url) => (url === SELECTION[0] ? 120 : url === SELECTION[1] ? 60 : 10) });
        const pages = await run(browser, 3);

        expect(counters.maxRunning).toBe(3);
        expect(pages.map((page) => page.url)).toStrictEqual(SELECTION);
        expect(pages.every((page) => page.state === "scanned")).toBe(true);
        // Every context is closed, and so is the browser.
        expect(counters.closed).toBe(counters.contexts);
        expect(browser.close).toHaveBeenCalledTimes(1);
    });

    it("reads one page at a time by default and with 1 tab, with the same result as with 3", async () => {
        const first = fakeBrowser();
        const byDefault = await run(first.browser);
        const second = fakeBrowser();
        const oneTab = await run(second.browser, 1);
        const third = fakeBrowser();
        const threeTabs = await run(third.browser, 3);

        expect(first.counters.maxRunning).toBe(1);
        expect(second.counters.maxRunning).toBe(1);
        expect(oneTab).toStrictEqual(byDefault);
        expect(threeTabs).toStrictEqual(byDefault);
    });

    it("takes no more than 3 tabs, and treats a number that is not a tab count as 1", async () => {
        const { browser, counters } = fakeBrowser();

        await run(browser, 9);
        expect(counters.maxRunning).toBe(3);

        const none = fakeBrowser();

        await run(none.browser, 0);
        expect(none.counters.maxRunning).toBe(1);

        const notANumber = fakeBrowser();
        const pages = await run(notANumber.browser, Number.NaN);

        expect(notANumber.counters.maxRunning).toBe(1);
        expect(pages.every((page) => page.state === "scanned")).toBe(true);
    });

    it("does not stop the other pages when one page does not load", async () => {
        fakeLoading({ [SELECTION[1] ?? ""]: "timeout" });

        const { browser, counters } = fakeBrowser();
        const pages = await run(browser, 3);

        expect(pages.map((page) => [page.url, page.state, page.reason])).toStrictEqual(
            SELECTION.map((url) => (url === SELECTION[1] ? [url, "not-scanned", "timeout"] : [url, "scanned", undefined])),
        );
        expect(counters.closed).toBe(counters.contexts);
    });

    it("drops a page that was reached through an address that is not public, whatever the scan found, and says why", async () => {
        // The verdict comes while the page is scanned: a script took it to another host after the load was judged.
        let isRefused = false;

        fakeLoading({}, { isRefused: () => isRefused });

        const { browser } = fakeBrowser();

        mocks.scanPage.mockImplementation(async (page: { url: () => string }, role: A11yPage["role"]): Promise<A11yPage> => {
            isRefused = true;

            return { ...notScannedPage(page.url(), role), state: "scanned" };
        });

        const pages = await run(browser, 1);

        expect(pages.map((page) => [page.state, page.reason])).toStrictEqual(SELECTION.map(() => ["not-scanned", "address-not-public"]));
    });

    it("says the address could not be verified when that is why the page is dropped, also for a page the scan would have ended otherwise", async () => {
        fakeLoading({ [SELECTION[0] ?? ""]: "deadline" }, { isRefused: () => true, reason: "address-unverified" });

        const { browser } = fakeBrowser();
        const pages = await run(browser, 1);

        expect(pages.map((page) => [page.state, page.reason])).toStrictEqual(SELECTION.map(() => ["not-scanned", "address-unverified"]));
    });

    it("does not stop the pages in flight when the browser refuses a context, and gives the pages left the reason error", async () => {
        // The first two contexts open together; the third is refused.
        const { browser, counters } = fakeBrowser({ failOpen: (opened) => opened === 3 });
        const pages = await run(browser, 3);

        expect(pages).toHaveLength(SELECTION.length);
        expect(pages.map((page) => page.url)).toStrictEqual(SELECTION);
        expect(pages.slice(0, 2).every((page) => page.state === "scanned")).toBe(true);
        // The refused one and the pages after it were not scanned, with the reason.
        expect(pages.slice(2).map((page) => [page.state, page.reason])).toStrictEqual([
            ["not-scanned", "error"],
            ["not-scanned", "error"],
            ["not-scanned", "error"],
        ]);
        expect(counters.closed).toBe(counters.contexts);
        expect(browser.close).toHaveBeenCalledTimes(1);
    });

    it("ends the whole scan as no browser when the guard cannot be put on a page, whatever the other tabs are doing", async () => {
        mocks.guardedPage.mockImplementation(async () => {
            throw new GuardUnavailableError();
        });

        const { browser, counters } = fakeBrowser();
        const outcome = await scanSample(ORIGIN, { tabs: 3 }, { budgetMs: 60_000, load: async () => httpScan(), source: { open: async () => browser } });

        expect(outcome).toStrictEqual({ error: "browser_unavailable", ok: false });
        expect(counters.closed).toBe(counters.contexts);
        expect(browser.close).toHaveBeenCalledTimes(1);
    });

    it("names every address it started a page on, and leaves out the pages the time did not reach", async () => {
        const { browser } = fakeBrowser({ delayOf: () => 1100 });
        const outcome = await scanSample(
            ORIGIN,
            { tabs: 3 },
            {
                budgetMs: 6500,
                load: async () => httpScan(),
                probes: false,
                settleMs: 0,
                source: { open: async () => browser },
            },
        );

        expect(outcome.ok && outcome.attempted).toStrictEqual(SELECTION.slice(0, 3));
    });

    it("fills the pages that were not reached with the reason deadline, and closes everything, when the time is up", async () => {
        // The first 3 pages start at once and take 1.1 s; then 3.9 s is left, less than a page needs to be started (4 s after the 1.5 s kept for closing).
        const { browser, counters } = fakeBrowser({ delayOf: () => 1100 });
        const outcome = await scanSample(
            ORIGIN,
            { tabs: 3 },
            {
                budgetMs: 6500,
                load: async () => httpScan(),
                probes: false,
                settleMs: 0,
                source: { open: async () => browser },
            },
        );

        expect(outcome.ok && outcome.scan.pages.map((page) => [page.url, page.state, page.reason])).toStrictEqual(
            SELECTION.map((url, index) => (index < 3 ? [url, "scanned", undefined] : [url, "not-scanned", "deadline"])),
        );
        expect(counters.closed).toBe(counters.contexts);
        expect(browser.close).toHaveBeenCalledTimes(1);
    });
});

describe("scanBatch with the pages named by the caller", () => {
    beforeEach(() => {
        mocks.guardedPage.mockReset();
        mocks.loadDocument.mockReset();
        mocks.scanPage.mockReset();
        fakeLoading();
    });

    const runPages = async (browser: Browser, pages: string[], tabs = 1) => {
        const load = vi.fn(async () => httpScan());
        const outcome = await scanBatch(
            ORIGIN,
            pages,
            { tabs },
            {
                budgetMs: 60_000,
                load,
                probes: false,
                robots: async () => () => true,
                settleMs: 0,
                source: { open: async () => browser },
            },
        );

        return { load, outcome };
    };

    it("scans exactly those addresses in the order given, loads nothing over HTTP and picks nothing", async () => {
        const { browser } = fakeBrowser();
        const given = [`${ORIGIN}/c`, `${ORIGIN}/a`, `${ORIGIN}/b`];
        const { load, outcome } = await runPages(browser, given, 3);

        expect(load).not.toHaveBeenCalled();
        expect(outcome.ok && outcome.attempted).toStrictEqual(given);
        expect(outcome.ok && outcome.scan.pages.map((page) => [page.url, page.role, page.state])).toStrictEqual(
            given.map((url) => [url, "rotation", "scanned"]),
        );
        // The loader's pages are not looked at: the batch has no facts about the accessibility information.
        expect(outcome.ok && outcome.scan.information.kind).toBe("none");
    });

    it("leaves out an address of another site, one that is not a web address and one that was given twice, and scans the rest", async () => {
        const { browser } = fakeBrowser();
        const { outcome } = await runPages(browser, [
            `${ORIGIN}/a`,
            "https://other.test/a",
            "javascript:alert(1)",
            "not an address",
            "ftp://example.test/a",
            `${ORIGIN}/a/`,
            "https://www.example.test/b",
            `${ORIGIN}/c#top`,
            `${ORIGIN}/c`,
        ]);

        expect(outcome.ok && outcome.attempted).toStrictEqual([`${ORIGIN}/a`, "https://www.example.test/b", `${ORIGIN}/c#top`]);
    });

    it("takes the first 60 addresses and no more", async () => {
        const { browser } = fakeBrowser({ delayOf: () => 1 });
        const given = Array.from({ length: 75 }, (_value, index) => `${ORIGIN}/page-${String(index)}`);
        const { outcome } = await runPages(browser, given, 3);

        expect(outcome.ok && outcome.attempted).toStrictEqual(given.slice(0, 60));
        expect(outcome.ok && outcome.scan.pages).toHaveLength(60);
    });

    it("does not load a page robots.txt disallows: it comes back in its place as a page that was not read", async () => {
        const { browser } = fakeBrowser();
        const given = [`${ORIGIN}/a`, `${ORIGIN}/private/b`, `${ORIGIN}/c`];
        const outcome = await scanBatch(
            ORIGIN,
            given,
            {},
            {
                budgetMs: 60_000,
                probes: false,
                robots: async () => (url) => !url.includes("/private/"),
                settleMs: 0,
                source: { open: async () => browser },
            },
        );

        expect(outcome.ok && outcome.attempted).toStrictEqual([given[0], given[2]]);
        expect(outcome.ok && outcome.scan.pages.map((page) => [page.url, page.state, page.reason])).toStrictEqual([
            [given[0], "scanned", undefined],
            [given[1], "not-scanned", "page-not-read"],
            [given[2], "scanned", undefined],
        ]);
    });

    it("opens no browser when robots.txt allows none of the pages", async () => {
        const open = vi.fn(async () => fakeBrowser().browser);
        const outcome = await scanBatch(ORIGIN, [`${ORIGIN}/a`], {}, { budgetMs: 60_000, robots: async () => () => false, source: { open } });

        expect(outcome.ok && outcome.scan.pages.map((page) => page.reason)).toStrictEqual(["page-not-read"]);
        expect(open).not.toHaveBeenCalled();
    });

    it("treats a robots.txt that cannot be read as closing the site, as the page loader does", async () => {
        const open = vi.fn(async () => fakeBrowser().browser);
        // The name resolves to a private address, so the request is refused and there is no answer.
        const outcome = await scanBatch(ORIGIN, [`${ORIGIN}/a`], {}, { budgetMs: 60_000, resolve: async () => [{ address: "10.0.0.1" }], source: { open } });

        expect(outcome.ok && outcome.scan.pages.map((page) => page.reason)).toStrictEqual(["page-not-read"]);
        expect(open).not.toHaveBeenCalled();
    });

    it("is not a scan when no address can be used, and opens no browser", async () => {
        const open = vi.fn(async () => fakeBrowser().browser);
        const outcome = await scanBatch(ORIGIN, ["https://other.test/a", "nope"], {}, { budgetMs: 60_000, source: { open } });

        expect(outcome).toStrictEqual({ error: "no_pages", ok: false });
        expect(open).not.toHaveBeenCalled();
    });
});
