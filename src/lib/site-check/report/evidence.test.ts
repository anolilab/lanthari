import { describe, expect, it } from "vitest";

import { consentHars, evidenceFiles, redactAddress } from "@/lib/site-check/report/evidence";
import { captured, makeCapture, makeSnapshot } from "@/lib/site-check/snapshot-fixture";

const request = (url: string, overrides: Record<string, unknown> = {}) => ({
    aborted: false,
    host: "example.test",
    party: "first" as const,
    phase: "first-load" as const,
    resourceType: "xhr",
    status: 200,
    url,
    ...overrides,
});

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200, 1)]).toString("base64");

describe("redactAddress", () => {
    it("keeps the address and query names, and drops values, credentials and fragment", () => {
        const result = redactAddress("https://user:pass@example.test/a/b?token=secret&page=2#top"); // secret-scanner:allow -- made up for the test, no credential.

        expect(result).toStrictEqual({
            queryString: [
                { name: "token", value: "" },
                { name: "page", value: "" },
            ],
            url: "https://example.test/a/b?token&page",
        });
    });
});

describe("consentHars", () => {
    it("builds one redacted HAR per captured state and leaves out refused frames", () => {
        const none = captured("none", [
            makeSnapshot({
                requests: [request("https://example.test/api?token=supersecret123"), request("https://frame.test/x.js", { isFrameRefused: true })],
            }),
        ]);
        const capture = makeCapture({ states: { ...makeCapture().states, none } });

        const hars = consentHars(capture, "2026-12-29T00:00:00.000Z");

        expect(hars).toHaveLength(4);
        const parsed = JSON.parse(hars.find((entry) => entry.state === "none")?.json ?? "{}") as {
            log: { entries: { request: { url: string } }[]; version: string };
        };
        const noneLog = parsed.log;

        expect(noneLog.version).toBe("1.2");
        expect(noneLog.entries.map((entry) => entry.request.url)).toStrictEqual(["https://example.test/api?token"]);
        expect(hars[0]?.json).not.toContain("supersecret123");
        expect(hars[0]?.json).not.toContain("frame.test");
    });

    it("leaves out a state that was not captured", () => {
        const capture = makeCapture({ states: { ...makeCapture().states, none: { reason: "deadline", state: "none", status: "not-tested" } } });

        expect(consentHars(capture).map((entry) => entry.state)).toStrictEqual(["reject", "accept", "gpc"]);
    });
});

describe("evidenceFiles", () => {
    it("turns HARs and a JPEG screenshot into safe relative paths", () => {
        const files = evidenceFiles(
            [{ json: "{}\n", state: "none" }],
            [
                { base64: JPEG, state: "reject" },
                { base64: "not-a-jpeg", state: "accept" },
            ],
        );

        expect(files.map((file) => [file.path, file.contentType])).toStrictEqual([
            ["evidence/har-none.har", "application/json"],
            ["evidence/screenshots/reject.jpg", "image/jpeg"],
        ]);
        expect(Buffer.from(files[0]?.base64 ?? "", "base64").toString("utf8")).toBe("{}\n");
    });
});
