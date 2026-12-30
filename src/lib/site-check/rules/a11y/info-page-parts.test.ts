import { describe, expect, it } from "vitest";

import informationPageFacts from "@/lib/site-check/a11y/information-page";
import { missingAccessibilityScan } from "@/lib/site-check/a11y/page";
import { selectPages } from "@/lib/site-check/a11y/select-pages";
import type { InformationPageFacts } from "@/lib/site-check/a11y/types";
import { GOOD_INFORMATION, NO_INFORMATION, ORIGIN, scan, scanned } from "@/lib/site-check/rules/a11y/fixture";
import a11yInfoPageBarriers from "@/lib/site-check/rules/a11y/info-page-barriers";
import a11yInfoPageEnforcement from "@/lib/site-check/rules/a11y/info-page-enforcement";
import a11yInfoPageFeedback from "@/lib/site-check/rules/a11y/info-page-feedback";
import a11yInfoPageRequirements from "@/lib/site-check/rules/a11y/info-page-requirements";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { pageAt, scan as httpScan } from "@/lib/site-check/rules/seo/fixtures";

/** The pages are invented: a statement page with all parts, with some, and with none. */

const URL_OF_PAGE = `${ORIGIN}/barrierefreiheit`;
const RULES = [a11yInfoPageRequirements, a11yInfoPageBarriers, a11yInfoPageFeedback, a11yInfoPageEnforcement];
const NONE = { barriers: false, enforcement: false, feedback: false, requirements: false };

const withInformation = (information: InformationPageFacts) =>
    scan([scanned("/", "start"), scanned("/barrierefreiheit", "accessibility-information")], { information });
const run = (information: InformationPageFacts) => runRules(RULES, withInformation(information));
const reasons = (information: InformationPageFacts) => run(information).map((finding) => [finding.state, finding.values.reason]);

describe("the rules about the parts of the statement", () => {
    it("are silent for a page that has words for every part", () => {
        expect(run(GOOD_INFORMATION)).toStrictEqual([]);
    });

    it("report each part with no word, and only that part, as not found by text search", () => {
        const findings = run({ ...GOOD_INFORMATION, parts: { ...GOOD_INFORMATION.parts!, feedback: false, requirements: false } });

        expect(findings.map(({ ruleId, state, values }) => [ruleId, state, values.url])).toStrictEqual([
            ["a11y-info-page-requirements", "not-found-by-text-search", URL_OF_PAGE],
            ["a11y-info-page-feedback", "not-found-by-text-search", URL_OF_PAGE],
        ]);
    });

    it("report all four for a page with no word for any part, as low, for legal review, and no verdict", () => {
        const findings = run({ ...GOOD_INFORMATION, parts: NONE });

        expect(findings).toHaveLength(4);

        for (const finding of findings) {
            expect(finding).toMatchObject({
                group: "accessibility",
                kind: "heuristic",
                needsLegalReview: true,
                severity: "low",
                state: "not-found-by-text-search",
                stepKey: "a11y-information-page",
            });
        }
    });

    it("say nothing when no information page was found: the missing-page rule speaks", () => {
        expect(run(NO_INFORMATION)).toStrictEqual([]);
    });

    it("are not tested when the page text was not read, with the reason", () => {
        expect(reasons({ ...GOOD_INFORMATION, parts: undefined })).toStrictEqual(Array.from({ length: 4 }, () => ["not-tested", "page-not-read"]));
    });

    it("are not tested when the page was cut at the size limit and the part is not in what was read, but silent for a part that was found", () => {
        const findings = run({ ...GOOD_INFORMATION, parts: { ...GOOD_INFORMATION.parts!, barriers: false }, truncated: true });

        expect(findings.map((finding) => [finding.ruleId, finding.state, finding.values.reason])).toStrictEqual([
            ["a11y-info-page-barriers", "not-tested", "truncated"],
        ]);
        expect(reasons({ ...GOOD_INFORMATION, parts: undefined, truncated: true }).map(([, reason]) => reason)).toStrictEqual([
            "truncated",
            "truncated",
            "truncated",
            "truncated",
        ]);
    });

    it.each(["not-a-page", "not-a-statement", "statement-as-document"] as const)(
        "are not tested with the reason %s, and silent for a part the page has a word for",
        (partsGap) => {
            expect(reasons({ ...GOOD_INFORMATION, parts: NONE, partsGap })).toStrictEqual(Array.from({ length: 4 }, () => ["not-tested", partsGap]));
            expect(reasons({ ...GOOD_INFORMATION, parts: { ...NONE, feedback: true }, partsGap }).map(([, reason]) => reason)).toStrictEqual([
                partsGap,
                partsGap,
                partsGap,
            ]);
        },
    );

    it("are not tested, with the reason of the scan, when the accessibility scan did not run: a finding with no page would read as settled", () => {
        const findings = runRules(RULES, missingAccessibilityScan("browser-unavailable"));

        expect(findings.map((finding) => [finding.ruleId, finding.state, finding.values.reason])).toStrictEqual(
            RULES.map((rule) => [rule.id, "not-tested", "browser-unavailable"]),
        );
    });

    it("name the BFSG for the requirements, the model of public bodies for the other three, and the consumer's routes of the BFSG for the enforcement part", () => {
        const basis = (rule: (typeof RULES)[number]) => rule.basis.map((entry) => `${entry.kind}: ${entry.reference}`);

        expect(basis(a11yInfoPageRequirements)).toStrictEqual(["statute: BFSG § 14 Abs. 1 Nr. 2, Anlage 3 Nr. 1 c)"]);
        expect(basis(a11yInfoPageBarriers)).toStrictEqual(["guidance: BGG § 12b Abs. 2 Nr. 1"]);
        expect(basis(a11yInfoPageFeedback)).toStrictEqual(["guidance: BGG § 12b Abs. 2 Nr. 2"]);
        expect(basis(a11yInfoPageEnforcement)).toStrictEqual(["guidance: BGG § 12b Abs. 2 Nr. 3", "statute: BFSG § 32 Abs. 1", "statute: BFSG § 34 Abs. 1"]);

        for (const rule of [a11yInfoPageBarriers, a11yInfoPageFeedback, a11yInfoPageEnforcement]) {
            expect(rule.messages.de.observation, rule.id).toContain("steht nicht in Anlage 3 BFSG");
            expect(rule.messages.en.observation, rule.id).toContain("not in Annex 3 of the BFSG");
        }

        expect(a11yInfoPageBarriers.messages.de.observation).toContain("ausnahmsweise keine vollständig barrierefreie Gestaltung");
        expect(a11yInfoPageEnforcement.messages.de.observation).toContain("§ 34 BFSG");
    });

    it("say that other pages and documents were not read, in both languages, and do not read as a claim of absence in the title", () => {
        for (const rule of RULES) {
            expect(`${rule.messages.de.observation} ${rule.messages.de.title}`, rule.id).toMatch(
                /Andere Seiten und Dokumente hat die Prüfung nicht gelesen|kein Wort gefunden|kein Wort dafür gefunden|kein Wort für/,
            );
            expect(rule.messages.de.observation, rule.id).toContain("Andere Seiten und Dokumente hat die Prüfung nicht gelesen.");
            expect(rule.messages.en.observation, rule.id).toContain("did not read other pages and documents");
            expect(rule.messages.de.title, rule.id).toContain("Auf der Seite wurde per Textsuche kein Wort");
        }
    });

    it("have a complete catalog and a fix recipe that needs a person", () => {
        for (const rule of RULES) {
            expect(catalogProblems(rule, [{ url: URL_OF_PAGE }]), rule.id).toStrictEqual([]);
            expect(rule.fix?.requiresHumanReview, rule.id).toBe(true);
        }
    });
});

/** The word search itself, on pages that are invented. */
/** What every page of the site carries: the navigation with Kontakt, and a footer with the link to the statement, a mail link and a phone number. */
const HEADER = '<header><nav><a href="/kontakt">Kontakt</a> <a href="/shop">Shop</a></nav></header>';
const FOOTER =
    '<footer><a href="/barrierefreiheit">Barrierefreiheit</a> <a href="mailto:info@example.test">E-Mail</a> Telefon 089 123456 <a href="/datenschutz-erklaerung.pdf">Datenschutzerklärung (PDF)</a></footer>';
/** Enough words about the topic to be read as a statement. */
const PADDING = `Diese Seite informiert über die ${"Barrierefreiheit unserer Website und der Dienstleistung ".repeat(6)}`;
const pageOf = (statement: string) => `${HEADER}<main><h1>Barrierefreiheit</h1><p>${PADDING}</p>${statement}</main>${FOOTER}`;
const factsFor = (holder: ReturnType<typeof pageAt>, extra: ReturnType<typeof pageAt>[] = []) => {
    const http = httpScan([pageAt("/", `${HEADER}<main>x</main>${FOOTER}`), holder, ...extra]);

    return informationPageFacts(http, selectPages(http));
};
const factsOf = (statement: string) => factsFor(pageAt("/barrierefreiheit", pageOf(statement)));
const partsOf = (statement: string) => factsOf(statement).parts;

describe("the words for the parts", () => {
    it("find every part in a complete statement, in German", () => {
        expect(
            partsOf(
                "<p>Die Dienstleistung ist nach WCAG 2.1 Stufe AA geprüft und erfüllt die Barrierefreiheitsanforderungen teilweise.</p><p>Nicht barrierefrei sind die PDF-Dokumente.</p><p>Barrieren melden Sie über das Kontaktformular.</p><p>Bei Beschwerden hilft die Schlichtungsstelle.</p>",
            ),
        ).toStrictEqual({ barriers: true, enforcement: true, feedback: true, requirements: true });
    });

    it("find every part in English", () => {
        expect(
            partsOf(
                "<p>The service conforms to WCAG 2.1 AA in part. Known issues are the PDF files. Get in touch to report a barrier. For a complaint, see the conciliation body.</p>",
            ),
        ).toStrictEqual({ barriers: true, enforcement: true, feedback: true, requirements: true });
    });

    it("find some parts and not the others", () => {
        expect(partsOf("<p>Wir bemühen uns um Barrierefreiheit. Fragen an barriere@example.test.</p>")).toStrictEqual({
            barriers: false,
            enforcement: false,
            feedback: true,
            requirements: false,
        });
    });

    it("find none in a page that only states an intention", () => {
        expect(partsOf("<p>Wir bemühen uns, unsere Website für alle zugänglich zu machen.</p>")).toStrictEqual(NONE);
    });

    it("count the market-surveillance authority as the enforcement part, so that the fix recipe clears the note", () => {
        expect(partsOf("<p>Zuständige Marktüberwachungsbehörde ist die Beispielbehörde.</p>")).toMatchObject({ enforcement: true });
        expect(partsOf("<p>The market surveillance authority is responsible.</p>")).toMatchObject({ enforcement: true });
        expect(partsOf("<p>Anträge nach § 34 BFSG gehen an die Schlichtungsstelle.</p>")).toMatchObject({ enforcement: true });
    });

    it.each([
        ["a mailto link", '<a href="mailto:a11y@example.test">Schreiben</a>'],
        ["a tel link", '<a href="tel:+4989123456">Anrufen</a>'],
        ["a protected mail link", '<a href="/cdn-cgi/l/email-protection#abc">[email protected]</a>'],
        ["the word Kontakt", "<p>Kontakt: Frau Beispiel</p>"],
        ["a phone number word", "<p>Telefon 089 123456</p>"],
        ["a mail address written with (at)", "<p>barriere(at)example.test</p>"],
        ["a mail address written with [at]", "<p>barriere [at] example.test</p>"],
        ["report an accessibility issue", "<p>Please report an accessibility issue to us.</p>"],
        ["report a problem", "<p>Please report a problem.</p>"],
        ["the word Feedback", "<p>Feedback ist willkommen.</p>"],
        ["Tel. with a number", "<p>Tel.: +49 89 123456</p>"],
        ["a hotline", "<p>Hotline 0800 1234567</p>"],
        ["a fax number", "<p>Fax 089 654321</p>"],
        ["a bare phone number", "<p>Rufen Sie 089 123456 an.</p>"],
    ])("find a way to report barriers in %s", (_name, markup) => {
        expect(partsOf(markup)).toMatchObject({ feedback: true });
    });

    it.each([
        "<p>Die Website ist vollständig barrierefrei.</p>",
        "<p>Die Website ist vollständig konform mit WCAG.</p>",
        "<p>The site is fully accessible.</p>",
        "<p>The site is fully compliant.</p>",
        "<p>Die Website ist nicht vollumfänglich barrierefrei.</p>",
        "<p>Es bestehen Mängel bei den Formularen.</p>",
        "<p>Die Website ist non-compliant in einem Punkt.</p>",
        "<p>The site is partially compliant.</p>",
        "<p>Uns sind keine Barrieren bekannt.</p>",
        "<p>Es sind keine weiteren Einschränkungen bekannt.</p>",
        "<p>No known barriers.</p>",
    ])("count %s as saying something about barriers, so a full claim and a known gap are both silent", (markup) => {
        expect(partsOf(markup)).toMatchObject({ barriers: true });
    });

    it.each([
        "<p>Wir folgen der BITV 2.0.</p>",
        "<p>Die EN 301 549 ist die Grundlage.</p>",
        "<p>Die EN301549 gilt.</p>",
        "<p>Web Content Accessibility Guidelines 2.1</p>",
        "<p>Die Anforderungen sind erfüllt.</p>",
    ])("count %s as a description of the requirements", (markup) => {
        expect(partsOf(markup)).toMatchObject({ requirements: true });
    });

    it("do not take the log-in link of a footer for a way to report barriers, or the word barrierefrei for a barrier", () => {
        expect(partsOf("<a href='/login'>Anmelden</a>")).toMatchObject({ barriers: false, feedback: false });
    });
});

describe("a holder that cannot be read as a statement", () => {
    it("is not tested for a PDF that a footer link calls Barrierefreiheit", () => {
        const pdf = pageAt("/barrierefreiheit", "%PDF-1.7 binary Barrierefreiheit Kontakt", { headers: { "content-type": "application/pdf" } });

        const facts = factsFor(pdf);

        expect(facts).toMatchObject({ kind: "own-page", partsGap: "not-a-page" });
        expect(facts.parts).toBeUndefined();
    });

    it("is not tested for a page that a script builds", () => {
        expect(factsFor(pageAt("/barrierefreiheit", '<html><body><div id="app"></div><script src="/app.js"></script></body></html>'))).toMatchObject({
            partsGap: "not-a-statement",
        });
    });

    it("is not tested for a short page that links to the statement as a PDF", () => {
        expect(
            factsFor(pageAt("/barrierefreiheit", '<main><h1>Barrierefreiheit</h1><p>Unsere Erklärung: <a href="/erklaerung.pdf">hier (PDF)</a></p></main>')),
        ).toMatchObject({ partsGap: "not-a-statement" });
    });

    it("is not tested for a page with a link in its main content to a document about accessibility, by its text or by its address", () => {
        expect(factsOf('<p><a href="/downloads/bericht.pdf">Barrierefreiheitsbericht</a></p>').partsGap).toBe("statement-as-document");
        expect(factsOf('<p><a href="/downloads/erklaerung-barrierefreiheit.pdf">Erklärung (PDF)</a></p>').partsGap).toBe("statement-as-document");
        expect(factsOf('<p><a href="/files/accessibility-statement.docx">Download</a></p>').partsGap).toBe("statement-as-document");
    });

    it("is not taken for a statement in a document by a link to another kind of document, in the main content or in the footer", () => {
        expect(
            factsOf(
                '<p><a href="/datenschutzerklaerung.pdf">Datenschutzerklärung</a> <a href="/EU-Konformitaetserklaerung.pdf">EU-Konformitätserklärung</a></p>',
            ).partsGap,
        ).toBeUndefined();
        // The footer of every page of the fixture links to a PDF of the privacy notice, and one that is about accessibility is not counted there either: furniture is not read.
        expect(
            factsFor(
                pageAt(
                    "/barrierefreiheit",
                    `${HEADER}<main><h1>Barrierefreiheit</h1><p>${PADDING}</p></main><footer><a href="/ba.pdf">Barrierefreiheitserklärung (PDF)</a></footer>`,
                ),
            ).partsGap,
        ).toBeUndefined();
    });

    it("is not tested for a marketing page that is not about its own accessibility, and for a page that is too short", () => {
        const marketing = `<main><h1>Unsere Leistungen</h1><p>${"Wir bauen Websites und Shops für kleine Unternehmen mit Sorgfalt und Erfahrung. ".repeat(8)}Kontaktieren Sie uns!</p></main>`;

        expect(factsFor(pageAt("/barrierefreiheit", marketing))).toMatchObject({ partsGap: "not-a-statement" });
        expect(factsFor(pageAt("/barrierefreiheit", "<main><h1>Barrierefreiheit</h1><p>Wir bemühen uns.</p></main>"))).toMatchObject({
            partsGap: "not-a-statement",
        });
    });

    it("is not taken for a statement by the footer link to it: a long marketing page with the usual navigation and footer gets no notes of the parts, and its footer mail and phone clear nothing", () => {
        const marketing = `${HEADER}<main><h1>Unsere Möbel</h1><p>${"Wir bauen Möbel aus Holz für Küche und Bad mit Sorgfalt und Erfahrung. ".repeat(8)}</p></main>${FOOTER}`;

        expect(factsFor(pageAt("/barrierefreiheit", marketing))).toMatchObject({ partsGap: "not-a-statement" });
    });

    it("is read as a statement when its heading or title is about accessibility, also when the heading is in a header", () => {
        const text = "Wir bauen Möbel aus Holz für Küche und Bad mit Sorgfalt und Erfahrung. ".repeat(8);

        expect(factsFor(pageAt("/barrierefreiheit", `<header><h1>Barrierefreiheit</h1></header><main><p>${text}</p></main>`)).partsGap).toBeUndefined();
        expect(
            factsFor(
                pageAt("/barrierefreiheit", `<html><head><title>Erklärung zur Barrierefreiheit</title></head><body><main><p>${text}</p></main></body></html>`),
            ).partsGap,
        ).toBeUndefined();
    });

    it("does not count the navigation or the footer for a part: a nav Kontakt, a footer mailto and a footer phone do not clear the note, so a statement with its only contact there is asked", () => {
        expect(partsOf("<p>Wir bemühen uns.</p>")).toMatchObject({ feedback: false });
    });

    it("is read as a statement when it has enough text about the topic and no document link", () => {
        expect(factsOf("<p>Text.</p>").partsGap).toBeUndefined();
        expect(factsOf('<p><a href="/logo.pdf">Logo</a></p>').partsGap).toBeUndefined();
    });
});

describe("the word search over a hostile page", () => {
    it("reads a long run of word characters without an @ in linear time", () => {
        const started = performance.now();
        const parts = factsFor(pageAt("/barrierefreiheit", `<main><h1>Barrierefreiheit</h1><p>${"a".repeat(300_000)}</p></main>`)).parts;

        expect(parts).toStrictEqual(NONE);
        expect(performance.now() - started).toBeLessThan(2000);
    });
});
