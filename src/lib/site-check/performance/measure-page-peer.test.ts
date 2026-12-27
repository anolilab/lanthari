import type { Browser, BrowserContext, Page, Response } from "playwright-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { challengeFacts } from "@/lib/site-check/capture/browser-session";
import { measurePage } from "@/lib/site-check/performance/measure-page.server";

const mocks = vi.hoisted(() => ({ guardedPage: vi.fn(), loadDocument: vi.fn() }));

// eslint-disable-next-line no-restricted-syntax -- the page loader needs a real browser; its pieces are replaced by stand-ins that hand out a fake page, so what is tested is what the step does with the verdict on the address.
vi.mock(import("@/lib/site-check/capture/browser-session"), async (importOriginal) => {
    return {
        ...(await importOriginal<typeof import("@/lib/site-check/capture/browser-session")>()),
        guardedPage: mocks.guardedPage,
        loadDocument: mocks.loadDocument,
    } as never;
});

const URL_UNDER_TEST = "https://example.test/";

/** What the address check says: the verdict is a function, so a test can have it change while the page is measured. */
const fakePeer = (peer: { isRefused: () => boolean; reason?: string; refusal?: { isClosed?: boolean; isRefused: boolean }; wentToErrorPage?: true }): void => {
    mocks.guardedPage.mockImplementation(async () => {
        let hasLeft = false;
        const page = {
            evaluate: async (read: unknown) => {
                if (read === challengeFacts) {
                    return { hasMarker: false, textLength: 5000, title: "Seite" };
                }

                // `document.readyState`, and the readout of the page, which the fake does not have: no metrics come out of it.
                if (typeof read === "function" && String(read).includes("readyState")) {
                    // The page has loaded; what the browser shows from here on is where the page went on its own.
                    hasLeft = peer.wentToErrorPage === true;

                    return "complete";
                }

                return undefined;
            },
            url: () => (hasLeft ? "chrome-error://chromewebdata/" : URL_UNDER_TEST),
        } as unknown as Page;

        return {
            frames: { count: 0, hosts: [] },
            guarded: {
                cdp: { on: vi.fn(), send: vi.fn(async () => ({})) },
                mainDocument: () => undefined,
                page,
                peerRefusal: async () => (peer.isRefused() ? (peer.reason ?? "address-not-public") : undefined),
                resetMainDocument() {},
            },
            refusal: peer.refusal ?? { isRefused: false },
        };
    });
    mocks.loadDocument.mockImplementation(async (): Promise<Response> => {
        return { headers: () => ({ "content-type": "text/html" }), status: () => 200 } as unknown as Response;
    });
};

const measure = async () => {
    const context = { addInitScript: vi.fn(), close: vi.fn(async () => {}) } as unknown as BrowserContext;
    const browser = { newContext: async () => context, version: () => "120.0.0.0" } as unknown as Browser;

    return measurePage(
        browser,
        Object.assign(async () => true, { isPeerAllowed: () => true }),
        { role: "start", url: URL_UNDER_TEST },
        60_000,
        () => {},
    );
};

describe("a page that is measured when its address is checked", () => {
    beforeEach(() => {
        mocks.guardedPage.mockReset();
        mocks.loadDocument.mockReset();
    });

    it("gets as far as the readout when the address is fine (the fake page has no numbers, so the answer is error)", async () => {
        fakePeer({ isRefused: () => false });

        const { landedUrl, page } = await measure();

        expect(page).toMatchObject({ reason: "error", state: "not-measured" });
        expect(landedUrl).toBeUndefined();
    }, 20_000);

    it("is not measured when the address is not public, and says so", async () => {
        fakePeer({ isRefused: () => true });

        const { landedUrl, page } = await measure();

        expect(page).toMatchObject({ reason: "address-not-public", state: "not-measured" });
        expect(landedUrl).toBeUndefined();
    }, 20_000);

    it("says the page was not read, not that it left for another site, when it moved itself to a path the file closes after the load", async () => {
        fakePeer({ isRefused: () => false, refusal: { isClosed: true, isRefused: false }, wentToErrorPage: true });

        const { page } = await measure();

        expect(page).toMatchObject({ reason: "page-not-read", state: "not-measured" });
    }, 20_000);

    it("says the address was refused when the page moved itself to one the guard refuses after the load", async () => {
        fakePeer({ isRefused: () => false, refusal: { isRefused: true }, wentToErrorPage: true });

        const { page } = await measure();

        expect(page).toMatchObject({ reason: "blocked", state: "not-measured" });
    }, 20_000);

    it("says the address could not be verified when that is the verdict", async () => {
        fakePeer({ isRefused: () => true, reason: "address-unverified" });

        const { page } = await measure();

        expect(page).toMatchObject({ reason: "address-unverified", state: "not-measured" });
    }, 20_000);
});
