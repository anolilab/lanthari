/**
 * The look of every mail of the service, as the site wears it (`DESIGN.md`, "The Look", and `src/styles/lanthari-theme.css`): a grey canvas
 * with a flat white sheet on it, square corners, hairlines, ink instead of a brand colour, and a black button with a mono, upper-case label.
 * A test ties these values to the theme, so the mails move when the site does. A mail client has no web fonts, so the families are the
 * ones every client has; a mail keeps to inline styles on plain tables, because clients ignore most of CSS. Severity has no colour: a
 * mark and a word in ink, as in the app.
 */
export const COLOR = {
    /** The page behind the sheet (`--color-neutral`). */
    canvas: "#f4f4f4",
    /** The text on the figure block (`--color-text-on-inverse-secondary`). */
    inverseMuted: "#a2a2a6",
    /** Text, the button and the figure block (`--color-on-surface`, `--color-primary`). */
    ink: "#1b1714",
    /** Hairlines between rows and around the sheet (`--color-rule`). */
    rule: "#ebebeb",
    /** Meta lines, labels and the footer (`--color-text-secondary`). */
    secondary: "#5b5b5e",
    /** The sheet (`--color-surface`). */
    sheet: "#ffffff",
    /** A quiet panel (`--color-tint`). */
    tint: "#f1f1f1",
    /** White on ink. */
    white: "#ffffff",
} as const;

export const SANS = "Inter, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";
export const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

/** The width of the sheet; the mail shrinks to the window below it. */
export const MAIL_WIDTH = 560;

export const SITE = "https://lanthari.de";

/**
 * The mark of the service (the lantern spirit, `public/mail-logo.png`, 96 by 96 and shown at 40), the one image of a mail. It is the service's
 * own file on its own domain: no other provider is asked for anything, and a mail has no counting pixel. The name stands next to it as text,
 * so a client that does not load images still shows who wrote.
 */
export const LOGO = { height: 40, url: `${SITE}/mail-logo.png`, width: 40 } as const;
