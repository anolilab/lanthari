import { describe, expect, it } from "vitest";

import { readPolicyServices } from "../../lunora/lib/policy-services";

const services = {
    policyUrl: "https://example.test/datenschutz",
    services: [
        { confidence: "confirmed", hosts: ["fonts.googleapis.com"], name: "Google Fonts", status: "named" },
        { confidence: "confirmed", hosts: ["maps.googleapis.com"], name: "Google Maps", snippet: "Empfänger sind Drittanbieter.", status: "missing" },
    ],
    status: "compared",
};

describe("readPolicyServices", () => {
    it("reads the engine's structured comparison and keeps the snippet", () => {
        expect(readPolicyServices(services)).toStrictEqual(services);
        expect(readPolicyServices({ services: [], status: "no-policy" })).toStrictEqual({ services: [], status: "no-policy" });
    });

    it("returns undefined for an old report, a wrong status or a malformed entry", () => {
        expect(readPolicyServices(undefined)).toBeUndefined();
        expect(readPolicyServices({ services: [], status: "later" })).toBeUndefined();
        expect(readPolicyServices({ services: [{ confidence: "confirmed", hosts: [], name: "", status: "named" }], status: "compared" })).toBeUndefined();
        expect(readPolicyServices({ services: "none", status: "compared" })).toBeUndefined();
    });
});
