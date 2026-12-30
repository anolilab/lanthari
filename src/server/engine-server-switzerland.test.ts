import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Resolver, Transport, TransportResponse } from "@/lib/site-check/fetch.server";
import { CH_ACCESSIBILITY_NOTE, CH_CONSENT_NOTE } from "@/lib/site-check/rules/notes";
import type { CheckInput } from "@/server/engine-server";
import { afterBrowserSteps, parseInput } from "@/server/engine-server";

/**
 * The Swiss rules and `euTarget` through the whole engine: a site with an imprint and a privacy policy, once with the Swiss rules on
 * (`areaRules: ["ch"]`) and once without. Without them the report holds no trace of a Swiss rule; with them it holds their results. With
 * `euTarget` the GDPR rules of the privacy policy run for the Swiss site too, and the report says so.
 */

const ORIGIN = "https://example.test";
const resolve: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];

const START = `<!doctype html><html lang="de"><head><title>Muster</title></head><body><h1>Start</h1><footer><a href="/impressum">Impressum</a> <a href="/datenschutz">Datenschutz</a></footer></body></html>`;
const IMPRINT = `<!doctype html><html lang="de"><head><title>Impressum</title></head><body><h1>Impressum</h1><p>Muster Beispiel AG, Beispielweg 12, 8001 Zürich, E-Mail kontakt@example.test. Wir beraten kleine Unternehmen bei der Planung und Umsetzung ihrer Vorhaben und freuen uns auf Ihre Anfrage zu unseren Angeboten.</p></body></html>`;
const PRIVACY = `<!doctype html><html lang="de"><head><title>Datenschutz</title></head><body><h1>Datenschutzerklärung</h1><p>Wir bearbeiten Daten für den Betrieb dieser Seite, mehr steht hier nicht, und wir freuen uns auf Ihre Anfrage zu unseren Angeboten und Leistungen für kleine Unternehmen in der ganzen Region.</p></body></html>`;

const transport: Transport = async (request) => {
    const path = request.url.pathname;
    const body = path === "/" ? START : path === "/impressum" ? IMPRINT : path === "/datenschutz" ? PRIVACY : "";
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
    reasonCode?: string;
    ruleId: string;
    state?: string;
}

interface JsonReportShape {
    euTarget?: boolean;
    findings: JsonRule[];
    legalArea?: string;
    notes: { group: string; text: string }[];
    notTested: JsonRule[];
}

const reportOf = async (body: Record<string, unknown>): Promise<JsonReportShape> => {
    const input: CheckInput | undefined = parseInput({ locale: "de", url: ORIGIN, ...body });

    if (input === undefined) {
        throw new Error("the test body is not an input");
    }

    const result = await afterBrowserSteps(ORIGIN, input, Date.now(), { skipped: {}, tickets: {} }, { resolve, transport });

    return JSON.parse(JSON.stringify(result.report)) as JsonReportShape;
};

const SWISS = [
    "consent-high-risk-question-ch",
    "consent-information-and-refusal-ch",
    "legal-privacy-abroad-question-ch",
    "legal-privacy-controller-missing-ch",
    "legal-privacy-purpose-missing-ch",
    "legal-privacy-recipients-missing-ch",
    "legal-privacy-service-not-named-ch",
    "shop-identity-contact-ch",
];
const idsOf = (report: JsonReportShape): string[] => [...report.findings, ...report.notTested].map((entry) => entry.ruleId);
const rowOf = (report: JsonReportShape, id: string): JsonRule | undefined => [...report.findings, ...report.notTested].find((entry) => entry.ruleId === id);

describe("the Swiss rules in a check", () => {
    beforeAll(() => {
        vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    });

    afterAll(() => {
        vi.restoreAllMocks();
    });

    it("report on a Swiss site with the Swiss rules on, the privacy notice rules with a result, and the German imprint rules are left out for the law of another area", async () => {
        const report = await reportOf({ area: "ch", areaRules: ["ch"] });
        const ids = idsOf(report);

        for (const id of ["legal-privacy-abroad-question-ch", "legal-privacy-purpose-missing-ch", "shop-identity-contact-ch"]) {
            expect(ids, id).toContain(id);
        }

        // The notice names a purpose by the word "bearbeiten" only, so the search for a purpose finds nothing.
        expect(rowOf(report, "legal-privacy-purpose-missing-ch")?.state).toBe("not-found-by-text-search");
        expect(report.notTested.filter((entry) => entry.reasonCode === "law-elsewhere").map((entry) => entry.ruleId)).toContain(
            "legal-imprint-address-missing",
        );
    }, 30_000);

    it.each([
        ["no list", { area: "ch" }],
        ["an empty list", { area: "ch", areaRules: [] }],
        ["the other country's rules", { area: "ch", areaRules: ["at"] }],
        ["a German site", { area: "de", areaRules: ["ch"] }],
        ["a site without an area", { areaRules: ["ch"] }],
        ["an Austrian site", { area: "at", areaRules: ["ch"] }],
    ])(
        "hold no Swiss rule with %s",
        async (_name, body) => {
            const ids = idsOf(await reportOf(body));

            expect(ids.filter((id) => SWISS.includes(id))).toStrictEqual([]);
        },
        30_000,
    );

    it("add the notes on accessibility and cookies to the report of a Swiss site with the Swiss rules on, and to no other", async () => {
        const notesOf = (report: JsonReportShape) => report.notes.filter((note) => note.text === CH_ACCESSIBILITY_NOTE.de || note.text === CH_CONSENT_NOTE.de);
        const on = await reportOf({ area: "ch", areaRules: ["ch"] });

        expect(
            notesOf(on)
                .map((note) => note.group)
                .sort(),
        ).toStrictEqual(["accessibility", "consent"]);

        for (const body of [{ area: "ch" }, { area: "ch", areaRules: [] }, { area: "de", areaRules: ["ch"] }, { area: "at", areaRules: ["ch"] }, {}]) {
            expect(notesOf(await reportOf(body)), JSON.stringify(body)).toStrictEqual([]);
        }
    }, 30_000);
});

describe("euTarget in a check", () => {
    beforeAll(() => {
        vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    });

    afterAll(() => {
        vi.restoreAllMocks();
    });

    it("runs the GDPR rules of the privacy notice for a Swiss site with its rules on, and says so in the report", async () => {
        const report = await reportOf({ area: "ch", areaRules: ["ch"], euTarget: true });
        const row = rowOf(report, "legal-privacy-controller-missing");

        expect(row?.state).not.toBe("not-applicable");
        expect(report.euTarget).toBe(true);
        // A rule classed as a lawyers' call keeps the areas it has.
        expect(rowOf(report, "legal-privacy-service-not-seen")?.reasonCode).toBe("law-elsewhere");
    }, 30_000);

    it.each([
        ["not set", { area: "ch", areaRules: ["ch"] }],
        ["false", { area: "ch", areaRules: ["ch"], euTarget: false }],
    ])(
        "leaves those rules out as the law of another area when it is %s, and the report has no key for it",
        async (_name, body) => {
            const report = await reportOf(body);

            expect(rowOf(report, "legal-privacy-controller-missing")?.reasonCode).toBe("law-elsewhere");
            expect(report).not.toHaveProperty("euTarget");
        },
        30_000,
    );

    it("has no effect while the Swiss rules are off, and is not written into the report then", async () => {
        const report = await reportOf({ area: "ch", euTarget: true });

        expect(rowOf(report, "legal-privacy-controller-missing")?.reasonCode).toBe("law-elsewhere");
        expect(report).not.toHaveProperty("euTarget");
    }, 30_000);

    it("is refused unless it is a boolean sent with the area ch", () => {
        expect(parseInput({ area: "ch", euTarget: true, locale: "de", url: ORIGIN })?.context.euTarget).toBe(true);
        expect(parseInput({ area: "ch", euTarget: false, locale: "de", url: ORIGIN })).toBeDefined();

        for (const body of [
            { area: "at", euTarget: true },
            { area: "de", euTarget: false },
            { euTarget: true },
            { area: "ch", euTarget: "yes" },
            { area: "ch", euTarget: 1 },
        ]) {
            expect(parseInput({ locale: "de", url: ORIGIN, ...body }), JSON.stringify(body)).toBeUndefined();
        }
    });
});
