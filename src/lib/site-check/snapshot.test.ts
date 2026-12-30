import { describe, expect, it } from "vitest";

import { CONSENT_STATES } from "@/lib/site-check/snapshot";
import { captured, makeCapture, makeSnapshot } from "@/lib/site-check/snapshot-fixture";

describe("the snapshot fixtures", () => {
    it("builds a quiet first-party snapshot that a test can change field by field", () => {
        const snapshot = makeSnapshot({ status: 404 });

        expect(snapshot).toMatchObject({ bannerCoversViewport: false, challengePage: false, phase: "first-load", status: 404 });
        expect(snapshot.requests.every((request) => request.party === "first")).toBe(true);
    });

    it("builds a capture of all four states, each marked with its own state", () => {
        const capture = makeCapture();

        expect(new Set(Object.keys(capture.states))).toStrictEqual(new Set(CONSENT_STATES));

        for (const state of CONSENT_STATES) {
            const entry = capture.states[state];

            expect(entry.status === "captured" && entry.snapshots.every((snapshot) => snapshot.state === state)).toBe(true);
        }
    });

    it("can mark a state as not tested", () => {
        const capture = makeCapture({
            states: { ...makeCapture().states, reject: { reason: "button-missing", state: "reject", status: "not-tested" } },
        });

        expect(capture.states.reject.status).toBe("not-tested");
        expect(captured("accept").status).toBe("captured");
    });
});
