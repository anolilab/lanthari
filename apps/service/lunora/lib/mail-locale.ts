/**
 * The language of a mail sent in answer to a request (sign-up, password reset, invitation): the person's own pick (the
 * `locale` cookie of the language switch), then the browser's language, then German. The same order the pages use. A person
 * who has an account has the pick stored on it (`user.locale`, set at sign-up and by the language switch); `personLocale` prefers that.
 */
import chooseLocale from "../../src/lib/intl/choose-locale.js";

export type MailLocale = "de" | "en";

const cookieValue = (header: string | null, name: string): string | undefined =>
    header
        ?.split(";")
        .map((part) => part.trim().split("="))
        .find(([key]) => key === name)?.[1];

export const mailLocale = (request: Request | undefined): MailLocale =>
    chooseLocale({
        acceptedLanguages: request?.headers.get("accept-language") ?? "",
        cookieLocale: cookieValue(request?.headers.get("cookie") ?? null, "locale"),
        defaultLocale: "de",
        supported: ["de", "en"],
    }) === "en"
        ? "en"
        : "de";

/** A language the service writes in, or `undefined` for anything else (a column never written, an old row, a value from outside). */
export const storedLocale = (value: unknown): MailLocale | undefined => (value === "de" || value === "en" ? value : undefined);

/** The language of a mail to a person with an account: the one stored on it, then the request's. */
export const personLocale = (stored: unknown, request: Request | undefined): MailLocale => storedLocale(stored) ?? mailLocale(request);
