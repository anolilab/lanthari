import { createHash } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Resolver, Transport, TransportResponse } from "@/lib/site-check/fetch.server";
import { afterBrowserSteps, parseInput } from "@/server/engine-server";

/**
 * What a report says of the area it was made for, for every combination of the three request values (`area`, `areaRules`, `euTarget`): the stamp
 * (`legalArea`, `areaRules`, `euTarget`) and a digest of the whole report, so a change in the countries' wording or in which rules ran shows too.
 * The digests were taken from the engine before the area values were carried as one object.
 */

const ORIGIN = "https://example.test";
const resolve: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];

const START = `<!doctype html><html lang="de"><head><title>Muster</title></head><body><h1>Start</h1><a href="/impressum">Impressum</a></body></html>`;

const transport: Transport = async (request) => {
    const isStart = request.url.href === `${ORIGIN}/`;
    const response: TransportResponse = {
        body: (async function* body() {
            yield Buffer.from(isStart ? START : "");
        })(),
        headers: { "content-type": "text/html; charset=utf-8" },
        status: isStart ? 200 : 404,
    };

    return response;
};

const reportOf = async (body: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const input = parseInput({ locale: "de", url: ORIGIN, ...body });

    if (input === undefined) {
        throw new Error("the test body is not an input");
    }

    const result = await afterBrowserSteps(ORIGIN, input, Date.now(), { skipped: {}, tickets: {} }, { resolve, transport });

    return { ...(JSON.parse(JSON.stringify(result.report)) as Record<string, unknown>), scannedOn: "2026-12-14" };
};

const COMBINATIONS: ReadonlyArray<[string, Record<string, unknown>]> = [
    ["de, no flags", { area: "de" }],
    ["de, at on", { area: "de", areaRules: ["at"] }],
    ["de, at and ch on", { area: "de", areaRules: ["at", "ch"] }],
    ["no area, at on", { areaRules: ["at"] }],
    ["at, no flags", { area: "at" }],
    ["at, at on", { area: "at", areaRules: ["at"] }],
    ["at, ch on", { area: "at", areaRules: ["ch"] }],
    ["at, at and ch on", { area: "at", areaRules: ["at", "ch"] }],
    ["ch, no flags", { area: "ch" }],
    ["ch, ch on", { area: "ch", areaRules: ["ch"] }],
    ["ch, at on", { area: "ch", areaRules: ["at"] }],
    ["ch, at and ch on", { area: "ch", areaRules: ["at", "ch"] }],
    ["ch, eu target, no flags", { area: "ch", euTarget: true }],
    ["ch, eu target, ch on", { area: "ch", areaRules: ["ch"], euTarget: true }],
    ["ch, eu target, at on", { area: "ch", areaRules: ["at"], euTarget: true }],
    ["ch, eu target false, ch on", { area: "ch", areaRules: ["ch"], euTarget: false }],
];

describe("the stamp and the content of a report for each combination of area, country flags and EU target", () => {
    beforeAll(() => {
        vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    });

    afterAll(() => {
        vi.restoreAllMocks();
    });

    it("stay what they were", async () => {
        const seen: Record<string, unknown> = {};

        for (const [name, body] of COMBINATIONS) {
            // eslint-disable-next-line no-await-in-loop -- one report after the other: each one reads the same stubbed transport
            const report = await reportOf(body);

            seen[name] = {
                areaRules: report["areaRules"],
                digest: createHash("sha256").update(JSON.stringify(report)).digest("hex").slice(0, 16),
                euTarget: report["euTarget"],
                legalArea: report["legalArea"],
            };
        }

        await expect(`${JSON.stringify(seen, undefined, 2)}\n`).toMatchFileSnapshot("./__reports__/area-stamps.json");
    }, 120_000);
});
