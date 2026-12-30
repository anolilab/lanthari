import { describe, expect, it } from "vitest";

import { consentStateHosts } from "@/lib/site-check/rules/consent/shared";
import type { ConsentState, PageSnapshot } from "@/lib/site-check/snapshot";
import { captured, makeCapture, makeSnapshot } from "@/lib/site-check/snapshot-fixture";

const thirdParty = (host: string, phase: PageSnapshot["phase"]) => ({
    aborted: false,
    host,
    party: "third" as const,
    phase,
    resourceType: "script",
    status: 200,
    url: `https://${host}/script.js`,
});

const stateWith = (state: ConsentState, phases: ReadonlyArray<[PageSnapshot["phase"], string?]>) =>
    captured(
        state,
        phases.map(([phase, host]) => makeSnapshot({ ...(host === undefined ? {} : { requests: [thirdParty(host, phase)] }), phase, state })),
    );

describe("consentStateHosts", () => {
    it("reads before from the first load and after from the reload, or the click when no reload was captured", () => {
        const capture = makeCapture({
            states: {
                accept: stateWith("accept", [
                    ["first-load", "fonts.googleapis.com"],
                    ["after-click", "www.youtube-nocookie.com"],
                ]),
                gpc: stateWith("gpc", [["first-load", "fonts.googleapis.com"]]),
                none: stateWith("none", [["first-load", "fonts.googleapis.com"]]),
                reject: stateWith("reject", [
                    ["first-load", "fonts.googleapis.com"],
                    ["after-reload", "www.youtube-nocookie.com"],
                ]),
            },
        });
        const states = consentStateHosts(capture);

        expect(states.map((entry) => entry.state)).toStrictEqual(["none", "reject", "accept", "gpc"]);
        expect(states.find((entry) => entry.state === "reject")).toStrictEqual({
            after: ["www.youtube-nocookie.com"],
            before: ["fonts.googleapis.com"],
            state: "reject",
        });
        expect(states.find((entry) => entry.state === "accept")).toStrictEqual({
            after: ["www.youtube-nocookie.com"],
            before: ["fonts.googleapis.com"],
            state: "accept",
        });
        expect(states.find((entry) => entry.state === "none")?.after).toBeUndefined();
    });

    it("leaves out a state that was not captured", () => {
        const capture = makeCapture({
            states: {
                accept: { state: "accept", status: "not-tested", reason: "timeout" },
                gpc: captured("gpc"),
                none: captured("none"),
                reject: captured("reject"),
            },
        });

        expect(consentStateHosts(capture).map((entry) => entry.state)).toStrictEqual(["none", "reject", "gpc"]);
    });
});
