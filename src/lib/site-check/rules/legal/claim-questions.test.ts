import { describe, expect, it } from "vitest";

import { areaContext } from "@/lib/site-check/legal-area";
import { environmentClaims, topPositionClaims } from "@/lib/site-check/legal/claims";
import catalogProblems from "@/lib/site-check/rules/catalog";
import environmentClaimQuestionRule from "@/lib/site-check/rules/legal/environment-claim-question";
import { FILLER, FOOTER, site } from "@/lib/site-check/rules/legal/fixtures";
import topPositionClaimQuestionRule from "@/lib/site-check/rules/legal/top-position-claim-question";
import { pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import { runRules } from "@/lib/site-check/rules/run-rules";

/** Pages and businesses are invented. */

const html = (text: string, head = ""): string =>
    `<html lang="de"><head>${head}</head><body><main><h1>Willkommen</h1><p>${FILLER}</p><p>${text}</p></main>${FOOTER}</body></html>`;
const rules = [environmentClaimQuestionRule, topPositionClaimQuestionRule];
const environment = (text: string): string | undefined => environmentClaims(site({ start: html(text) }).http)?.quote;
const position = (text: string): string | undefined => topPositionClaims(site({ start: html(text) }).http)?.quote;

describe("the words of an environmental claim", () => {
    it.each([
        ["Unser klimaneutraler Versand.", "„klimaneutraler“"],
        ["CO2-neutral geliefert", "„CO2-neutral“"],
        ["CO₂ neutrale Produktion", "„CO₂ neutrale“"],
        ["Umweltfreundliche Verpackung und umweltschonendes Drucken", "„Umweltfreundliche“, „umweltschonendes“"],
        ["Das umweltfreundlichere Produkt", "„umweltfreundlichere“"],
        ["Klimaneutral. Wirklich klimaneutral.", "„Klimaneutral“"],
    ])("finds %s", (text, quote) => {
        expect(environment(text)).toBe(quote);
    });

    it.each([
        "Der Versand ist nicht klimaneutral.",
        "Was Aussagen wie „klimaneutral“ und »umweltfreundlich« bedeuten.",
        "Das ist keine umweltfreundliche Lösung.",
        "Wir sprechen über Klimaneutralität und Umweltfreundlichkeit.",
        "Eine nachhaltige Beratung im Grünen.",
        "Das Umweltbundesamt informiert.",
    ])("leaves out %s", (text) => {
        expect(environment(text)).toBeUndefined();
    });
});

describe("the words of a claim to the first place", () => {
    it.each([
        ["Wir sind die Nr. 1 für Büromöbel.", "„die Nr. 1“"],
        ["Ihre Nummer 1 in Musterstadt", "„Ihre Nummer 1“"],
        ["Deutschlands Nr.1", "„Deutschlands Nr.1“"],
        ["Die Nummer eins der Branche", "„Die Nummer eins“"],
        ["„Die Nr. 1 für Büromöbel“ aus Musterstadt", "„Die Nr. 1“"],
        ["Wir sind Marktführer.", "„Wir sind Marktführer“"],
        ["Als deutscher Marktführer beraten wir Sie.", "„Als deutscher Marktführer“"],
        ["Marktführer für Drucker", "„Marktführer für“"],
    ])("finds %s", (text, quote) => {
        expect(position(text)).toBe(quote);
    });

    it.each([
        "Nach § 5 Abs. 1 Nr. 1 DDG.",
        "Werbung wie „die Nr. 1“ braucht einen Beleg.",
        "Es gilt die Nr. 1 des Anhangs.",
        "Siehe die Nr. 1 bis 3.",
        "Für die Nr. 1 und 2 gilt das nicht.",
        "Artikel Nr. 1234 und die Nr. 12",
        "Die Nr. 1.2 der Liste",
        "Hausnummer 1, Zimmer Nr. 1",
        "Wir arbeiten mit Marktführern wie Beispiel.",
        "Zu unseren Kunden zählen Marktführer und Start-ups.",
    ])("leaves out %s", (text) => {
        expect(position(text)).toBeUndefined();
    });
});

describe("the questions about advertising claims", () => {
    it("asks once per site, names the first page in the order of the addresses and quotes only that page", () => {
        const pages = [
            pageAt("/z", html("Klimaneutral verpackt."), { role: "navigation" }),
            pageAt("/a", html("Umweltfreundlich verpackt. Wir sind die Nr. 1."), { role: "navigation" }),
        ];

        for (const order of [pages, [...pages].reverse()]) {
            const input = { http: scan([pageAt("/", html("Guten Tag.")), ...order]) };

            expect(runRules(rules, input)).toMatchObject([
                {
                    page: "https://example.test/a",
                    ruleId: "legal-environment-claim-question",
                    severity: "low",
                    state: "owner-question",
                    values: { quote: "„Umweltfreundlich“" },
                },
                { page: "https://example.test/a", ruleId: "legal-top-position-claim-question", state: "owner-question", values: { quote: "„die Nr. 1“" } },
            ]);
        }
    });

    it("does not ask for a legal page or an editorial text", () => {
        const article = '<script type="application/ld+json">{"@context":"https://schema.org","@type":"NewsArticle","headline":"Klima"}</script>';
        const input = {
            http: scan([
                pageAt("/", html("Guten Tag.")),
                pageAt("/agb", html("Klimaneutral. Wir sind die Nr. 1."), { role: "legal" }),
                pageAt("/news", html("Klimaneutral. Wir sind die Nr. 1.", article), { role: "navigation" }),
            ]),
        };

        expect(runRules(rules, input)).toStrictEqual([]);
    });

    it("keeps markup of the page out of the quote and has complete texts", () => {
        const findings = runRules(rules, site({ start: html("Klimaneutral &lt;b&gt;`x` Wir sind die Nr. 1.") }));

        expect(findings).toHaveLength(2);

        for (const [index, rule] of rules.entries()) {
            expect(
                catalogProblems(
                    rule,
                    findings.slice(index, index + 1).map((finding) => finding.values),
                ),
            ).toStrictEqual([]);
        }
    });

    it("runs in Austria and says for a Swiss site that the law is another", () => {
        const input = site({ start: html("Klimaneutral. Wir sind die Nr. 1.") });

        expect(runRules(rules, input, areaContext({ area: "at" })).map(({ state }) => state)).toStrictEqual(["owner-question", "owner-question"]);
        expect(runRules(rules, input, areaContext({ area: "ch" })).map(({ state }) => state)).not.toContain("owner-question");
    });
});
