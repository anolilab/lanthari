import { readFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Resolver, Transport, TransportResponse } from "@/lib/site-check/fetch.server";
import type { CheckInput } from "@/server/engine-server";
import { afterBrowserSteps, parseInput } from "@/server/engine-server";

/**
 * The whole report of a German, an Austrian and a Swiss site, with every flag of the legal area off (the request carries no `areaRules`).
 * The expected files were written by the code before the flags existed: a report made while they are off must stay what it was.
 */

const ORIGIN = "https://example.test";
const resolve: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];

const START = `<!doctype html><html lang="de"><head><title>Muster</title></head><body><h1>Start</h1><a href="/warenkorb">Warenkorb</a><a href="/kasse">Kasse</a><footer><a href="/impressum">Impressum</a></footer></body></html>`;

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

const inputOf = (body: Record<string, unknown>): CheckInput => {
    const input = parseInput({ locale: "de", url: ORIGIN, ...body });

    if (input === undefined) {
        throw new Error("the test body is not an input");
    }

    return input;
};

/** The report as the engine would send it, with the day of the scan fixed. */
const reportOf = async (body: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const result = await afterBrowserSteps(ORIGIN, inputOf(body), Date.now(), { skipped: {}, tickets: {} }, { resolve, transport });

    return { ...(JSON.parse(JSON.stringify(result.report)) as Record<string, unknown>), scannedOn: "2026-12-13" };
};

const withoutStamp = (report: Record<string, unknown>): Record<string, unknown> => {
    const { areaRules: _areaRules, legalArea: _legalArea, ...rest } = report;

    return rest;
};

describe("the report of a site while no flag of a legal area is on", () => {
    beforeAll(() => {
        vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    });

    afterAll(() => {
        vi.restoreAllMocks();
    });

    it.each([
        ["a German site (no area sent)", {}, "de"],
        ["a German site (area de)", { area: "de" }, "de"],
        ["an Austrian site", { area: "at" }, "at"],
        ["a Swiss site", { area: "ch" }, "ch"],
    ])(
        "is for %s what it was before the flags existed",
        async (_name, body, file) => {
            const report = await reportOf(body);

            // Only the stamp of the area is new; everything else is compared with the report the earlier code made.
            await expect(`${JSON.stringify(withoutStamp(report), undefined, 2)}\n`).toMatchFileSnapshot(`./__reports__/${file}.json`);
        },
        30_000,
    );
});

describe("the area a report is made for", () => {
    beforeAll(() => {
        vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    });

    afterAll(() => {
        vi.restoreAllMocks();
    });

    it("is not written into the report of a German site, with or without an area sent, so that report has no new key at all", async () => {
        for (const body of [{}, { area: "de" }]) {
            const report = await reportOf(body);

            expect(report).not.toHaveProperty("legalArea");
            expect(report).not.toHaveProperty("areaRules");
        }
    });

    it.each(["at", "ch"] as const)(
        "is written into the report of a site of %s, and the report is otherwise the one made without it",
        async (area) => {
            const report = await reportOf({ area });

            expect(report["legalArea"]).toBe(area);
            expect(report).not.toHaveProperty("areaRules");
        },
        30_000,
    );

    it("names the countries whose rules were on, only when there are some", async () => {
        const report = await reportOf({ area: "at", areaRules: ["at"] });

        expect(report["legalArea"]).toBe("at");
        expect(report["areaRules"]).toEqual(["at"]);
    }, 30_000);
});

describe("the pinned reports", () => {
    it.each(["de", "at", "ch"])("give every row that did not run a reason code (%s)", (file) => {
        const { notTested } = JSON.parse(readFileSync(new URL(`__reports__/${file}.json`, import.meta.url), "utf8")) as {
            notTested: { reasonCode?: unknown; ruleId: string }[];
        };
        const withoutCode = notTested.filter((row) => typeof row.reasonCode !== "string").map((row) => row.ruleId);

        expect(withoutCode).toStrictEqual([]);
    });
});
