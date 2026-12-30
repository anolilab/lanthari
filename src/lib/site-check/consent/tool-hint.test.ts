import { describe, expect, it } from "vitest";

import { isConsentToolLoading } from "@/lib/site-check/consent/tool-hint";
import type { CapturedRequest } from "@/lib/site-check/snapshot";

const request = (url: string, overrides: Partial<CapturedRequest> = {}): CapturedRequest => {
    return { aborted: false, host: new URL(url).host, party: "third", phase: "first-load", resourceType: "script", url, ...overrides };
};

describe("isConsentToolLoading", () => {
    it("is true for a script of a consent tool, hosted or in a plugin folder", () => {
        expect(isConsentToolLoading([request("https://consent.cookiebot.com/uc.js")])).toBe(true);
        expect(isConsentToolLoading([request("https://example.test/wp-content/plugins/complianz-gdpr/assets/cmplz.min.js", { party: "first" })])).toBe(true);
        expect(isConsentToolLoading([request("https://cdn.cookielaw.org/scripttemplates/otSDKStub.js")])).toBe(true);
    });

    it("is true for a style sheet of a consent tool", () => {
        expect(isConsentToolLoading([request("https://example.test/borlabs-cookie/style.css", { resourceType: "stylesheet" })])).toBe(true);
    });

    it("is false for a page with no such script", () => {
        expect(isConsentToolLoading([])).toBe(false);
        expect(
            isConsentToolLoading([
                request("https://example.test/app.js", { party: "first" }),
                request("https://fonts.example.test/a.woff2", { resourceType: "font" }),
            ]),
        ).toBe(false);
    });

    it("is false for a request that is not an asset or was aborted", () => {
        expect(isConsentToolLoading([request("https://example.test/img/cookiebot.png", { resourceType: "image" })])).toBe(false);
        expect(isConsentToolLoading([request("https://consent.cookiebot.com/uc.js", { aborted: true })])).toBe(false);
    });
});
