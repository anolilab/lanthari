import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Resolver, Transport, TransportResponse } from "@/lib/site-check/fetch.server";
import { AT_ACCESSIBILITY_NOTE } from "@/lib/site-check/rules/notes";
import type { CheckInput } from "@/server/engine-server";
import { afterBrowserSteps, parseInput } from "@/server/engine-server";

/**
 * The Austrian rules through the whole engine: a site whose imprint has an e-mail address but no street, once with the Austrian rules on
 * (`areaRules: ["at"]`) and once without. Without them the report holds no trace of an Austrian rule; with them it holds their results, and
 * the German imprint rules are reported as left out for the law of another area.
 */

const ORIGIN = "https://example.test";
const resolve: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];

const START = `<!doctype html><html lang="de"><head><title>Muster</title></head><body><h1>Start</h1><footer><a href="/impressum">Impressum</a></footer></body></html>`;
const IMPRINT = `<!doctype html><html lang="de"><head><title>Impressum</title></head><body><h1>Impressum</h1><p>Muster Beispiel GmbH, Telefon +43 1 1234567, E-Mail kontakt@example.test. Wir beraten kleine Unternehmen bei der Planung und Umsetzung ihrer Vorhaben und freuen uns auf Ihre Anfrage zu unseren Angeboten.</p></body></html>`;

const transport: Transport = async (request) => {
    const path = request.url.pathname;
    const body = path === "/" ? START : path === "/impressum" ? IMPRINT : "";
    const response: TransportResponse = {
        body: (async function* content() {
            yield Buffer.from(body);
        })(),
        headers: { "content-type": "text/html; charset=utf-8" },
        status: body === "" ? 404 : 200,
    };

    return response;
};

interface JsonRule {
    ruleId: string;
    state?: string;
}

interface JsonReportShape {
    findings: JsonRule[];
    notes: { group: string; text: string }[];
    sources: { reference: string }[];
    notTested: (JsonRule & { reasonCode?: string })[];
}

const reportOf = async (body: Record<string, unknown>): Promise<JsonReportShape> => {
    const input: CheckInput | undefined = parseInput({ locale: "de", url: ORIGIN, ...body });

    if (input === undefined) {
        throw new Error("the test body is not an input");
    }

    const result = await afterBrowserSteps(ORIGIN, input, Date.now(), { skipped: {}, tickets: {} }, { resolve, transport });

    return JSON.parse(JSON.stringify(result.report)) as JsonReportShape;
};

const AUSTRIAN = ["legal-imprint-address-missing-at", "legal-imprint-conditional-ask-at", "legal-media-disclosure-question-at"];
const idsOf = (report: { findings: JsonRule[]; notTested: JsonRule[] }): string[] => [...report.findings, ...report.notTested].map((entry) => entry.ruleId);

describe("the Austrian rules in a check", () => {
    beforeAll(() => {
        vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    });

    afterAll(() => {
        vi.restoreAllMocks();
    });

    it("report on an Austrian site with the Austrian rules on, and the German imprint rules are left out for the law of another area", async () => {
        const report = await reportOf({ area: "at", areaRules: ["at"] });
        const ids = idsOf(report);

        for (const id of AUSTRIAN) {
            expect(ids, id).toContain(id);
        }

        // The imprint has an e-mail address, so that rule stays silent, and so does it for the German rule it replaces.
        expect(ids).not.toContain("legal-imprint-email-missing-at");
        expect(report.notTested.filter((entry) => entry.reasonCode === "law-elsewhere").map((entry) => entry.ruleId)).toContain(
            "legal-imprint-address-missing",
        );
    }, 30_000);

    it.each([
        ["no list", { area: "at" }],
        ["an empty list", { area: "at", areaRules: [] }],
        ["the other country's rules", { area: "at", areaRules: ["ch"] }],
        ["a German site", { area: "de", areaRules: ["at"] }],
        ["a site without an area", { areaRules: ["at"] }],
        ["a Swiss site", { area: "ch", areaRules: ["at"] }],
    ])(
        "hold no Austrian rule with %s",
        async (_name, body) => {
            const ids = idsOf(await reportOf(body));

            expect(ids.filter((id) => id.endsWith("-at"))).toStrictEqual([]);
        },
        30_000,
    );

    it("add the note on what the accessibility results reach to the report of an Austrian site with the Austrian rules on, and to no other", async () => {
        const noteOf = (report: JsonReportShape) => report.notes.filter((note) => note.text === AT_ACCESSIBILITY_NOTE.de).map((note) => note.group);

        expect(noteOf(await reportOf({ area: "at", areaRules: ["at"] }))).toStrictEqual(["accessibility"]);

        for (const body of [{ area: "at" }, { area: "at", areaRules: [] }, { area: "de", areaRules: ["at"] }, { area: "ch", areaRules: ["at"] }, {}]) {
            expect(noteOf(await reportOf(body)), JSON.stringify(body)).toStrictEqual([]);
        }
    }, 30_000);

    it("list no source of the German accessibility statute on the report of an Austrian site with the Austrian rules on, whatever rules were left out", async () => {
        const on = await reportOf({ area: "at", areaRules: ["at"] });
        const off = await reportOf({ area: "at" });

        expect(on.sources.filter((source) => source.reference.startsWith("BFSG") || source.reference.startsWith("DDG"))).toStrictEqual([]);
        // Without the country rules the report is the one it always was: the left-out rules still list theirs.
        expect(off.sources.some((source) => source.reference.startsWith("DDG"))).toBe(true);
    }, 30_000);
});
