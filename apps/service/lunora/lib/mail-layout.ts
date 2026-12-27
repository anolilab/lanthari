/**
 * The content of the four account mails (verification, reset, invitation, deletion): a heading, a few paragraphs, one button with
 * the link written out below it, notes and the reason in the footer. `renderMailHtml` draws it with the parts of `src/mail`, the
 * design every mail of the service shares. A mail always carries a plain-text twin, so a client that shows no HTML reads the same content.
 */
import { mailHtml } from "../../src/mail/doc.js";
import type { MailLocale } from "./mail-locale.js";

export interface MailContent {
    /** The one action of the mail: a button, and the address written out below it. */
    button?: { label: string; url: string };
    /** The heading inside the card. */
    heading: string;
    /** Smaller print under the action: what the link does and what to do when the mail was not asked for. */
    notes?: string[];
    /** The paragraphs above the button. */
    paragraphs: string[];
    /** The line most mail programs show next to the subject; it is not shown in the mail itself. */
    preheader: string;
    /** Why this mail came, in the footer. */
    reason: string;
}


export const escapeHtml = (value: string): string =>
    value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");

/** The HTML of one account mail. */
export const renderMailHtml = (locale: MailLocale, content: MailContent): string =>
    mailHtml(locale, {
        blocks: [
            ...content.paragraphs.map((text) => ({ kind: "p", text }) as const),
            ...(content.button === undefined ? [] : [{ kind: "action", label: content.button.label, url: content.button.url } as const]),
            ...(content.notes ?? []).map((text) => ({ kind: "note", text }) as const),
        ],
        heading: content.heading,
        preheader: content.preheader,
        reason: content.reason,
    });
