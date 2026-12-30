import { describe, expect, it } from "vitest";

import { buildDraft, DRAFT_LABEL, escapeHtml, germanDay, plainTitle, toHtml, toHtmlDocument, toText } from "../../lunora/lib/statement-draft";
import type { StatementInput } from "../../lunora/lib/statement-draft";

/** The draft's text: what Anlage 3 asks for is there or is a placeholder, the label is in every export, nothing is claimed. */

const DAY = 24 * 3_600_000;
const NOW = Date.parse("2026-12-05T10:00:00Z");

const input = (overrides: Partial<StatementInput> = {}): StatementInput => ({
    answers: { contact: "barrieren@kunde.example.de", date: "2026-12-04", description: "Wir buchen Termine für eine Physiotherapiepraxis online.", serviceName: "Praxis Kunde" },
    barriers: ["Schaltflächen ohne Namen (WCAG 4.1.2)", "Bilder ohne Alternativtext (WCAG 1.1.1)"],
    gaps: { documents: false, incomplete: false },
    ignored: 0,
    review: 0,
    manual: [
        { criterion: "2.4.3", result: "pass", testedAt: NOW - 30 * DAY },
        { criterion: "1.4.10", result: "pass", testedAt: NOW - 400 * DAY },
        { criterion: "2.1.2", result: "fail", testedAt: NOW - 10 * DAY },
        { criterion: "2.5.4", result: "not-applicable", testedAt: NOW - 10 * DAY },
    ],
    now: NOW,
    pagesChecked: 12,
    rulesVersion: 7,
    scannedOn: "2026-12-03",
    ...overrides,
});

const exports = (draft: ReturnType<typeof buildDraft>) => ({ document: toHtmlDocument(draft), html: toHtml(draft), text: toText(draft) });

describe("the draft", () => {
    it("matches its snapshot for a fixture check", () => {
        expect(toText(buildDraft(input()))).toMatchSnapshot();
    });

    it("answers every item of Anlage 3 Nr. 1, with the owner's text or a placeholder", () => {
        for (const answers of [input().answers, { contact: "", date: "", description: "", serviceName: "" }]) {
            const draft = buildDraft(input({ answers }));

            for (const basis of ["Anlage 3 Nr. 1 a)", "Anlage 3 Nr. 1 b)", "Anlage 3 Nr. 1 c)", "Anlage 3 Nr. 1 d)"] as const) {
                const sections = draft.sections.filter((section) => section.basis === basis);

                expect(sections.length, basis).toBeGreaterThan(0);
            }
        }

        const empty = buildDraft(input({ answers: { contact: "", date: "", description: "", serviceName: "" } }));
        const placeholders = empty.sections.flatMap((section) => section.blocks.flatMap((block) => (block.kind === "paragraph" ? block.segments : block.items.flat()))).filter((segment) => segment.placeholder);

        // The description, the contact, the date, the process (b) and the authority (d) are the owner's to give.
        expect(placeholders.length).toBeGreaterThanOrEqual(5);
        expect(placeholders.every((segment) => segment.text.startsWith("[") && segment.text.endsWith("]"))).toBe(true);
        expect(toText(empty)).toContain("[Trage hier die zuständige Marktüberwachungsbehörde ein.");
        expect(toText(empty)).toContain("[Beschreibe die Dienstleistung in allgemeinen Worten.]");
    });

    it("names the barriers in German when the check was made for an English-language site", () => {
        const english = buildDraft(input({ barriers: ["Buttons without a name (WCAG 4.1.2)", "Images without alternative text (WCAG 1.1.1)", "Accessibility barrier (WCAG 2.4.4)"] }));
        const german = toText(buildDraft(input({ barriers: ["Schaltflächen ohne Namen (WCAG 4.1.2)", "Bilder ohne Alternativtext (WCAG 1.1.1)", "Hürde für die Barrierefreiheit (WCAG 2.4.4)"] })));
        const text = toText(english);

        expect(text).toContain("Schaltflächen ohne Namen (WCAG 4.1.2)");
        expect(text).toContain("Bilder ohne Alternativtext (WCAG 1.1.1)");
        expect(text).toContain("Hürde für die Barrierefreiheit (WCAG 2.4.4)");
        expect(text).not.toMatch(/without|Buttons|Accessibility barrier/);
        expect(text).toBe(german);
    });

    it("carries the draft label first in the text, the fragment and the file", () => {
        const { document, html, text } = exports(buildDraft(input()));

        expect(DRAFT_LABEL).toBe("Entwurf. Lanthari erstellt diesen Text aus den Prüfergebnissen; er ist keine Rechtsberatung. Prüfe und ergänze ihn, bevor du ihn veröffentlichst.");
        expect(text.startsWith(DRAFT_LABEL)).toBe(true);
        expect(html.startsWith(`<p><strong>${DRAFT_LABEL}</strong></p>`)).toBe(true);
        expect(document).toContain(`<p><strong>${DRAFT_LABEL}</strong></p>`);
        expect(document).toContain("<title>Entwurf:");
        expect(document.startsWith("<!doctype html>")).toBe(true);
    });

    it("never says that the service conforms", () => {
        const text = toText(buildDraft(input({ barriers: [], manual: [] })));

        for (const claim of [/entspricht/i, /konform/i, /vollständig barrierefrei/i, /erfüllt (alle|die Anforderungen)(?! sind)/i, /ist barrierefrei/i]) {
            expect(text, String(claim)).not.toMatch(claim);
        }

        // With no observation the text says that this proves nothing.
        expect(text).toContain("Das ist kein Nachweis, dass die Anforderungen erfüllt sind.");
    });

    it("lists a manual pass as passed only while it is current, and a failure as a barrier even when it is due", () => {
        const text = toText(buildDraft(input()));
        const passed = text.slice(text.indexOf("Von Hand geprüft, ohne Beanstandung:"), text.indexOf("Als nicht zutreffend"));

        expect(passed).toContain("2.4.3 Die Fokusreihenfolge ist sinnvoll");
        // 1.4.10 was tested 400 days ago: due, so not a current pass.
        expect(passed).not.toContain("1.4.10");
        expect(text).toContain("1 Ergebnis ist älter als zwölf Monate");

        const stale = toText(buildDraft(input({ manual: [{ criterion: "2.1.2", result: "fail", testedAt: NOW - 500 * DAY }] })));

        expect(stale).toContain("2.1.2 Der Fokus bleibt nirgends hängen (von Hand geprüft)");
        expect(text).toContain("2.1.2 Der Fokus bleibt nirgends hängen (von Hand geprüft)");
        expect(text).toContain("2.5.4 Schütteln und Kippen haben eine Alternative");
    });

    it("does not report a clean check when the check could not test accessibility, and names the gaps", () => {
        const gaps = { documents: true, incomplete: true };
        const none = toText(buildDraft(input({ barriers: [], gaps, manual: [] })));

        expect(none).not.toContain("Sie hat keine offenen Beobachtungen zur Barrierefreiheit gemeldet");
        expect(none).not.toContain("Das ist kein Nachweis");
        expect(none).toContain("Nicht alle Prüfungen auf Barrierefreiheit konnten durchgeführt werden");
        expect(none).toContain("Die geprüften Seiten haben keine offenen Barrieren ergeben. Ein Teil der Prüfungen konnte nicht durchgeführt werden");
        expect(none).toContain("konnten eine Prüfung auf Barrierefreiheit oder eine Seite nicht durchgeführt werden");
        expect(none).toContain("Verlinkte Dokumente, zum Beispiel PDF-Dateien, wurden nicht auf Barrierefreiheit geprüft.");
        expect(toText(buildDraft(input({ gaps: { documents: false, incomplete: false } })))).not.toContain("konnten eine Prüfung auf Barrierefreiheit");
    });

    it("does not call a check clean while observations of the automatic check wait for a person", () => {
        const text = toText(buildDraft(input({ barriers: [], manual: [], review: 2 })));
        const single = toText(buildDraft(input({ barriers: [], manual: [], review: 1 })));

        expect(text).not.toContain("Sie hat keine offenen Beobachtungen zur Barrierefreiheit gemeldet");
        expect(text).not.toContain("keine offenen Barrieren ergeben");
        expect(text).toContain("Ihre offenen Beobachtungen stehen unter „Bekannte Barrieren“.");
        expect(text).toContain("2 Hinweise der automatischen Prüfung müssen von Hand geprüft werden. [Prüfe sie und nimm auf, was sich als Barriere bestätigt.]");
        expect(single).toContain("1 Hinweis der automatischen Prüfung muss von Hand geprüft werden.");
        // With nothing named as a barrier, there is no list of them.
        expect(text).not.toContain("Folgende Barrieren sind bekannt:");
    });

    it("starts the section on how the service meets the requirements with a placeholder for the owner (Anlage 3 Nr. 1 c)", () => {
        const section = buildDraft(input()).sections.find((entry) => entry.id === "checked");
        const first = section?.blocks[0];

        expect(first?.kind === "paragraph" && first.segments.every((segment) => segment.placeholder === true)).toBe(true);
        expect(toText(buildDraft(input()))).toContain("[Beschreibe, wie die Dienstleistung die Anforderungen erfüllt: Bedienung per Tastatur, Screenreader, Alternativen für Bilder und Medien");
    });

    it("quotes the law only as far as it goes", () => {
        const text = toText(buildDraft(input()));

        expect(text).toContain("§ 3 Abs. 3 BFSG nimmt Kleinstunternehmen, die Dienstleistungen anbieten, von § 3 Abs. 1 aus");
        expect(text).toContain("§ 1 Abs. 4 BFSG nimmt bestimmte Inhalte aus, zum Beispiel Online-Karten, Inhalte von Dritten, Archive");
        expect(text).not.toContain("sind ausgenommen (§ 3");
    });

    it("says what the owner stated about the BFSG, and for a \"nein\" asks for the reason in a placeholder", () => {
        const segmentsOf = (scope: StatementInput["scope"]) => {
            const draft = buildDraft(input({ scope }));
            const list = draft.sections.find((entry) => entry.id === "not-checked")?.blocks.find((block) => block.kind === "list");

            return list?.kind === "list" ? list.items : [];
        };
        const lineOf = (scope: StatementInput["scope"]) => segmentsOf(scope).find((item) => item.some((segment) => segment.text.includes("BFSG") && !segment.text.includes("§ 1 Abs. 4") && !segment.text.includes("§ 16")));

        // Not answered: the old prompt to check it, nothing stated.
        expect(toText(buildDraft(input({ scope: "unknown" })))).toBe(toText(buildDraft(input())));
        expect(lineOf("unknown")?.every((segment) => segment.placeholder === true)).toBe(true);

        // Yes: the answer, with no placeholder.
        expect(lineOf("applies")).toEqual([{ text: "Der Betreiber hat angegeben, dass das BFSG für diese Website gilt (§ 1 Abs. 3 BFSG)." }]);
        expect(toText(buildDraft(input({ scope: "applies" })))).not.toContain("Kleinstunternehmen, die Dienstleistungen anbieten, von § 3 Abs. 1 aus");

        for (const [scope, reason, citation] of [
            ["micro-enterprise", "Der Betreiber hat angegeben, dass er ein Kleinstunternehmen ist", "§ 3 Abs. 1 BFSG deshalb nach § 3 Abs. 3 BFSG nicht für ihn gilt"],
            ["no-consumer-service", "Der Betreiber hat angegeben, dass das BFSG für diese Website nicht gilt", "§ 1 Abs. 3 BFSG"],
        ] as const) {
            const line = lineOf(scope);

            expect(line?.[0]?.placeholder, scope).toBeUndefined();
            expect(line?.[0]?.text, scope).toContain(reason);
            expect(line?.[0]?.text, scope).toContain(citation);
            expect(line?.[1]?.placeholder, scope).toBe(true);
            expect(line?.[1]?.text, scope).toContain("Nenne den Grund");
            // The statement carries the draft label and states no conclusion of its own.
            expect(toText(buildDraft(input({ scope })))).not.toContain("Die Pflicht entfällt");
        }
    });

    it("names what was not checked: manual criteria without a result, the page sample, and the owner's decisions", () => {
        const text = toText(buildDraft(input({ ignored: 2 })));

        expect(text).toContain("Von den 44 Erfolgskriterien, die nicht oder nur zum Teil automatisch geprüft werden, haben 40 noch kein Ergebnis");
        expect(text).toContain("12 Seiten gelesen, nicht die ganze Website");
        expect(text).toContain("§ 16 BFSG");
        expect(text).toContain("§ 17 BFSG");
        expect(text).toContain("§ 1 Abs. 4 BFSG");
        expect(text).toContain("2 Beobachtungen sind als ignoriert markiert");
    });

    it("leaves out what stood in code spans of a finding's title, and the title of a duplicate", () => {
        expect(plainTitle("Schaltfläche `<button class=\"x\">` ohne Namen (WCAG 4.1.2)")).toBe("Schaltfläche ohne Namen (WCAG 4.1.2)");

        const draft = buildDraft(input({ barriers: ["Link `a[href=\"/geheim\"]` ohne Namen", "Link `b` ohne Namen", "`nur Code`"] }));
        const everything = Object.values(exports(draft)).join("\n");

        expect(everything).not.toContain("geheim");
        expect(everything).not.toContain("nur Code");
        // Both links read the same once their code spans are gone: one line, not two.
        expect(toText(draft).match(/^- Link ohne Namen$/gm)).toHaveLength(1);
    });

    it("escapes everything the owner typed and every title in the HTML", () => {
        const draft = buildDraft(
            input({
                answers: { contact: "a&b@x.de", date: "", description: "<img src=x onerror=alert(1)>", serviceName: "<script>alert(1)</script>" },
                barriers: ["<b>fett</b> & \"zitiert\""],
            }),
        );
        const { document, html } = exports(draft);

        for (const out of [html, document]) {
            expect(out).not.toContain("<script>alert");
            expect(out).not.toContain("<img src=x");
            expect(out).not.toContain("<b>fett");
            expect(out).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
            expect(out).toContain("a&amp;b@x.de");
            expect(out).toContain("&quot;zitiert&quot;");
        }

        expect(escapeHtml(`<'">&`)).toBe("&lt;&#39;&quot;&gt;&amp;");
    });

    it("shows placeholders as marks in the HTML and in brackets in the text", () => {
        const draft = buildDraft(input({ answers: { contact: "", date: "", description: "", serviceName: "" } }));

        expect(toHtml(draft)).toContain("<mark>[Datum]</mark>");
        expect(toText(draft)).toContain("Stand: [Datum]");
        expect(germanDay("2026-12-04")).toBe("04.12.2026");
        expect(germanDay("gestern")).toBe("gestern");
    });
});
