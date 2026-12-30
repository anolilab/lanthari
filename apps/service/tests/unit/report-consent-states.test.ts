import { describe, expect, it } from "vitest";

import { readConsentStates } from "../../lunora/lib/report";

const services = (measured: boolean) => ({ framed: [], known: [], measured, moreUnknown: 0, unknown: [] });

describe("readConsentStates", () => {
    it("reads the before/after lists of each captured state", () => {
        const states = readConsentStates([
            { after: services(true), before: services(true), state: "reject" },
            { after: services(false), before: services(true), state: "none" },
        ]);

        expect(states).toStrictEqual([
            { after: services(true), before: services(true), state: "reject" },
            { after: services(false), before: services(true), state: "none" },
        ]);
    });

    it("returns undefined for an old report, a wrong state or a malformed side", () => {
        expect(readConsentStates(undefined)).toBeUndefined();
        expect(readConsentStates([{ after: services(true), before: services(true), state: "later" }])).toBeUndefined();
        expect(readConsentStates([{ after: { measured: true }, before: services(true), state: "none" }])).toBeUndefined();
        expect(readConsentStates([])).toBeUndefined();
    });
});
