/**
 * The draft of the accessibility information a service provider has to publish (BFSG § 14 Abs. 1 Nr. 2 with Anlage 3), built
 * from the latest check, the manual results and the owner's answers. Plain functions with no imports besides the manual
 * lists, so the screen and the tests can take them.
 *
 * Every sentence is written here, none comes from a model. The draft never says that the service conforms: it states what was
 * checked, what was found and what was not checked, and where the owner has to decide it leaves a visible placeholder in
 * brackets. It is not stored; only the owner's answers are.
 *
 * What Anlage 3 Nr. 1 asks for, and where the draft answers it:
 *   a) a general description of the service            → "Beschreibung der Dienstleistung"
 *   b) what is needed to understand how it is provided → "Ablauf der Dienstleistung" (always a placeholder: the check cannot know)
 *   c) how the service meets the requirements          → "So wird die Barrierefreiheit geprüft", "Bekannte Barrieren", "Was nicht geprüft wurde"
 *   d) the competent market surveillance authority     → "Zuständige Marktüberwachungsbehörde" (a placeholder: it is set by state law)
 * The contact for barriers is not an Anlage 3 item; it is the draft's own addition.
 */
import { germanTitle } from "./axe-topics.js";
import type { BfsgScope } from "./bfsg-scope.js";
import type { ManualRow } from "./manual-checks.js";
import { isDue } from "./manual-checks.js";
import { MANUAL_CRITERIA } from "./manual-criteria.js";

/** At the top of the draft and of every export (plan 022). */
export const DRAFT_LABEL = "Entwurf. Lanthari erstellt diesen Text aus den Prüfergebnissen; er ist keine Rechtsberatung. Prüfe und ergänze ihn, bevor du ihn veröffentlichst.";

export interface StatementAnswers {
    /** The contact for barriers: an address, a phone number or a form. */
    contact: string;
    /** `JJJJ-MM-TT`, or empty. */
    date: string;
    /** The service in general terms. */
    description: string;
    serviceName: string;
}

export interface StatementInput {
    answers: StatementAnswers;
    /** Titles of the open accessibility findings of the latest check, as the report words them. */
    barriers: readonly string[];
    /** Open accessibility findings that are not failures of a criterion: results that need a person to look (colour contrast, say) and best practice. */
    review: number;
    /** The check could not test an accessibility rule or a page, or left a linked document untouched. The report names the reasons. */
    gaps: { documents: boolean; incomplete: boolean };
    /** Open accessibility findings the owner marked as ignored: not named, but pointed out to the owner. */
    ignored: number;
    manual: readonly ManualRow[];
    now: number;
    pagesChecked: number;
    rulesVersion: number;
    /** The owner's answer on whether the BFSG applies (the site's setting); missing is "weiß nicht". */
    scope?: BfsgScope;
    /** `JJJJ-MM-TT`, the day of the check. */
    scannedOn: string;
}

/** A piece of text; a placeholder is one the owner has to replace or remove, and is shown in brackets. */
export interface Segment {
    placeholder?: true;
    text: string;
}

export type Block = { items: Segment[][]; kind: "list" } | { kind: "paragraph"; segments: Segment[] };

export interface Section {
    blocks: Block[];
    /** The Anlage 3 item the section answers, for the screen and the tests; never part of an export. */
    basis?: "Anlage 3 Nr. 1 a)" | "Anlage 3 Nr. 1 b)" | "Anlage 3 Nr. 1 c)" | "Anlage 3 Nr. 1 d)";
    id: string;
    title: string;
}

export interface StatementDraft {
    label: string;
    sections: Section[];
    title: Segment[];
}

const text = (value: string): Segment => ({ text: value });
const placeholder = (value: string): Segment => ({ placeholder: true, text: `[${value}]` });
const paragraph = (...segments: Segment[]): Block => ({ kind: "paragraph", segments });

/** The owner's text, or a placeholder naming what to write when it is empty. */
const answer = (value: string, missing: string): Segment => (value.trim() === "" ? placeholder(missing) : text(value.trim()));

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `JJJJ-MM-TT` as `TT.MM.JJJJ`; anything else as it came. */
export const germanDay = (value: string): string => {
    const match = ISO_DAY.exec(value);

    return match ? `${match[3]}.${match[2]}.${match[1]}` : value;
};

/** A finding's title as plain text: whatever stood in code spans (a selector, a snippet) is left out. The draft turns it into German itself, see `germanTitle`. */
export const plainTitle = (title: string): string => title.replaceAll(/`[^`]*`/g, "").replaceAll(/\s+/g, " ").trim().slice(0, 200);

const titleOf = (id: string): string => MANUAL_CRITERIA.find((entry) => entry.id === id)?.de.title ?? id;

const criterionLine = (id: string): Segment[] => [text(`${id} ${titleOf(id)}`)];

/** The results of criteria in the list only, current ones (not older than twelve months) apart from due ones. */
const manualState = (rows: readonly ManualRow[], now: number) => {
    const known = new Set(MANUAL_CRITERIA.map((entry) => entry.id));
    const own = rows.filter((row) => known.has(row.criterion));
    const order = (a: ManualRow, b: ManualRow): number => MANUAL_CRITERIA.findIndex((entry) => entry.id === a.criterion) - MANUAL_CRITERIA.findIndex((entry) => entry.id === b.criterion);
    const sorted = (list: ManualRow[]): string[] => list.toSorted(order).map((row) => row.criterion);
    const current = own.filter((row) => !isDue(row.testedAt, now));

    return {
        due: own.filter((row) => isDue(row.testedAt, now)).length,
        failed: sorted(own.filter((row) => row.result === "fail")),
        notApplicable: sorted(current.filter((row) => row.result === "not-applicable")),
        passed: sorted(current.filter((row) => row.result === "pass")),
        untested: MANUAL_CRITERIA.length - own.length,
    };
};

/** What the draft says of whether the BFSG applies: the owner's own answer, and where it is "nein" a placeholder for the reason. The draft states no conclusion of its own. */
const scopeLine = (scope: BfsgScope): Segment[] => {
    switch (scope) {
        case "applies": {
            return [text("Der Betreiber hat angegeben, dass das BFSG für diese Website gilt (§ 1 Abs. 3 BFSG).")];
        }
        case "micro-enterprise": {
            return [
                text("Der Betreiber hat angegeben, dass er ein Kleinstunternehmen ist, das Dienstleistungen anbietet, und dass § 3 Abs. 1 BFSG deshalb nach § 3 Abs. 3 BFSG nicht für ihn gilt. "),
                placeholder("Nenne den Grund: die Zahl der Beschäftigten und den Jahresumsatz oder die Jahresbilanzsumme (§ 2 Nr. 17 BFSG). Was das für diese Informationen bedeutet, musst du selbst klären. Willst du das nicht veröffentlichen, streiche diesen Hinweis."),
            ];
        }
        case "no-consumer-service": {
            return [
                text("Der Betreiber hat angegeben, dass das BFSG für diese Website nicht gilt, weil er keine Dienstleistung für Verbraucher anbietet (§ 1 Abs. 3 BFSG). "),
                placeholder("Nenne den Grund: wer die Kunden sind und warum das Angebot sich nicht an Verbraucher richtet (§ 2 Nr. 16 BFSG). Was das für diese Informationen bedeutet, musst du selbst klären. Willst du das nicht veröffentlichen, streiche diesen Hinweis."),
            ];
        }
        default: {
            return [
                placeholder(
                    "Prüfe, ob die Pflicht für dich gilt: § 3 Abs. 3 BFSG nimmt Kleinstunternehmen, die Dienstleistungen anbieten, von § 3 Abs. 1 aus (Kleinstunternehmen: § 2 Nr. 17 BFSG). Was das für diese Informationen bedeutet, musst du selbst klären. Trifft es nicht zu, streiche diesen Hinweis.",
                ),
            ];
        }
    }
};

export const buildDraft = (input: StatementInput): StatementDraft => {
    const { answers } = input;
    const manual = manualState(input.manual, input.now);
    const barriers = [...new Set(input.barriers.map((entry) => germanTitle(plainTitle(entry))).filter((entry) => entry !== ""))];

    const hasOpen = barriers.length > 0 || input.review > 0;
    const checked: Block[] = [
        paragraph(placeholder("Beschreibe, wie die Dienstleistung die Anforderungen erfüllt: Bedienung per Tastatur, Screenreader, Alternativen für Bilder und Medien, verständliche Fehlermeldungen und alles, was du dafür getan hast.")),
        paragraph(
            text("Die Prüfung der Website orientiert sich an den Erfolgskriterien der WCAG 2.2 der Stufen A und AA und an der europäischen Norm EN 301 549. "),
            placeholder("Prüfe, ob du diesen Maßstab so nennen willst: Das Gesetz nennt keine Norm, die Bundesfachstelle Barrierefreiheit nennt die EN 301 549 und die WCAG als Orientierung."),
        ),
        paragraph(
            text(
                `Am ${germanDay(input.scannedOn)} wurde die Website automatisch geprüft: ${input.pagesChecked} ${input.pagesChecked === 1 ? "Seite" : "Seiten"} gelesen, Regelwerk Version ${input.rulesVersion}. Eine automatische Prüfung deckt nur einen Teil der Erfolgskriterien ab. ${hasOpen ? "Ihre offenen Beobachtungen stehen unter „Bekannte Barrieren“." : input.gaps.incomplete ? "Nicht alle Prüfungen auf Barrierefreiheit konnten durchgeführt werden; was sie gemeldet hat, gilt nur für das, was geprüft wurde." : "Sie hat keine offenen Beobachtungen zur Barrierefreiheit gemeldet. Das ist kein Nachweis, dass die Anforderungen erfüllt sind."}`,
            ),
        ),
    ];

    if (manual.passed.length > 0) {
        checked.push(paragraph(text("Von Hand geprüft, ohne Beanstandung:")), { items: manual.passed.map((id) => criterionLine(id)), kind: "list" });
    } else {
        checked.push(paragraph(text("Von Hand wurde bisher kein Kriterium ohne Beanstandung geprüft.")));
    }

    if (manual.notApplicable.length > 0) {
        checked.push(paragraph(text("Als nicht zutreffend eingestuft, weil es die Inhalte oder Funktionen nicht gibt:")), { items: manual.notApplicable.map((id) => criterionLine(id)), kind: "list" });
    }

    const barrierBlocks: Block[] = [];

    if (!hasOpen && manual.failed.length === 0) {
        barrierBlocks.push(
            paragraph(text(input.gaps.incomplete ? "Die geprüften Seiten haben keine offenen Barrieren ergeben. Ein Teil der Prüfungen konnte nicht durchgeführt werden (siehe „Was nicht geprüft wurde“)." : "Die bisherigen Prüfungen haben keine offenen Barrieren ergeben. Das gilt nur für das, was geprüft wurde.")),
        );
    } else {
        const known = [...barriers.map((entry) => [text(entry)]), ...manual.failed.map((id) => [text(`${id} ${titleOf(id)} (von Hand geprüft)`)])];

        if (known.length > 0) {
            barrierBlocks.push(paragraph(text("Folgende Barrieren sind bekannt:")), { items: known, kind: "list" });
        }
    }

    if (input.review > 0) {
        barrierBlocks.push(
            paragraph(
                text(`${input.review} ${input.review === 1 ? "Hinweis der automatischen Prüfung muss" : "Hinweise der automatischen Prüfung müssen"} von Hand geprüft werden. `),
                placeholder("Prüfe sie und nimm auf, was sich als Barriere bestätigt."),
            ),
        );
    }

    if (input.ignored > 0) {
        barrierBlocks.push(
            paragraph(placeholder(`${input.ignored} ${input.ignored === 1 ? "Beobachtung ist" : "Beobachtungen sind"} als ignoriert markiert und hier nicht genannt. Prüfe, ob sie hierher gehören.`)),
        );
    }

    const notChecked: Block[] = [
        {
            items: [
                [text(`Von den ${MANUAL_CRITERIA.length} Erfolgskriterien, die nicht oder nur zum Teil automatisch geprüft werden, haben ${manual.untested} noch kein Ergebnis einer Prüfung von Hand${manual.due > 0 ? `; ${manual.due} ${manual.due === 1 ? "Ergebnis ist" : "Ergebnisse sind"} älter als zwölf Monate` : ""}.`)],
                [text(`Die automatische Prüfung hat ${input.pagesChecked} ${input.pagesChecked === 1 ? "Seite" : "Seiten"} gelesen, nicht die ganze Website.`)],
                ...(input.gaps.incomplete ? [[text("Bei der letzten automatischen Prüfung konnten eine Prüfung auf Barrierefreiheit oder eine Seite nicht durchgeführt werden. Der Prüfbericht nennt die Gründe.")]] : []),
                ...(input.gaps.documents ? [[text("Verlinkte Dokumente, zum Beispiel PDF-Dateien, wurden nicht auf Barrierefreiheit geprüft.")]] : []),
                [
                    placeholder(
                        "Nenne, was dieser Text nicht erfasst. § 1 Abs. 4 BFSG nimmt bestimmte Inhalte aus, zum Beispiel Online-Karten, Inhalte von Dritten, Archive sowie aufgezeichnete Medien und Büro-Dateien, die vor dem 28. Juni 2025 veröffentlicht wurden. Weitere Beispiele aus deiner Website: mobile Apps, PDF-Dokumente.",
                    ),
                ],
                [
                    placeholder(
                        "Berufst du dich auf eine grundlegende Veränderung der Dienstleistung (§ 16 BFSG) oder eine unverhältnismäßige Belastung (§ 17 BFSG), nenne das hier und beachte die Pflichten daraus. Sonst streiche diesen Hinweis.",
                    ),
                ],
                scopeLine(input.scope ?? "unknown"),
            ],
            kind: "list",
        },
    ];

    return {
        label: DRAFT_LABEL,
        sections: [
            {
                basis: "Anlage 3 Nr. 1 a)",
                blocks: [paragraph(answer(answers.description, "Beschreibe die Dienstleistung in allgemeinen Worten."))],
                id: "description",
                title: "Beschreibung der Dienstleistung",
            },
            {
                basis: "Anlage 3 Nr. 1 b)",
                blocks: [
                    paragraph(placeholder("Beschreibe, was man zum Verständnis der Durchführung der Dienstleistung wissen muss, zum Beispiel den Ablauf einer Bestellung oder Buchung. Trifft das nicht zu, streiche diesen Abschnitt.")),
                ],
                id: "procedure",
                title: "Ablauf der Dienstleistung",
            },
            { basis: "Anlage 3 Nr. 1 c)", blocks: checked, id: "checked", title: "So wird die Barrierefreiheit geprüft" },
            { basis: "Anlage 3 Nr. 1 c)", blocks: barrierBlocks, id: "barriers", title: "Bekannte Barrieren" },
            { basis: "Anlage 3 Nr. 1 c)", blocks: notChecked, id: "not-checked", title: "Was nicht geprüft wurde" },
            {
                blocks: [paragraph(text("Barrieren auf dieser Website melden: "), answer(answers.contact, "Trage hier einen Kontakt ein: Adresse, E-Mail, Telefonnummer oder Formular.")), paragraph(text("Stand: "), answer(germanDay(answers.date), "Datum"))],
                id: "contact",
                title: "Kontakt bei Barrieren",
            },
            {
                basis: "Anlage 3 Nr. 1 d)",
                blocks: [paragraph(placeholder("Trage hier die zuständige Marktüberwachungsbehörde ein. Welche das ist, regelt das Landesrecht deines Bundeslandes (§ 2 Nr. 22 BFSG)."))],
                id: "authority",
                title: "Zuständige Marktüberwachungsbehörde",
            },
        ],
        title: [text("Informationen zur Barrierefreiheit: "), answer(answers.serviceName, "Name der Dienstleistung")],
    };
};

const joined = (segments: readonly Segment[]): string => segments.map((segment) => segment.text).join("");

/** The draft as plain text. The label comes first. */
export const toText = (draft: StatementDraft): string => {
    const parts = [draft.label, joined(draft.title)];

    for (const section of draft.sections) {
        parts.push(section.title);

        for (const block of section.blocks) {
            parts.push(block.kind === "paragraph" ? joined(block.segments) : block.items.map((item) => `- ${joined(item)}`).join("\n"));
        }
    }

    return `${parts.join("\n\n")}\n`;
};

const ESCAPES: Readonly<Record<string, string>> = { '"': "&quot;", "&": "&amp;", "'": "&#39;", "<": "&lt;", ">": "&gt;" };

/** Everything that goes into the HTML goes through here: the owner's answers and the findings' titles are untrusted text. */
export const escapeHtml = (value: string): string => value.replaceAll(/["&'<>]/g, (character) => ESCAPES[character] ?? character);

const htmlSegments = (segments: readonly Segment[]): string => segments.map((segment) => (segment.placeholder === true ? `<mark>${escapeHtml(segment.text)}</mark>` : escapeHtml(segment.text))).join("");

/** The draft as an HTML fragment, to paste into a page. The label comes first. */
export const toHtml = (draft: StatementDraft): string => {
    const body = draft.sections.map((section) => {
        const blocks = section.blocks.map((block) =>
            block.kind === "paragraph" ? `<p>${htmlSegments(block.segments)}</p>` : `<ul>\n${block.items.map((item) => `<li>${htmlSegments(item)}</li>`).join("\n")}\n</ul>`,
        );

        return `<h2>${escapeHtml(section.title)}</h2>\n${blocks.join("\n")}`;
    });

    return `<p><strong>${escapeHtml(draft.label)}</strong></p>\n<h1>${htmlSegments(draft.title)}</h1>\n${body.join("\n")}\n`;
};

/** The draft as a file: a whole page with the label in its title and in its text. */
export const toHtmlDocument = (draft: StatementDraft): string =>
    `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Entwurf: Informationen zur Barrierefreiheit</title>
<style>body{font:16px/1.55 system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#13181e}mark{background:#fbe6e8;color:inherit;padding:0 .15em}h1{font-size:1.6rem}h2{font-size:1.2rem;margin-top:2rem}</style>
</head>
<body>
${toHtml(draft)}</body>
</html>
`;
