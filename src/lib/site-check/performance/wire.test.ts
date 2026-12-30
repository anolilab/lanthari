import { EventEmitter } from "node:events";

import type { CDPSession } from "playwright-core";
import { describe, expect, it } from "vitest";

import { MAX_WIRE_ENTRIES, watchWire } from "@/lib/site-check/performance/measure-page.server";

/** A protocol session that only emits the events the page's traffic watcher listens for. */
const sessionOf = (): { emit: (name: string, event: unknown) => void; session: CDPSession } => {
    const emitter = new EventEmitter();

    return {
        emit: (name, event) => emitter.emit(name, event),
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a fake of the browser's session, which is far larger than what the watcher uses
        session: emitter as unknown as CDPSession,
    };
};

const requestOf = (emit: (name: string, event: unknown) => void, id: string, url = `https://example.test/${id}`): void => {
    emit("Network.requestWillBeSent", { request: { url }, requestId: id, type: "Image" });
};

describe("the traffic watcher of the page speed measurement", () => {
    it("counts a request the guard refused out again, and keeps one the page cancelled itself", () => {
        const { emit, session } = sessionOf();
        const wire = watchWire(session);

        requestOf(emit, "a");
        requestOf(emit, "b");
        requestOf(emit, "c");
        emit("Network.loadingFailed", { errorText: "net::ERR_BLOCKED_BY_CLIENT", requestId: "a" });
        emit("Network.loadingFailed", { errorText: "net::ERR_BLOCKED_BY_CLIENT.Inspector", requestId: "b" });
        emit("Network.loadingFailed", { errorText: "net::ERR_ABORTED", requestId: "c" });

        expect(wire.requests).toBe(1);
        expect(wire.isTruncated).toBe(false);
    });

    it("keeps at most the limit of files and of requests in flight, counts on, and says it left some out", () => {
        const { emit, session } = sessionOf();
        const wire = watchWire(session);
        const total = MAX_WIRE_ENTRIES + 50;

        for (let index = 0; index < total; index += 1) {
            requestOf(emit, `r${String(index)}`);
        }

        // Past the limit the requests in flight were counted but not kept, so they have no file to add.
        for (let index = 0; index < total; index += 1) {
            emit("Network.loadingFinished", { encodedDataLength: 10, requestId: `r${String(index)}` });
        }

        expect(wire.requests).toBe(total);
        expect(wire.files).toHaveLength(MAX_WIRE_ENTRIES);
        expect(wire.isTruncated).toBe(true);
    });

    it("keeps at most the limit of finished files when requests arrive one after the other", () => {
        const { emit, session } = sessionOf();
        const wire = watchWire(session);

        for (let index = 0; index < MAX_WIRE_ENTRIES + 10; index += 1) {
            requestOf(emit, `r${String(index)}`);
            emit("Network.loadingFinished", { encodedDataLength: 10, requestId: `r${String(index)}` });
        }

        expect(wire.requests).toBe(MAX_WIRE_ENTRIES + 10);
        expect(wire.files).toHaveLength(MAX_WIRE_ENTRIES);
        expect(wire.isTruncated).toBe(true);
    });

    it("does not say anything for a page under the limits", () => {
        const { emit, session } = sessionOf();
        const wire = watchWire(session);

        for (let index = 0; index < 500; index += 1) {
            requestOf(emit, `r${String(index)}`);
            emit("Network.loadingFinished", { encodedDataLength: 10, requestId: `r${String(index)}` });
        }

        expect(wire.files).toHaveLength(500);
        expect(wire.isTruncated).toBe(false);
    });
});
