/**
 * The frame every mail shares, as the pages of the site wear it: the grey canvas, the name at the top left, one flat white sheet with a
 * hairline and a heading in the sans, and a quiet footer on the canvas that says why the mail came. The preheader is the line a mail program
 * shows next to the subject; it is hidden in the mail. A mail that goes out for an agency's client (the monthly report) carries the agency's
 * name and nothing of the service's: no wordmark and no links to its legal pages (the white label of the terms, § 13).
 */
import type { ReactNode } from "react";

import type { MailLocale } from "../../lunora/lib/mail-locale.js";
import { COLOR, LOGO, MAIL_WIDTH, SANS, SITE } from "./tokens.js";

const FOOTER = {
    de: { imprint: "Impressum", privacy: "Datenschutz", tagline: "Website-Check für Datenschutz, Barrierefreiheit und mehr" },
    en: { imprint: "Legal notice", privacy: "Privacy", tagline: "Website checks for privacy, accessibility and more" },
} as const;

export interface FrameProps {
    children: ReactNode;
    heading: string;
    locale: MailLocale;
    preheader: string;
    /** Why this mail came, in the footer. */
    reason: string;
    /** The sender's name where the mail goes out in an agency's name (an empty name: the agency set a logo only); the service's own mail has none (`null`). */
    sender?: string | null;
    /** The one-click address of a mail to a list of subscribers, written in the footer too. */
    unsubscribe?: { label: string; url: string };
}

const link = { color: COLOR.secondary, textDecoration: "underline" } as const;

export const MailFrame = ({ children, heading, locale, preheader, reason, sender = null, unsubscribe }: FrameProps) => {
    const own = sender === null;
    const named = sender !== null && sender !== "";
    const footer = FOOTER[locale];

    return (
        <html lang={locale}>
            <head>
                <meta charSet="utf-8" />
                <meta content="width=device-width, initial-scale=1" name="viewport" />
                <meta content="light" name="color-scheme" />
                <meta content="light" name="supported-color-schemes" />
                <title>{heading}</title>
                {/* Outlook reads the width attribute and ignores max-width; below the sheet's width a client that reads this rule gives the table the width of the window. */}
                <style>{`@media only screen and (max-width:${String(MAIL_WIDTH + 32)}px){.sheet{width:100% !important}}`}</style>
            </head>
            <body style={{ backgroundColor: COLOR.canvas, margin: 0, padding: 0 }}>
                <div style={{ color: COLOR.canvas, display: "none", maxHeight: 0, opacity: 0, overflow: "hidden" }}>{preheader}</div>
                <table cellPadding={0} cellSpacing={0} role="presentation" style={{ backgroundColor: COLOR.canvas, width: "100%" }} width="100%" {...{ bgcolor: COLOR.canvas }}>
                    <tbody>
                        <tr>
                            <td align="center" style={{ padding: "32px 16px" }}>
                                <table className="sheet" cellPadding={0} cellSpacing={0} role="presentation" style={{ maxWidth: MAIL_WIDTH }} width={MAIL_WIDTH}>
                                    <tbody>
                                        {own || named ? (
                                            <tr>
                                                <td style={{ padding: "0 0 16px 0" }}>
                                                    <table cellPadding={0} cellSpacing={0} role="presentation">
                                                        <tbody>
                                                            <tr>
                                                                {own ? (
                                                                    <td style={{ padding: "0 12px 0 0", verticalAlign: "middle" }}>
                                                                        <a href={SITE} target="_blank">
                                                                            <img alt="" height={LOGO.height} loading="lazy" src={LOGO.url} style={{ border: 0, display: "block", height: LOGO.height, width: LOGO.width }} width={LOGO.width} />
                                                                        </a>
                                                                    </td>
                                                                ) : null}
                                                                <td style={{ color: COLOR.ink, fontFamily: SANS, fontSize: 22, fontWeight: 600, letterSpacing: "-0.01em", verticalAlign: "middle" }}>
                                                                    {own ? (
                                                                        <a href={SITE} style={{ color: COLOR.ink, textDecoration: "none" }} target="_blank">
                                                                            Lanthari
                                                                        </a>
                                                                    ) : (
                                                                        sender
                                                                    )}
                                                                </td>
                                                            </tr>
                                                        </tbody>
                                                    </table>
                                                </td>
                                            </tr>
                                        ) : null}
                                        <tr>
                                            <td {...{ bgcolor: COLOR.sheet }} style={{ backgroundColor: COLOR.sheet, border: `1px solid ${COLOR.rule}`, padding: "32px 28px 20px 28px" }}>
                                                <h1 style={{ color: COLOR.ink, fontFamily: SANS, fontSize: 24, fontWeight: 600, letterSpacing: "-0.015em", lineHeight: 1.25, margin: "0 0 20px 0" }}>{heading}</h1>
                                                {children}
                                            </td>
                                        </tr>
                                        <tr>
                                            <td style={{ color: COLOR.secondary, fontFamily: SANS, fontSize: 12, lineHeight: 1.6, padding: "20px 0 0 0" }}>
                                                {reason}
                                                {unsubscribe === undefined ? null : (
                                                    <>
                                                        <br />
                                                        <a href={unsubscribe.url} style={link} target="_blank">
                                                            {unsubscribe.label}
                                                        </a>
                                                    </>
                                                )}
                                                {own ? (
                                                    <>
                                                        <br />
                                                        <a href={SITE} style={link} target="_blank">
                                                            lanthari.de
                                                        </a>{" "}
                                                        · {footer.tagline}
                                                        <br />
                                                        <a href={`${SITE}/legal-notice`} style={link} target="_blank">
                                                            {footer.imprint}
                                                        </a>{" "}
                                                        ·{" "}
                                                        <a href={`${SITE}/privacy`} style={link} target="_blank">
                                                            {footer.privacy}
                                                        </a>
                                                    </>
                                                ) : null}
                                            </td>
                                        </tr>
                                    </tbody>
                                </table>
                            </td>
                        </tr>
                    </tbody>
                </table>
            </body>
        </html>
    );
};
