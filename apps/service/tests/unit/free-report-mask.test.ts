import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EMAIL_PLACEHOLDER, maskFreeReport, maskFreeReportJson, NUMBER_PLACEHOLDER } from "../../lunora/lib/free-report-mask";
import { newSnapshotToken, saveOf } from "../../lunora/lib/check-snapshots";
import * as publicChecks from "../../lunora/public-checks";
import schema from "../../lunora/schema";
import { SAMPLE_REPORT } from "../../src/content/sample-report";
import { report } from "../support/report";

/**
 * What the free check stores of a page's markup: the e-mail addresses and phone numbers in the report's texts are replaced when the snapshot is saved, through the real
 * `public_checks.save` and the glue (`saveOf`) that calls it, reading the stored row. The finding's texts, the selectors and the addresses of the pages stay.
 */

const ROOT = "__root__";
const SECRET = "test-secret-of-the-worker";
const T0 = Date.UTC(2026, 11, 1, 10);

let current: ReturnType<typeof lunoraTest> | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
});

afterEach(() => {
    current?.close();
    current = undefined;
    vi.useRealTimers();
});

const location = (snippet: string, selector = "a.kontakt") => ({ page: "https://beispiel.de/impressum", selector, snippet });

const fixture = () => ({
    findings: [
        {
            id: "F1",
            locations: [
                location('<a class="kontakt" href="mailto:erika.mustermann@praxis-beispiel.de?subject=Hallo">Schreiben Sie an erika.mustermann@praxis-beispiel.de</a>'),
                location('<a href="tel:+49 711 1234567">Tel. +49 (0)711 123 45 67</a> Fax 0711/1234568'),
                location('<img src="/media/2026-12-01-1234567.png"> <span>Stand 01.12.2026, Version 1.2.3, Kontrast 4.5:1, Rechnung 1234567</span>', "img.logo"),
            ],
            observation: "Der Link hat keinen Text (3 Stellen, zuerst auf https://beispiel.de/impressum).",
            ruleId: "a11y-link-name",
            title: "Link ohne Text",
        },
    ],
    pagesChecked: 12,
    scannedOn: "2026-12-01",
});

describe("the mask for the free check's report", () => {
    it("replaces e-mail addresses (and the value of a mailto link) and phone numbers (and the value of a tel link), and nothing else", () => {
        const masked = maskFreeReport(fixture()) as ReturnType<typeof fixture>;
        const [mail, phone, plain] = masked.findings[0]!.locations;

        expect(mail!.snippet).toBe(`<a class="kontakt" href="mailto:${EMAIL_PLACEHOLDER}">Schreiben Sie an ${EMAIL_PLACEHOLDER}</a>`);
        expect(phone!.snippet).toBe(`<a href="tel:${NUMBER_PLACEHOLDER}">Tel. ${NUMBER_PLACEHOLDER}</a> Fax ${NUMBER_PLACEHOLDER}`);
        // A date, a version, a ratio, a number without a separator and an id inside a path are not phone numbers.
        expect(plain!.snippet).toBe(fixture().findings[0]!.locations[2]!.snippet);
        expect(masked.findings[0]!.observation).toBe(fixture().findings[0]!.observation);
        expect(masked.findings[0]!.locations.map((entry) => [entry.page, entry.selector])).toEqual(fixture().findings[0]!.locations.map((entry) => [entry.page, entry.selector]));
        expect(masked.pagesChecked).toBe(12);
        expect(masked.scannedOn).toBe("2026-12-01");
    });

    it("masks an address the 300-character cut of a snippet left short, at its end", () => {
        const masked = maskFreeReport({ snippet: "<p>Kontakt: erika.mustermann@praxis-be" }) as { snippet: string };

        expect(masked.snippet).toBe(`<p>Kontakt: ${EMAIL_PLACEHOLDER}`);
        expect((maskFreeReport({ snippet: "schreib an max@" }) as { snippet: string }).snippet).toBe(`schreib an ${EMAIL_PLACEHOLDER}`);
        expect((maskFreeReport({ snippet: "<p>Kontakt: erika.mustermann@praxis-be…" }) as { snippet: string }).snippet).toBe(`<p>Kontakt: ${EMAIL_PLACEHOLDER}`);
        // Mid-text, an `@` with no host after it is not an address.
        expect((maskFreeReport({ snippet: "wght@ 400 und mehr" }) as { snippet: string }).snippet).toBe("wght@ 400 und mehr");
    });

    it("looks for an e-mail address in every text, and for a phone number only in what quotes the page (a snippet, the values of a message)", () => {
        const masked = maskFreeReport({
            observation: "Rufen Sie 0711 1234567 an oder schreiben Sie info@beispiel.de",
            page: "https://beispiel.de/kontakt/0711-1234567",
            selector: 'a[href="mailto:info@beispiel.de"]',
            snippet: "Rufen Sie 0711 1234567 an oder schreiben Sie info@beispiel.de",
            values: { quote: "Tel. 0711 1234567" },
        }) as { observation: string; page: string; selector: string; snippet: string; values: { quote: string } };

        expect(masked.page).toBe("https://beispiel.de/kontakt/0711-1234567");
        expect(masked.selector).toBe(`a[href="mailto:${EMAIL_PLACEHOLDER}"]`);
        expect(masked.snippet).toBe(`Rufen Sie ${NUMBER_PLACEHOLDER} an oder schreiben Sie ${EMAIL_PLACEHOLDER}`);
        expect(masked.values.quote).toBe(`Tel. ${NUMBER_PLACEHOLDER}`);
        // The engine's own text: the address goes, the number the text does not quote from the page stays.
        expect(masked.observation).toBe(`Rufen Sie 0711 1234567 an oder schreiben Sie ${EMAIL_PLACEHOLDER}`);
    });

    it("leaves what only looks like an address or a number: font and package references, acts of the Union, dates, versions", () => {
        const texts = [
            '<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap">',
            '<script src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/js/bootstrap.min.js">',
            "Verordnung (EU) 2016/679, Richtlinie (EU) 2019/882, Stand 01.12.2026 10:30, Stand 2026-12-01 10:30",
            "Version 1.2.3, Kontrast 4.5:1, 24 x 24 Pixel, Bestellnummer 1234567, IP 203.0.113.7",
            "@media (min-width: 600px) { .a { margin: 0 0 0 12px } } @import url(x.css)",
        ];

        for (const text of texts) {
            expect((maskFreeReport({ snippet: text }) as { snippet: string }).snippet, text).toBe(text);
        }
    });

    it("changes nothing outside the snippets of a report the engine made, and nothing of its legal texts", () => {
        const made = report({ findings: [{ observation: "Die Datenschutzerklärung nach Art. 13 DSGVO und Verordnung (EU) 2016/679 fehlt, geprüft am 01.12.2026 10:30.", ruleId: "R-DSE", severity: "high" }] });
        const finding = made.findings[0] as unknown as Record<string, unknown>;

        finding["basis"] = [{ reference: "Verordnung (EU) 2016/679", url: "https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:32016R0679" }];
        finding["recommendation"] = "Die Erklärung unter /datenschutz-2016-12-01 bereitstellen, Rückfragen an datenschutz@beispiel.de sind möglich.";
        finding["locations"] = [{ page: "https://beispiel.de/impressum", selector: "footer > a:nth-child(2)", snippet: "<a href=\"mailto:team@beispiel.de\">team@beispiel.de</a> Tel. 0711 1234567" }];

        const masked = maskFreeReport(made) as typeof made;
        const before = JSON.parse(JSON.stringify(made)) as Record<string, unknown>;
        const after = JSON.parse(JSON.stringify(masked)) as { findings: Record<string, unknown>[] };

        // Only two strings differ: the address in the engine's own recommendation, and the snippet.
        expect(after.findings[0]!["observation"]).toBe((before["findings"] as Record<string, unknown>[])[0]!["observation"]);
        expect(after.findings[0]!["basis"]).toEqual(finding["basis"]);
        expect(after.findings[0]!["recommendation"]).toBe(`Die Erklärung unter /datenschutz-2016-12-01 bereitstellen, Rückfragen an ${EMAIL_PLACEHOLDER} sind möglich.`);
        expect(after.findings[0]!["locations"]).toEqual([{ page: "https://beispiel.de/impressum", selector: "footer > a:nth-child(2)", snippet: `<a href="mailto:${EMAIL_PLACEHOLDER}">${EMAIL_PLACEHOLDER}</a> Tel. ${NUMBER_PLACEHOLDER}` }]);
        expect({ ...after, findings: [] }).toEqual({ ...(before as object), findings: [] });
    });

    it("does not touch the example report of the site, which is made of the same shape", () => {
        expect(maskFreeReport(SAMPLE_REPORT)).toEqual(SAMPLE_REPORT);
    });

    it("does not slow down on a very long text with nothing to mask (every pattern is bounded)", () => {
        const long = {
            digits: "1 ".repeat(400_000),
            letters: "a".repeat(800_000),
            local: `${"a.".repeat(400_000)}@`,
            tel: `tel:${"1 ".repeat(300_000)}x`,
        };
        const started = performance.now();

        // Under `snippet`, where the phone patterns run too.
        maskFreeReport({ snippet: long });

        expect(performance.now() - started).toBeLessThan(3000);
    });

    it("is idempotent, and a text that is not JSON is never passed on as it was", () => {
        const once = maskFreeReportJson(JSON.stringify(fixture()));

        expect(maskFreeReportJson(once)).toBe(once);
        expect(maskFreeReportJson("not json, write to a@b.de")).toBe(`not json, write to ${EMAIL_PLACEHOLDER}`);
    });
});

describe("the stored snapshot of the free check", () => {
    it("holds no e-mail address and no phone number of the report, through the glue and the real save, and keeps the finding, the selectors and the pages", async () => {
        const t = (current = lunoraTest(schema, { shardKey: ROOT }));
        const save = saveOf(SECRET, (args) => t.run((ctx) => ctx.runMutation(publicChecks.save, args)) as never, () => {}, 3000);
        const kept = await save("https://beispiel.de", "de", fixture());

        expect(kept?.token).toBeDefined();

        const [row] = await t.run((ctx) => ctx.db.query("public_check_snapshots").collect());

        expect(row).toBeDefined();
        expect(row!.json).not.toMatch(/@/);
        expect(row!.json).not.toContain("erika.mustermann");
        expect(row!.json).not.toContain("1234568");
        expect(row!.json).not.toContain("+49");
        expect(row!.json).not.toContain("123 45 67");

        const stored = JSON.parse(row!.json) as ReturnType<typeof fixture>;
        const expected = fixture();

        expect(stored.findings[0]!.ruleId).toBe(expected.findings[0]!.ruleId);
        expect(stored.findings[0]!.observation).toBe(expected.findings[0]!.observation);
        expect(stored.findings[0]!.title).toBe(expected.findings[0]!.title);
        expect(stored.findings[0]!.locations.map((entry) => [entry.page, entry.selector])).toEqual(expected.findings[0]!.locations.map((entry) => [entry.page, entry.selector]));
        expect(stored.findings[0]!.locations[0]!.snippet).toContain(EMAIL_PLACEHOLDER);
        expect(stored.findings[0]!.locations[1]!.snippet).toContain(NUMBER_PLACEHOLDER);
    });

    it("masks at the store whoever calls it: a caller that sends the raw JSON gets the same row", async () => {
        const t = (current = lunoraTest(schema, { shardKey: ROOT }));
        const token = await newSnapshotToken(SECRET);

        await t.run((ctx) => ctx.runMutation(publicChecks.save, { json: JSON.stringify({ snippet: "a@b.de" }), locale: "en", origin: "https://beispiel.de", token }));

        expect((await t.run((ctx) => ctx.db.query("public_check_snapshots").collect())).map((row) => JSON.parse(row.json))).toEqual([{ snippet: EMAIL_PLACEHOLDER }]);
    });
});
