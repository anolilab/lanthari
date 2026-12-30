/**
 * A notice that goes to the owners and admins of an organisation, in German and English. A person who stored a language on their account gets that
 * language only (`halves` with `locale`); a person who did not gets both, German first, as before the language was kept. Each half is complete on its
 * own: the body, the one action, the reason and the plain text. The two-language mail puts the English half behind "In English" and marks it as
 * English, so a screen reader changes voice, and the English half links where the German half has the button (one button per mail).
 */
import { mailHtml } from "../../src/mail/doc.js";
import type { Block } from "../../src/mail/doc.js";
import type { MailLocale } from "./mail-locale.js";
import type { Mail } from "./send-once.js";

export interface Half {
    /** The button's label, and the link's text where this half follows another one. */
    action: { label: string; linkLabel: string; url: string };
    /** What comes before the action. */
    body: readonly Block[];
    /** The line that leads into the action ("Check the address and turn the channel back on:"): shown before the button, not in the English half of a two-language mail, which has a link in its place. */
    lead: string;
    heading: string;
    preheader: string;
    reason: string;
    subject: string;
    /** The plain text of this half, as it reads alone. */
    text: string;
}

export const halves = (locale: MailLocale | undefined, de: Half, en: Half, both: { preheader: string; subject: string }): Mail => {
    if (locale !== undefined) {
        const half = locale === "de" ? de : en;

        return {
            html: mailHtml(locale, { blocks: [...half.body, { kind: "p", text: half.lead }, { kind: "action", label: half.action.label, url: half.action.url }], heading: half.heading, preheader: half.preheader, reason: half.reason }),
            subject: half.subject,
            text: half.text,
        };
    }

    return {
        html: mailHtml("de", {
            blocks: [
                ...de.body,
                { kind: "p", text: de.lead },
                { kind: "action", label: de.action.label, url: de.action.url },
                {
                    blocks: [{ kind: "label", text: "In English" }, ...en.body, { kind: "link", label: en.action.linkLabel, url: en.action.url }],
                    kind: "lang",
                    lang: "en",
                },
            ],
            heading: de.heading,
            preheader: both.preheader,
            reason: `${de.reason} / ${en.reason}`,
        }),
        subject: both.subject,
        text: [de.text, en.text].join("\n---\n\n"),
    };
};
