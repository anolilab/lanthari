import type { LegalInput } from "@/lib/site-check/legal/input";
import type { FieldKind, FormKind } from "@/lib/site-check/rules/legal/forms";
import { formsOf } from "@/lib/site-check/rules/legal/forms";
import { KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import { notFound } from "@/lib/site-check/rules/legal/shared";
import { art13, FORM_NOTICE_PLACE } from "@/lib/site-check/rules/legal/sources";
import { listedPages, sortedPages } from "@/lib/site-check/rules/page-list";
import type { Locale, RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * A form that asks for an e-mail address, a name or free text, with no note about the privacy policy in the form or beside it.
 * Art. 13 para. 1 of the GDPR has the controller tell the person, at the time the data is collected, who collects it, why and on
 * what basis. The provision names no place on the page, so what the rule looks for is a note customary at a form: the words for
 * data protection or a link to the privacy policy in the form or in its container (`rules/legal/forms.ts`). A link in the footer
 * of the page does not count, unless the form is in the footer. It is an observation for a person to judge, never a verdict.
 *
 * The check reads the markup the server sent. A form that a script builds, that a form service shows or that sits in a frame is
 * not in it, and the rule says so as "not tested", never as a clean result. A form or a footer that is more than a read takes in is
 * "not tested" too.
 *
 * It is a heuristic and favours a missed form over a form wrongly reported. Beside the form a link to the privacy page, a text that
 * names the notice ("Datenschutzerklärung", "Hinweise zum Datenschutz", "Privacy policy"), "Datenschutz" as a link of its own or a
 * short sentence that says it of the form's data counts. The settings of a cookie banner, a badge ("DSGVO-konform") and an article
 * about data protection do not. Inside the form the bare word counts. Known limits, each of which can only make a form be missed:
 *
 * - A note in the page's footer that is reached through a wrapper the climb does not take for the form's own is not seen: a footer
 *   is told by its name and its place (`scan/forms.ts`), not followed from the form.
 * - Two forms that share one note beside them: the note counts for the one it stands next to, and the other is reported.
 * - A footer that holds the whole page is read as any other element.
 * - A form that posts to its own page by its full address is one form for each page.
 */

const FIELD_WORDS: Record<FieldKind, Record<Locale, string>> = {
    email: { de: "E-Mail-Feld", en: "an e-mail field" },
    name: { de: "Namensfeld", en: "a name field" },
    textarea: { de: "Textfeld", en: "a free-text field" },
};

const KIND_WORDS: Record<FormKind, Record<Locale, string>> = {
    contact: { de: "Formular", en: "form" },
    newsletter: { de: "Newsletter-Formular", en: "newsletter form" },
};

const listOf = (fields: ReadonlyArray<FieldKind>, locale: Locale): string => {
    const words = fields.map((field) => FIELD_WORDS[field][locale]);
    const last = words.at(-1);

    return words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} ${locale === "de" ? "und" : "and"} ${last ?? ""}`;
};

const notTested = (urls: ReadonlyArray<string>, reason: string): RuleResult[] => {
    const pages = sortedPages(urls);

    return pages.length === 0 ? [] : [{ state: "not-tested", values: { count: pages.length, reason, url: pages[0] ?? "" } }];
};

const evaluate = (input: LegalInput): RuleResult[] => {
    const { forms, limited, reason, shells, unseen, untested } = formsOf(input);
    const groups = new Map<string, { fields: FieldKind[]; kind: FormKind; label: string; signature: string; urls: string[] }>();

    // A form that a limit cut has no note in what was read, and what was not read may hold one: it is not tested.
    for (const form of forms.filter((entry) => !entry.hasNotice && !entry.isCut)) {
        const key = `${form.label}|${form.signature}`;
        const group = groups.get(key) ?? { fields: form.fields, kind: form.kind, label: form.label, signature: form.signature, urls: [] };

        group.urls.push(form.page);
        groups.set(key, group);
    }

    const results: RuleResult[] = [...groups]
        // eslint-disable-next-line unicorn/no-array-sort -- the TypeScript lib target has no toSorted; the array is a copy
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([, group]) => {
            const urls = sortedPages(group.urls);

            return {
                ...notFound({
                    count: urls.length,
                    fieldsDe: listOf(group.fields, "de"),
                    fieldsEn: listOf(group.fields, "en"),
                    form: group.label,
                    kindDe: KIND_WORDS[group.kind].de,
                    kindEn: KIND_WORDS[group.kind].en,
                    signature: group.signature,
                    ...listedPages(urls),
                }),
                page: urls[0],
            };
        });

    return [
        ...results,
        ...notTested(unseen, "form-not-in-source"),
        ...notTested([...limited, ...forms.filter((form) => form.isCut && !form.hasNotice).map((form) => form.page)], "form-read-limit"),
        ...notTested(shells, "page-built-by-script"),
        ...notTested(untested, reason),
    ];
};

const formPrivacyNoticeMissingRule: RuleDefinition<LegalInput> = {
    basis: [art13("1"), FORM_NOTICE_PLACE],
    evaluate,
    fix: {
        change: {
            de: "Direkt beim Absenden-Knopf oder unter den Feldern des Formulars einen kurzen Satz mit Link zur Datenschutzerklärung setzen, der sagt, wofür die Angaben verwendet werden. Üblich ist ein Hinweis im Formular oder unmittelbar daneben, ein Link im Footer der Seite zählt für diese Prüfung nicht. Entscheiden und freigeben muss das die oder der Datenschutzbeauftragte oder eine Rechtsanwältin oder ein Rechtsanwalt, ein Entwurf ist vorher möglich.",
            en: "Put a short sentence with a link to the privacy policy directly at the submit button or below the fields of the form, saying what the details are used for. It is customary to put the note in the form or right beside it. A link in the footer of the page does not count for this check. A data-protection officer or a lawyer decides and approves it. A draft can be written before that.",
        },
        examples: [
            {
                code: '<form action="/kontakt" method="post">\n  <label>E-Mail <input type="email" name="email"></label>\n  <p>Die Angaben dienen der Beantwortung der Anfrage. Mehr dazu in der <a href="/datenschutz">Datenschutzerklärung</a>.</p>\n  <button type="submit">Senden</button>\n</form>',
                language: "html",
                note: {
                    de: "Der Hinweis mit Link steht im Formular, vor dem Absenden-Knopf.",
                    en: "The note with the link sits in the form, before the submit button.",
                },
            },
        ],
        location: "html",
        requiresHumanReview: true,
        verify: {
            de: "Im Quelltext der Seite steht im `<form>`-Element oder in dessen unmittelbarem Umfeld ein Link zur Datenschutzerklärung oder das Wort Datenschutz.",
            en: "In the page source, the `<form>` element or its immediate surroundings contain a link to the privacy policy or the word privacy.",
        },
    },
    group: "legal-pages",
    id: "legal-form-privacy-notice-missing",
    kind: "heuristic",
    messages: {
        de: {
            observation:
                "Auf {count} {count:Seite|Seiten} ({listedDe}) steht ein {kindDe} `{form}` mit {fieldsDe} (`{signature}`). Im Formular und in seinem unmittelbaren Umfeld wurde kein Link zur Datenschutzerklärung und kein Hinweis auf sie gefunden. Art. 13 Abs. 1 DSGVO nennt Angaben, die der Verantwortliche der betroffenen Person zum Zeitpunkt der Erhebung ihrer Daten mitteilt, darunter seinen Namen, die Zwecke und die Rechtsgrundlage. Wo auf der Seite das geschieht, schreibt die Vorschrift nicht vor, ein Hinweis beim Formular ist üblich. Ein Link im Footer der Seite zählt hier nicht als Hinweis beim Formular, es sei denn, das Formular steht selbst im Footer. Gelesen wurde nur der Quelltext, ein Hinweis, den ein Skript erst einfügt, ist darin nicht zu sehen.",
            recommendation: [
                "Beim Formular einen kurzen Hinweis mit Link zur Datenschutzerklärung ergänzen, der sagt, wofür die Angaben verwendet werden. Ob der Hinweis ausreicht, bleibt einer fachkundigen Prüfung vorbehalten.",
                KEYWORD_CHECK_SENTENCE.de,
            ].join(" "),
            title: "Bei einem Formular wurde kein Hinweis auf die Datenschutzerklärung gefunden",
        },
        en: {
            observation:
                "On {count} {count:page|pages} ({listedEn}) there is a {kindEn} `{form}` with {fieldsEn} (`{signature}`). No link to the privacy policy and no note about it was found in the form or in its immediate surroundings. Art. 13(1) GDPR lists details that the controller gives the person at the time their data is collected, among them its name, the purposes and the legal basis. The provision does not say where on the page this happens, a note at the form is customary. A link in the footer of the page does not count here as a note at the form, unless the form is in the footer itself. Only the page source was read, a note that a script inserts later cannot be seen in it.",
            recommendation: [
                "Add a short note with a link to the privacy policy at the form, saying what the details are used for. Whether the note is enough is for a qualified review.",
                KEYWORD_CHECK_SENTENCE.en,
            ].join(" "),
            title: "No note about the privacy policy was found at a form",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "legal-forms",
};

export default formPrivacyNoticeMissingRule;
