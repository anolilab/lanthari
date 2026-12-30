import type { Server } from "node:http";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { EvidenceFile } from "@/lib/site-check/report/evidence";
import type { Check } from "@/server/engine-server";
import { createEngineServer, parseInput } from "@/server/engine-server";

const EVIDENCE: EvidenceFile[] = [{ base64: "e30K", contentType: "application/json", path: "evidence/har-none.har" }];
const check = vi.fn<Check>(async () => ({ evidence: EVIDENCE, report: { ok: "report" }, startLoaded: true }));
const server: Server = createEngineServer(check, { secrets: [] });

const listen = async (): Promise<string> => {
    await new Promise<void>((resolve) => {
        server.listen(0, "127.0.0.1", resolve);
    });

    const address = server.address();

    if (typeof address !== "object" || address === null) {
        throw new Error("not listening");
    }

    return `http://127.0.0.1:${String(address.port)}`;
};

afterEach(() => {
    server.close();
    check.mockClear();
});

describe("the evidence of a check", () => {
    it("accepts the evidence flag as a boolean and keeps it only as true", () => {
        expect(parseInput({ evidence: true, locale: "de", url: "https://example.test" })).toMatchObject({ evidence: true });
        expect(parseInput({ evidence: false, locale: "de", url: "https://example.test" })).not.toHaveProperty("evidence");
        expect(parseInput({ evidence: "yes", locale: "de", url: "https://example.test" })).toBeUndefined();
    });

    it("returns the evidence files in the check's HTTP answer", async () => {
        const base = await listen();
        const response = await fetch(`${base}/check`, {
            body: JSON.stringify({ locale: "de", url: "https://example.test" }),
            headers: { "content-type": "application/json" },
            method: "POST",
        });
        const body = (await response.json()) as { evidence?: unknown };

        expect(response.status).toBe(200);
        expect(body.evidence).toStrictEqual(EVIDENCE);
        server.close();
    });
});
