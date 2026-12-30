import { describe, expect, it } from "vitest";

import { callEngineAccessibility, callHttpEngine } from "../../lunora/lib/engine";
import type { Fetch } from "../../lunora/lib/engine";
import { report as reportOf } from "../support/report";

/** The engine says where a check's time went in `diagnostics`, next to the report. The service does not read it, and never stores it. */

const answering = (body: unknown): Fetch => async () => Response.json(body);
const input = { locale: "de" as const, origin: "https://example.de", pinned: [] };
const diagnostics = { consent: { none: { budgetMs: 27_000 } }, limits: { CHECK_LIMIT_MS: 120_000 }, reasons: { "not-tested": { "(no-code)": 2 } }, timeline: [{ endMs: 5, phase: "dns", startMs: 1 }], totalMs: 55_000 };

describe("a check answer with diagnostics", () => {
    it("is read as the same answer as one without, and the field is not handed on", async () => {
        const body = { inventory: undefined, ms: 55_000, report: reportOf(), startLoaded: true };
        const plain = await callHttpEngine(answering(body), "http://engine", input);
        const withDiagnostics = await callHttpEngine(answering({ ...body, diagnostics }), "http://engine", input);

        expect(withDiagnostics).toStrictEqual(plain);
        expect(withDiagnostics).not.toHaveProperty("diagnostics");
    });

    it("is read whatever the diagnostics hold, a value that is no object included", async () => {
        for (const odd of [null, "text", 7, [], { nested: { deeper: [1, 2, 3] } }]) {
            // eslint-disable-next-line no-await-in-loop -- one answer after the other
            await expect(callHttpEngine(answering({ diagnostics: odd, ms: 1, report: reportOf(), startLoaded: true }), "http://engine", input)).resolves.toMatchObject({ ms: 1 });
        }
    });
});

describe("a batch answer with diagnostics", () => {
    it("is read as the same batch as one without", async () => {
        const body = { attempted: ["https://example.de/"], ms: 3, pages: [{ url: "https://example.de/" }] };
        const batch = { origin: "https://example.de", pages: ["https://example.de/"] };
        const plain = await callEngineAccessibility(answering(body), "http://engine", batch, undefined);
        const withDiagnostics = await callEngineAccessibility(answering({ ...body, diagnostics }), "http://engine", batch, undefined);

        expect(plain).toBeDefined();
        expect(withDiagnostics).toStrictEqual(plain);
    });
});
