import { describe, expect, it } from "vitest";

import { failureOfAction, isBannerMatched, isBannerRequired, isComplete, phasesOf } from "@/lib/site-check/capture/plan";
import type { ConsentState } from "@/lib/site-check/snapshot";
import { makeSnapshot } from "@/lib/site-check/snapshot-fixture";

describe("phasesOf", () => {
    it("gives a click state three phases and the others two", () => {
        expect(phasesOf("reject")).toStrictEqual(["first-load", "after-click", "after-reload"]);
        expect(phasesOf("accept")).toStrictEqual(["first-load", "after-click", "after-reload"]);
        expect(phasesOf("none")).toStrictEqual(["first-load", "after-reload"]);
        expect(phasesOf("gpc")).toStrictEqual(["first-load", "after-reload"]);
    });
});

describe("isBannerRequired", () => {
    it("asks for a banner only where a button is pressed", () => {
        const states: ConsentState[] = ["none", "reject", "accept", "gpc"];

        expect(states.filter((state) => isBannerRequired(state))).toStrictEqual(["reject", "accept"]);
    });
});

describe("isComplete", () => {
    it("is true when every phase of the state is there, in order", () => {
        expect(isComplete("none", [makeSnapshot({ phase: "first-load", state: "none" }), makeSnapshot({ phase: "after-reload", state: "none" })])).toBe(true);
    });

    it("is false when a phase is missing, out of order or from another state", () => {
        expect(isComplete("reject", [makeSnapshot({ phase: "first-load", state: "reject" }), makeSnapshot({ phase: "after-reload", state: "reject" })])).toBe(
            false,
        );
        expect(isComplete("none", [makeSnapshot({ phase: "after-reload", state: "none" }), makeSnapshot({ phase: "first-load", state: "none" })])).toBe(false);
        expect(isComplete("none", [makeSnapshot({ phase: "first-load", state: "none" }), makeSnapshot({ phase: "after-reload", state: "gpc" })])).toBe(false);
        expect(isComplete("none", [])).toBe(false);
    });
});

describe("failureOfAction", () => {
    it("maps what the banner driver says to the reason codes", () => {
        expect(failureOfAction("not-recognised")).toBe("banner-not-recognised");
        expect(failureOfAction("not-visible")).toBe("banner-not-recognised");
        expect(failureOfAction("rule-failed")).toBe("button-missing");
        expect(failureOfAction("timeout")).toBe("timeout");
        expect(failureOfAction("script-blocked")).toBe("error");
        expect(failureOfAction("unavailable")).toBe("error");
        expect(failureOfAction(undefined)).toBe("error");
    });
});

describe("isBannerMatched", () => {
    it("is true unless no rule matched or the driver could not run", () => {
        expect(isBannerMatched(undefined)).toBe(true);
        expect(isBannerMatched("rule-failed")).toBe(true);
        expect(isBannerMatched("timeout")).toBe(true);
        expect(isBannerMatched("not-recognised")).toBe(false);
        expect(isBannerMatched("script-blocked")).toBe(false);
    });
});
