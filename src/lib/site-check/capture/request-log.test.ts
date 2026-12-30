/* eslint-disable @typescript-eslint/no-unsafe-type-assertion -- a fake of the browser's request, which is far larger than what the log uses */
import type { Request } from "playwright-core";
import { describe, expect, it } from "vitest";

import { createRequestLog } from "@/lib/site-check/capture/request-log";

describe("the request log", () => {
    it("lists a refused web address as an aborted request and leaves a refused blob: or data: worker out, so no rule sees a request without a host", () => {
        const log = createRequestLog("example.test");

        log.refuse({ resourceType: "worker", url: "https://tracker.test/worker.js" });
        log.refuse({ resourceType: "worker", url: "blob:https://example.test/6f9a0a1e-0000-4000-8000-000000000000" });
        log.refuse({ resourceType: "worker", url: "data:text/javascript,fetch('https://tracker.test/')" });

        const requests = log.forPhase("first-load");

        expect(requests.map((request) => request.url)).toStrictEqual(["https://tracker.test/worker.js"]);
        expect(requests[0]).toMatchObject({ aborted: true, party: "third" });
        expect(requests.every((request) => request.host !== "")).toBe(true);
    });

    it("keeps that a frame's request was refused because frames are not loaded, with and without the browser's request object", () => {
        const log = createRequestLog("example.test");
        const seen = { resourceType: () => "document", url: () => "https://video.test/embed" } as unknown as Request;

        log.refuse({ isFrameRefused: true, isSubframe: true, resourceType: "document", url: "https://video.test/embed" }, seen);
        log.refuse({ isFrameRefused: true, resourceType: "image", url: "https://pics.test/a.png" });
        log.refuse({ resourceType: "image", url: "https://tracker.test/p.gif" });

        const byHost = Object.fromEntries(log.forPhase("first-load").map((request) => [request.host, request]));

        expect(byHost["video.test"]).toMatchObject({ aborted: true, isFrameRefused: true });
        expect(byHost["pics.test"]).toMatchObject({ aborted: true, isFrameRefused: true });
        expect(byHost["tracker.test"]).toMatchObject({ aborted: true });
        expect(byHost["tracker.test"]).not.toHaveProperty("isFrameRefused");
    });

    it("does not count a refused frame document as a refused page", () => {
        const log = createRequestLog("example.test");

        log.refuse({ isFrameRefused: true, isSubframe: true, resourceType: "document", url: "https://video.test/embed" });

        expect(log.hasRefusedDocument()).toBe(false);
    });
});
