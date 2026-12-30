import { describe, expect, it } from "vitest";

import { CONSENT_TOOL_STORAGE, consentToolOf, isConsentToolName } from "@/lib/site-check/data/consent-tool-storage";

describe("isConsentToolName", () => {
    it.each(["cmplz_consent_status", "cmplz_banner-status", "borlabs-cookie", "borlabs-cookie-1", "CookieConsent", "c15t", "OptanonConsent", "usercentrics"])(
        "recognises %s as a name a consent tool stores",
        (name) => {
            expect(isConsentToolName(name)).toBe(true);
        },
    );

    it("ignores case", () => {
        expect(isConsentToolName("COOKIECONSENT")).toBe(true);
        expect(isConsentToolName("optanonconsent")).toBe(true);
    });

    it.each(["_ga", "_fbp", "session", "cookie", "consent", "c15", "my-cmplz_status", "XCookieConsent"])(
        "does not take %s for a consent tool's name",
        (name) => {
            expect(isConsentToolName(name)).toBe(false);
        },
    );

    it("matches an exact name only exactly and a wildcard name by its prefix", () => {
        expect(isConsentToolName("klaro")).toBe(true);
        expect(isConsentToolName("klaro-extra")).toBe(false);
        expect(isConsentToolName("cmplz_anything_after")).toBe(true);
    });
});

describe("consentToolOf", () => {
    it("names the tool", () => {
        expect(consentToolOf("cmplz_policy_id")).toBe("Complianz");
        expect(consentToolOf("OptanonAlertBoxClosed")).toBe("OneTrust");
        expect(consentToolOf("_ga")).toBeUndefined();
    });
});

describe("the list", () => {
    it("has no empty name and no tool twice", () => {
        const tools = CONSENT_TOOL_STORAGE.map((entry) => entry.tool);

        expect(new Set(tools).size).toBe(tools.length);
        expect(CONSENT_TOOL_STORAGE.every((entry) => entry.names.length > 0 && entry.names.every((name) => name.trim() !== "" && name !== "*"))).toBe(true);
    });
});
