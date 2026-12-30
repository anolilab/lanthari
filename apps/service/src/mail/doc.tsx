/**
 * A mail as data: a heading, a few blocks and the footer's reason. A mail builder describes its content once as a `MailDoc`
 * and `mailHtml` draws it with the parts of `blocks.tsx` inside the frame of `frame.tsx`. The plain-text twin stays the
 * builder's own, so the wording of the text is whatever it was; the HTML says the same thing in the same words.
 */
import type { Severity } from "../../lunora/lib/findings.js";
import type { MailLocale } from "../../lunora/lib/mail-locale.js";
import { Action, Callout, ChangeRows, Counts, Facts, FindingRows, InLanguage, Label, Note, P, SideLink } from "./blocks.js";
import { MailFrame } from "./frame.js";
import { renderMail } from "./render.js";

export type Block =
    | { kind: "action"; label: string; url: string }
    | { kind: "callout"; text: string; title?: string }
    | { kind: "changes"; items: readonly { added: readonly string[]; removed: readonly string[]; summary: string; url: string }[] }
    | { kind: "counts"; items: readonly { count: number; severity: Severity }[] }
    | { kind: "facts"; rows: readonly { label: string; value: string }[] }
    | { kind: "findings"; items: readonly { severity: Severity; title: string }[] }
    | { kind: "label"; text: string }
    | { blocks: readonly Block[]; kind: "lang"; lang: MailLocale }
    | { kind: "link"; label: string; url: string }
    | { kind: "note"; text: string }
    | { kind: "p"; text: string };

export interface MailDoc {
    blocks: readonly Block[];
    heading: string;
    /** The line a mail program shows next to the subject. */
    preheader: string;
    /** Why this mail came, in the footer. */
    reason: string;
    /** The sender's name where the mail goes out in an agency's name. */
    sender?: string | null;
    /** The one-click address of a mail to a list of subscribers. */
    unsubscribe?: { label: string; url: string };
}

const block = (entry: Block, locale: MailLocale, index: number) => {
    const key = `${entry.kind}:${String(index)}`;

    switch (entry.kind) {
        case "action": {
            return <Action key={key} label={entry.label} locale={locale} url={entry.url} />;
        }
        case "callout": {
            return (
                <Callout key={key} {...(entry.title === undefined ? {} : { title: entry.title })}>
                    {entry.text}
                </Callout>
            );
        }
        case "changes": {
            return <ChangeRows items={entry.items} key={key} locale={locale} />;
        }
        case "counts": {
            return <Counts items={entry.items} key={key} locale={locale} />;
        }
        case "facts": {
            return <Facts key={key} rows={entry.rows} />;
        }
        case "findings": {
            return <FindingRows items={entry.items} key={key} locale={locale} />;
        }
        case "label": {
            return <Label key={key}>{entry.text}</Label>;
        }
        case "lang": {
            return (
                <InLanguage key={key} lang={entry.lang}>
                    {entry.blocks.map((inner, at) => block(inner, locale, at))}
                </InLanguage>
            );
        }
        case "link": {
            return (
                <SideLink key={key} url={entry.url}>
                    {entry.label}
                </SideLink>
            );
        }
        case "note": {
            return <Note key={key}>{entry.text}</Note>;
        }
        case "p": {
            return <P key={key}>{entry.text}</P>;
        }
    }
};

/** The HTML of one mail. Every text is escaped by React; an address becomes a link only where a block makes it one. */
export const mailHtml = (locale: MailLocale, doc: MailDoc): string =>
    renderMail(
        <MailFrame heading={doc.heading} locale={locale} preheader={doc.preheader} reason={doc.reason} sender={doc.sender ?? null} {...(doc.unsubscribe === undefined ? {} : { unsubscribe: doc.unsubscribe })}>
            {doc.blocks.map((entry, index) => block(entry, locale, index))}
        </MailFrame>,
    );
