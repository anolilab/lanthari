import type { Page, Response } from "playwright-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { A11yPage } from "@/lib/site-check/a11y/types";
import { challengeFacts } from "@/lib/site-check/capture/browser-session";
import { logIn, readPath } from "@/lib/site-check/login/logged-in.server";

const mocks = vi.hoisted(() => ({ loadDocument: vi.fn(), scanPage: vi.fn() }));

// eslint-disable-next-line no-restricted-syntax -- the page loader and the axe run need a real browser; they are replaced by stand-ins, so what is tested is what the step does with the verdict on the address.
vi.mock(import("@/lib/site-check/capture/browser-session"), async (importOriginal) => {
    return { ...(await importOriginal<typeof import("@/lib/site-check/capture/browser-session")>()), loadDocument: mocks.loadDocument } as never;
});
// eslint-disable-next-line no-restricted-syntax -- as above
vi.mock(import("@/lib/site-check/a11y/run.server"), async (importOriginal) => {
    return { ...(await importOriginal<typeof import("@/lib/site-check/a11y/run.server")>()), scanPage: mocks.scanPage } as never;
});

const ORIGIN = "https://example.test";

const read = async (peer: { isRefused: () => boolean; reason?: string }) => {
    const page = {
        evaluate: async (fn: unknown) => (fn === challengeFacts ? { hasMarker: false, textLength: 5000, title: "Konto" } : []),
        locator: () => ({ first: () => ({ isVisible: async () => false }) }),
        url: () => `${ORIGIN}/konto`,
        waitForTimeout: async () => {},
    } as unknown as Page;
    const guarded = { peerRefusal: async () => (peer.isRefused() ? (peer.reason ?? "address-not-public") : undefined) };

    return readPath(page, guarded as never, { isRefused: false }, ORIGIN, "/konto", "/login", 30_000, 0);
};

describe("a logged-in page whose address is checked", () => {
    beforeEach(() => {
        mocks.loadDocument.mockReset();
        mocks.scanPage.mockReset();
        mocks.loadDocument.mockImplementation(
            async (): Promise<Response> => ({ headers: () => ({ "content-type": "text/html" }), status: () => 200 }) as unknown as Response,
        );
        mocks.scanPage.mockImplementation(async (): Promise<A11yPage> => ({ state: "scanned" }) as unknown as A11yPage);
    });

    it("is read, with its controls, when the address is fine", async () => {
        const { controls, page } = await read({ isRefused: () => false });

        expect(page.state).toBe("scanned");
        expect(controls).toStrictEqual([]);
    });

    it("is dropped, with what axe found and the controls it read, when the address is not public", async () => {
        const { controls, page } = await read({ isRefused: () => true });

        expect(page).toMatchObject({ reason: "address-not-public", state: "not-scanned" });
        expect(controls).toStrictEqual([]);
    });

    it("says the address could not be verified when that is the verdict", async () => {
        const { page } = await read({ isRefused: () => true, reason: "address-unverified" });

        expect(page).toMatchObject({ reason: "address-unverified", state: "not-scanned" });
    });
});

/** A login page with a form that posts to its own origin, whose fields and buttons are spies, so the test sees what was typed and clicked. */
const loginPage = () => {
    const fill = vi.fn(async () => {});
    const click = vi.fn(async () => {});
    const press = vi.fn(async () => {});
    const locator = (selector: string) => {
        const element = {
            click,
            count: async () => (/captcha|otp|2fa/i.test(selector) ? 0 : 1),
            // formFacts and submitFactsOf run in the page; the fake answers for the form at the origin.
            evaluate: async (read: { name: string }) =>
                read.name === "formFacts"
                    ? { action: `${ORIGIN}/login`, hasForm: true, method: "post" }
                    : { formAction: null, formMethod: null, found: true, isInForm: true },
            fill,
            isVisible: async () => false,
            press,
        };

        return { ...element, first: () => element };
    };
    const page = {
        evaluate: async () => ({ hasMarker: false, textLength: 5000, title: "Login" }),
        locator,
        waitForLoadState: async () => {},
        waitForTimeout: async () => {},
    } as unknown as Page;

    return { click, fill, page, press };
};

describe("the login form of a page whose address is checked", () => {
    const credentials = {
        loginUrl: `${ORIGIN}/login`,
        password: "pw-secret",
        passwordSelector: "#password",
        submitSelector: "#submit",
        successCheck: { kind: "url-leaves-login" },
        username: "user",
        usernameSelector: "#user",
    } as never;

    beforeEach(() => {
        mocks.loadDocument.mockReset();
        mocks.loadDocument.mockImplementation(
            async (): Promise<Response> => ({ headers: () => ({ "content-type": "text/html" }), status: () => 200 }) as unknown as Response,
        );
    });

    const logInWith = async (peerRefusal: () => Promise<string | undefined>, page: Page) =>
        logIn(page, credentials, ORIGIN, { allowHttp: false, hasPosted: false, value: "login" }, { rejectBanner: false, settleMs: 0 }, { isRefused: false }, {
            peerRefusal,
        } as never);

    it("gets no password when a response since the load came from an address the check did not judge: nothing is typed and nothing is sent", async () => {
        const { click, fill, page, press } = loginPage();

        await expect(logInWith(async () => "address-not-public", page)).resolves.toBe("unavailable");
        expect(fill).not.toHaveBeenCalled();
        expect(click).not.toHaveBeenCalled();
        expect(press).not.toHaveBeenCalled();
    });

    it("is not submitted when the verdict comes while the form is being filled in: the password was typed, never sent", async () => {
        const { click, fill, page, press } = loginPage();
        let asked = 0;
        const peerRefusal = async (): Promise<string | undefined> => {
            asked += 1;

            return asked >= 2 ? "address-unverified" : undefined;
        };

        await expect(logInWith(peerRefusal, page)).resolves.toBe("unavailable");
        expect(fill).toHaveBeenCalledTimes(2);
        expect(click).not.toHaveBeenCalled();
        expect(press).not.toHaveBeenCalled();
    });
});
