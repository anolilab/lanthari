import { describe, expect, it, vi } from "vitest";

import type { BrowserSource } from "@/lib/site-check/capture/browser-source";
import { BrowserUnavailableError } from "@/lib/site-check/capture/browser-source";
import { captureConsent } from "@/lib/site-check/capture/capture-consent";
import { captureState } from "@/lib/site-check/capture/capture-state";
import { mergeBannerFacts } from "@/lib/site-check/capture/state-result";
import { CONSENT_STATES } from "@/lib/site-check/snapshot";

const noBrowser = (): BrowserSource & { open: ReturnType<typeof vi.fn> } => {
    return {
        open: vi.fn(async () => {
            throw new BrowserUnavailableError();
        }),
    };
};

describe("mergeBannerFacts", () => {
    it("takes the tool and the recognition from the states that saw a banner and the click counts from the states that clicked", () => {
        expect(
            mergeBannerFacts({
                accept: { clicks: 1, isRecognised: true },
                gpc: { isRecognised: false },
                none: { isRecognised: true, tool: "example-tool" },
                reject: { clicks: 3, isRecognised: true },
            }),
        ).toStrictEqual({ acceptClicks: 1, isRecognised: true, rejectClicks: 3, tool: "example-tool" });
    });

    it("says no banner was recognised when no state saw one", () => {
        expect(mergeBannerFacts({ gpc: { isRecognised: false }, none: { isRecognised: false } })).toMatchObject({ isRecognised: false, tool: undefined });
        expect(mergeBannerFacts({})).toMatchObject({ isRecognised: false });
    });
});

describe("captureState without a browser", () => {
    it("reports the state as not tested, with the reason, and does not throw", async () => {
        const source = noBrowser();

        await expect(captureState("https://example.test/", "reject", { source })).resolves.toStrictEqual({
            banner: { isRecognised: false },
            capture: { reason: "browser-unavailable", state: "reject", status: "not-tested" },
        });
    });

    it("reports an address that is not a URL as an error, without opening a browser", async () => {
        const source = noBrowser();

        await expect(captureState("not a url", "none", { source })).resolves.toMatchObject({ capture: { reason: "error", status: "not-tested" } });
        expect(source.open).not.toHaveBeenCalled();
    });
});

describe("captureConsent after a state that ends the run", () => {
    it("stops at the first state that says no browser, and gives the rest the same reason without opening one", async () => {
        const source = noBrowser();
        const capture = await captureConsent("https://example.test/", { source });

        expect(source.open).toHaveBeenCalledTimes(1);
        expect(CONSENT_STATES.map((state) => capture.states[state])).toStrictEqual(
            CONSENT_STATES.map((state) => {
                return { reason: "browser-unavailable", state, status: "not-tested" };
            }),
        );
    });
});

describe("captureConsent without a browser", () => {
    it("returns all four states as not tested and asks for a browser once", async () => {
        const source = noBrowser();
        const capture = await captureConsent("https://example.test/", { source });

        expect(source.open).toHaveBeenCalledTimes(1);
        expect(capture.origin).toBe("https://example.test/");
        expect(capture.banner).toMatchObject({ isRecognised: false });

        for (const state of CONSENT_STATES) {
            expect(capture.states[state]).toStrictEqual({ reason: "browser-unavailable", state, status: "not-tested" });
        }
    });
});
