import { describe, expect, it } from "vitest";

import { browserTextOf } from "@/lib/site-check/capture/page-text";
import { captured, makeCapture, makeSnapshot, ORIGIN } from "@/lib/site-check/snapshot-fixture";

describe("browserTextOf", () => {
    it("is the length of the text of the first load without a click, never the text", () => {
        const capture = makeCapture({ states: { ...makeCapture().states, none: captured("none", [makeSnapshot({ textLength: 4200 })]) } });

        expect(browserTextOf(capture, `${ORIGIN}/`)).toStrictEqual({ page: `${ORIGIN}/`, textLength: 4200 });
    });

    it("says why there is none: a state that was not captured, another page, a snapshot without the length or a bot challenge", () => {
        const base = makeCapture().states;

        expect(
            browserTextOf(makeCapture({ states: { ...base, none: { reason: "browser-unavailable", state: "none", status: "not-tested" } } }), `${ORIGIN}/`),
        ).toStrictEqual({ reason: "browser-unavailable" });
        expect(
            browserTextOf(makeCapture({ states: { ...base, none: captured("none", [makeSnapshot({ textLength: 10 })]) } }), `${ORIGIN}/other`),
        ).toStrictEqual({ reason: "page-not-read" });
        expect(browserTextOf(makeCapture({ states: { ...base, none: captured("none", [makeSnapshot()]) } }), `${ORIGIN}/`)).toStrictEqual({
            reason: "page-not-read",
        });
        expect(
            browserTextOf(makeCapture({ states: { ...base, none: captured("none", [makeSnapshot({ challengePage: true, textLength: 10 })]) } }), `${ORIGIN}/`),
        ).toStrictEqual({ reason: "challenge-page" });
        expect(browserTextOf(makeCapture(), undefined)).toStrictEqual({ reason: "page-not-read" });
    });
});
