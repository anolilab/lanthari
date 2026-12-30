import { useLingui } from "@lingui/react/macro";
import { useRouter } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { authClient } from "~/auth-client";
import updateLocale from "~/functions/update-locale";
import { toBlogLocale } from "~/lib/blog/posts";
import { dynamicActivate, locales } from "~/lib/intl/client";
import { twinOfPublicPath } from "~/lib/sections";
import { cn } from "~/lib/utils";

/**
 * Switches the language: stores the pick, swaps the catalog and has the router read the new language. Shared by the switch and the account menu.
 * The pick is kept in the `locale` cookie for the pages, and on the account of a signed-in person for the mails the service sends them without a
 * request of theirs (alerts of a payment, a trial, a plan change). A failed write to the account changes nothing for the person: the pages follow the cookie.
 */
export const useLocaleChange = (): ((locale: string) => Promise<void>) => {
    const { i18n } = useLingui();
    const router = useRouter();
    const { data: session } = authClient.useSession();
    const signedIn = session !== null && session !== undefined;
    // An administrator who acts as someone else must not change that person's language.
    const impersonating = Boolean((session?.session as { impersonatedBy?: string | null } | undefined)?.impersonatedBy);

    return async (locale) => {
        if (locale === i18n.locale) {
            return;
        }

        await updateLocale({ data: locale });

        if (signedIn && !impersonating) {
            await authClient.$fetch("/update-user", { body: { locale }, method: "POST" }).catch(() => undefined);
        }

        await dynamicActivate(i18n, locale);

        // A public page is one language per address, so the switch goes to the same page in the other language.
        const { hash, pathname, searchStr } = router.state.location;
        const twin = twinOfPublicPath(pathname, toBlogLocale(locale));

        await (twin === undefined ? router.invalidate() : router.navigate({ href: `${twin}${searchStr}${hash === "" ? "" : `#${hash}`}` }));
    };
};

/**
 * The language switch: two buttons, one per language, each named in its own language. A pick is stored in the `locale`
 * cookie (and, for a signed-in person, on their account), the catalog is swapped without a reload, and the router
 * re-runs so heads and loaders read the new language.
 *
 * `compact` shows the language codes (DE, EN) where a row has no room for the names; each button still carries the full name
 * in its own language in its accessible name, after the code a voice user sees and says, and as its tooltip.
 */
export const LocaleSwitch = ({ className, compact = false }: { className?: string; compact?: boolean }): ReactNode => {
    const { i18n, t } = useLingui();
    const change = useLocaleChange();

    return (
        <div aria-label={t`Sprache`} className={cn("inline-flex items-center gap-1 text-body-sm", className)} role="group">
            {Object.entries(locales).map(([locale, name]) => (
                <button
                    aria-label={compact ? `${locale.toUpperCase()}, ${name}` : undefined}
                    aria-pressed={locale === i18n.locale}
                    className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-sm px-2 underline-offset-[0.2em] pointer-coarse:min-h-11 pointer-coarse:min-w-11 aria-pressed:underline aria-pressed:decoration-2 [@media(hover:hover)]:hover:text-foreground"
                    key={locale}
                    lang={locale}
                    title={compact ? name : undefined}
                    onClick={() => {
                        void change(locale);
                    }}
                    type="button"
                >
                    {compact ? locale.toUpperCase() : name}
                </button>
            ))}
        </div>
    );
};
