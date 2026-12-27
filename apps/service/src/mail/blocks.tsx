/**
 * The parts a mail is built from. Each is a plain table or paragraph with inline styles (`tokens.ts`), so every mail client draws it the
 * same way, and none loads an image or a remote font: the mail is complete without a network request, and a mail that is opened leaves
 * no trace with a third party. A part takes text, never HTML; React escapes it.
 */
import type { ReactNode } from "react";

import type { Severity } from "../../lunora/lib/findings.js";
import type { MailLocale } from "../../lunora/lib/mail-locale.js";
import { COLOR, MONO, SANS } from "./tokens.js";

const COPY = {
    de: { copy: "Button ohne Funktion? Link in den Browser kopieren:", severity: { high: "hoch", low: "niedrig", medium: "mittel" } },
    en: { copy: "Button not working? Copy the link into your browser:", severity: { high: "high", low: "low", medium: "medium" } },
} as const;

/** The shape of each severity, as the app draws it (`SeverityMark`): ▲ high, ◆ medium, ○ low. */
const MARK = { high: "▲", low: "○", medium: "◆" } as const;

const link = { color: COLOR.ink, textDecoration: "underline" } as const;

export const P = ({ children }: { children: ReactNode }) => <p style={{ color: COLOR.ink, fontFamily: SANS, fontSize: 16, lineHeight: 1.55, margin: "0 0 16px 0" }}>{children}</p>;

/** Smaller print: what a link does, what to do when the mail was not asked for. */
export const Note = ({ children }: { children: ReactNode }) => <p style={{ color: COLOR.secondary, fontFamily: SANS, fontSize: 14, lineHeight: 1.5, margin: "0 0 8px 0" }}>{children}</p>;

/** A small heading inside the sheet, above a list or a table. */
export const Label = ({ children }: { children: ReactNode }) => (
    <p style={{ color: COLOR.ink, fontFamily: SANS, fontSize: 16, fontWeight: 600, lineHeight: 1.3, margin: "24px 0 8px 0" }}>{children}</p>
);

/** The one action of a mail: a black button with a mono, upper-case label, and the address written out below it for a client that shows no button. */
export const Action = ({ label, locale, url }: { label: string; locale: MailLocale; url: string }) => (
    <>
        <table cellPadding={0} cellSpacing={0} role="presentation" style={{ borderCollapse: "separate", margin: "8px 0 24px 0" }}>
            <tbody>
                <tr>
                    {/* Outlook (the Word renderer) ignores the padding of an inline link and reads `mso-padding-alt` on the cell; every other client reads the link's. */}
                    <td {...{ bgcolor: COLOR.ink }} style={{ backgroundColor: COLOR.ink, textAlign: "center", ...({ msoPaddingAlt: "16px 28px" } as Record<string, string>) }}>
                        <a
                            href={url}
                            style={{
                                color: COLOR.white,
                                display: "inline-block",
                                fontFamily: MONO,
                                fontSize: 13,
                                fontWeight: 600,
                                letterSpacing: "0.1em",
                                lineHeight: "16px",
                                padding: "16px 28px",
                                textDecoration: "none",
                                textTransform: "uppercase",
                            }}
                            target="_blank"
                        >
                            {label}
                        </a>
                    </td>
                </tr>
            </tbody>
        </table>
        <p style={{ color: COLOR.secondary, fontFamily: SANS, fontSize: 13, lineHeight: 1.5, margin: "0 0 4px 0" }}>{COPY[locale].copy}</p>
        <p style={{ color: COLOR.ink, fontFamily: MONO, fontSize: 12, lineHeight: 1.5, margin: "0 0 24px 0", overflowWrap: "anywhere", wordBreak: "break-all" }}>
            <a href={url} style={link} target="_blank">
                {url}
            </a>
        </p>
    </>
);

/** Facts as label and value rows with a hairline between them: a plan change, a date, a number. */
export const Facts = ({ rows }: { rows: readonly { label: string; value: string }[] }) => (
    <table cellPadding={0} cellSpacing={0} role="presentation" style={{ borderCollapse: "collapse", margin: "0 0 20px 0", width: "100%" }}>
        <tbody>
            {rows.map((row) => (
                <tr key={row.label}>
                    <td style={{ borderTop: `1px solid ${COLOR.rule}`, color: COLOR.secondary, fontFamily: SANS, fontSize: 14, lineHeight: 1.5, padding: "10px 16px 10px 0", verticalAlign: "top", width: "38%" }}>{row.label}</td>
                    <td style={{ borderTop: `1px solid ${COLOR.rule}`, color: COLOR.ink, fontFamily: SANS, fontSize: 15, fontWeight: 600, lineHeight: 1.5, padding: "10px 0", verticalAlign: "top" }}>{row.value}</td>
                </tr>
            ))}
        </tbody>
    </table>
);

/** A quiet panel (the theme's tint) with a 2px ink top edge, for the one thing in a mail that must not be missed: what was erased, what stops, what is due. */
export const Callout = ({ children, title }: { children: ReactNode; title?: string }) => (
    <table cellPadding={0} cellSpacing={0} role="presentation" style={{ borderCollapse: "separate", margin: "0 0 20px 0", width: "100%" }}>
        <tbody>
            <tr>
                <td {...{ bgcolor: COLOR.tint }} style={{ backgroundColor: COLOR.tint, borderTop: `2px solid ${COLOR.ink}`, padding: "14px 16px" }}>
                    {title === undefined ? null : <p style={{ color: COLOR.ink, fontFamily: SANS, fontSize: 15, fontWeight: 600, lineHeight: 1.4, margin: "0 0 4px 0" }}>{title}</p>}
                    <div style={{ color: COLOR.ink, fontFamily: SANS, fontSize: 15, lineHeight: 1.55 }}>{children}</div>
                </td>
            </tr>
        </tbody>
    </table>
);

/** A severity as its shape and its word in ink: the word and the shape carry the meaning, never a colour. */
export const SeverityMark = ({ locale, severity }: { locale: MailLocale; severity: Severity }) => (
    <span style={{ color: COLOR.ink, fontFamily: SANS, fontSize: 13, fontWeight: 600, lineHeight: 1.3, whiteSpace: "nowrap" }}>
        <span aria-hidden="true">{MARK[severity]}</span> {COPY[locale].severity[severity]}
    </span>
);

/**
 * The counts of a check as a hairline strip, like the app's stat strip: the first cell, the most serious, is the one dark figure block; the
 * number is large, the mark and the word are under it.
 */
export const Counts = ({ items, locale }: { items: readonly { count: number; severity: Severity }[]; locale: MailLocale }) => (
    <table cellPadding={0} cellSpacing={0} role="presentation" style={{ borderCollapse: "collapse", margin: "0 0 20px 0", width: "100%" }}>
        <tbody>
            <tr>
                {items.map((item, index) => {
                    const dark = index === 0 && item.count > 0;

                    return (
                        <td
                            key={item.severity}
                            {...(dark ? { bgcolor: COLOR.ink } : {})}
                            style={{
                                backgroundColor: dark ? COLOR.ink : COLOR.sheet,
                                border: `1px solid ${dark ? COLOR.ink : COLOR.rule}`,
                                padding: "16px 8px",
                                textAlign: "center",
                                width: `${String(Math.floor(100 / items.length))}%`,
                            }}
                        >
                            <div style={{ color: dark ? COLOR.white : COLOR.ink, fontFamily: SANS, fontSize: 32, fontWeight: 600, lineHeight: 1.1 }}>{item.count}</div>
                            <div style={{ color: dark ? COLOR.inverseMuted : COLOR.secondary, fontFamily: SANS, fontSize: 13, lineHeight: 1.3, margin: "6px 0 0 0" }}>
                                <span aria-hidden="true">{MARK[item.severity]}</span> {COPY[locale].severity[item.severity]}
                            </div>
                        </td>
                    );
                })}
            </tr>
        </tbody>
    </table>
);

/** Observations, one per row: the title, and the severity mark beside it. */
export const FindingRows = ({ items, locale }: { items: readonly { severity: Severity; title: string }[]; locale: MailLocale }) => (
    <table cellPadding={0} cellSpacing={0} role="presentation" style={{ borderCollapse: "collapse", margin: "0 0 20px 0", width: "100%" }}>
        <tbody>
            {items.map((item, index) => (
                <tr key={`${String(index)}:${item.title}`}>
                    <td style={{ borderTop: `1px solid ${COLOR.rule}`, color: COLOR.ink, fontFamily: SANS, fontSize: 15, lineHeight: 1.5, overflowWrap: "anywhere", padding: "10px 12px 10px 0", verticalAlign: "top", wordBreak: "break-word" }}>{item.title}</td>
                    <td style={{ borderTop: `1px solid ${COLOR.rule}`, padding: "10px 0", textAlign: "right", verticalAlign: "top", width: 1 }}>
                        <SeverityMark locale={locale} severity={item.severity} />
                    </td>
                </tr>
            ))}
        </tbody>
    </table>
);

/** A page that changed: its address, what changed, and the lines that were added and removed. */
export const ChangeRows = ({ items, locale }: { items: readonly { added: readonly string[]; removed: readonly string[]; summary: string; url: string }[]; locale: MailLocale }) => (
    <table cellPadding={0} cellSpacing={0} role="presentation" style={{ borderCollapse: "collapse", margin: "0 0 20px 0", width: "100%" }}>
        <tbody>
            {items.map((item, index) => (
                <tr key={`${String(index)}:${item.url}`}>
                    <td style={{ borderTop: `1px solid ${COLOR.rule}`, padding: "12px 0" }}>
                        <div style={{ color: COLOR.ink, fontFamily: MONO, fontSize: 12, lineHeight: 1.5, overflowWrap: "anywhere", wordBreak: "break-all" }}>{item.url}</div>
                        <div style={{ color: COLOR.ink, fontFamily: SANS, fontSize: 15, lineHeight: 1.5, margin: "4px 0 0 0", overflowWrap: "anywhere", wordBreak: "break-word" }}>{item.summary}</div>
                        {item.added.map((line, at) => (
                            <div key={`+${String(at)}:${line}`} style={{ color: COLOR.ink, fontFamily: MONO, fontSize: 12, lineHeight: 1.5, margin: "6px 0 0 0", overflowWrap: "anywhere", wordBreak: "break-word" }}>
                                <span style={{ color: COLOR.secondary }}>{locale === "de" ? "Neu" : "Added"}</span> + {line}
                            </div>
                        ))}
                        {item.removed.map((line, at) => (
                            <div key={`-${String(at)}:${line}`} style={{ color: COLOR.secondary, fontFamily: MONO, fontSize: 12, lineHeight: 1.5, margin: "6px 0 0 0", overflowWrap: "anywhere", wordBreak: "break-word" }}>
                                <span>{locale === "de" ? "Entfernt" : "Removed"}</span> − {line}
                            </div>
                        ))}
                    </td>
                </tr>
            ))}
        </tbody>
    </table>
);

/** A plain link in the text of a mail. */
export const TextLink = ({ children, url }: { children: ReactNode; url: string }) => (
    <a href={url} style={link} target="_blank">
        {children}
    </a>
);

/** A secondary address under the one button: smaller than the running text, so it does not compete with the action. */
export const SideLink = ({ children, url }: { children: ReactNode; url: string }) => (
    <p style={{ color: COLOR.ink, fontFamily: SANS, fontSize: 14, lineHeight: 1.5, margin: "0 0 16px 0" }}>
        <TextLink url={url}>{children}</TextLink>
    </p>
);

/** A part of a mail in another language than the mail's own: the document says so, so a screen reader changes voice. */
export const InLanguage = ({ children, lang }: { children: ReactNode; lang: MailLocale }) => <div lang={lang}>{children}</div>;
