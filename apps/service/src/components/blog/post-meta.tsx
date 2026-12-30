import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

/** "12. Dezember 2026" or "12 December 2026". The date is fixed to UTC so the server and the browser print the same day. */
export const formatPostDate = (iso: string, locale: string): string =>
    new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale === "en" ? "en-GB" : "de-DE", { day: "numeric", month: "long", timeZone: "UTC", year: "numeric" });

/** The author when it is a person, the date, the date of the last change when there is one, and the reading time, on one line. */
export const PostMeta = ({ author, minutes, published, updated }: { author?: string; minutes: number; published: string; updated?: string }): ReactNode => {
    const { i18n, t } = useLingui();
    const dot = <span aria-hidden="true" className="bg-border h-3 w-px" />;

    return (
        <p className="text-caption text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1">
            {author === undefined ? undefined : (
                <>
                    <span>
                        <Trans>Von {author}</Trans>
                    </span>
                    {dot}
                </>
            )}
            <time dateTime={published}>{formatPostDate(published, i18n.locale)}</time>
            {updated === undefined || updated === published ? undefined : (
                <>
                    {dot}
                    <span>
                        {t`Aktualisiert`} <time dateTime={updated}>{formatPostDate(updated, i18n.locale)}</time>
                    </span>
                </>
            )}
            {dot}
            <span>
                <Trans>{minutes} Min. Lesezeit</Trans>
            </span>
        </p>
    );
};
