import { Trans, useLingui } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";

import { authClient } from "~/auth-client";
import { DeleteAccount } from "~/components/app/delete-account";
import { CookieSettingsButton } from "~/components/app/cookie-settings-button";
import { Lantern } from "~/components/app/marks";
import { LocaleSwitch } from "~/components/app/locale-switch";
import { ReportBrand } from "~/components/report/report-brand";
import { Button } from "~/components/ui/button";
import { madeWith } from "~/lib/intl/messages";
import { useClientData } from "./client-data";

/**
 * What a client sees instead of the app's frame: the agency's name and logo (its branding), a way out, and nothing else. No
 * sidebar, no team, billing, tokens, observations or settings: a client has none of them, and the server refuses them too.
 */
export const ClientShell = ({ children, organizationName }: { children: ReactNode; organizationName: string | undefined }): ReactNode => {
    const { branding } = useClientData();
    const { i18n, t } = useLingui();
    const [failed, setFailed] = useState(false);

    // A failed sign-out says so and stays: on a shared computer, a page that looked signed out while the session lived on would leave the account open.
    const signOut = async (): Promise<void> => {
        setFailed(false);

        const result = await authClient.signOut().catch(() => undefined);

        if (result === undefined || result.error) {
            setFailed(true);

            return;
        }

        globalThis.location.assign("/auth/sign-in");
    };

    return (
        <div className="lanthari-theme min-h-dvh bg-background">
            <a className="sr-only z-50 rounded-sm bg-surface-inverse px-4 py-3 text-on-surface-inverse focus:not-sr-only focus:fixed focus:top-2 focus:left-4" href="#main">
                <Trans>Zum Inhalt springen</Trans>
            </a>
            <header className="border-b bg-card print:hidden">
                <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-4 md:px-8">
                    <Link className="inline-flex min-h-11 min-w-0 items-center" to="/client">
                        {branding ? <ReportBrand branding={branding} logoAlt={t`Logo`} /> : undefined}
                        {branding?.name ? undefined : <span className="font-display text-xl leading-tight font-medium [overflow-wrap:anywhere]">{organizationName ?? ""}</span>}
                    </Link>
                    <div className="flex flex-wrap items-center gap-3">
                        <LocaleSwitch />
                        <Button
                            onClick={() => {
                                void signOut();
                            }}
                            variant="outline"
                        >
                            <Trans>Abmelden</Trans>
                        </Button>
                    </div>
                </div>
                {failed ? (
                    <p className="mx-auto max-w-4xl px-4 pb-3 text-body-sm md:px-8" role="alert">
                        <Trans>Die Abmeldung hat nicht geklappt. Du bist noch angemeldet. Versuche es noch einmal.</Trans>
                    </p>
                ) : undefined}
            </header>
            <main className="mx-auto grid max-w-4xl content-start gap-8 px-4 py-8 outline-none md:px-8" id="main" tabIndex={-1}>
                {children}
            </main>
            <footer className="mx-auto flex max-w-4xl flex-wrap items-center gap-x-6 gap-y-1 px-4 pb-10 text-body-sm text-muted-foreground md:px-8">
                <span className="inline-flex items-center gap-2">
                    <Lantern />
                    <span translate="no">{madeWith(i18n)}</span>
                </span>
                <Link className="inline-flex min-h-9 items-center underline-offset-[0.2em] hover:underline print:hidden" to="/legal-notice">
                    <Trans>Impressum</Trans>
                </Link>
                <Link className="inline-flex min-h-9 items-center underline-offset-[0.2em] hover:underline print:hidden" to="/privacy">
                    <Trans>Datenschutz</Trans>
                </Link>
                <CookieSettingsButton className="inline-flex min-h-9 items-center underline-offset-[0.2em] hover:underline print:hidden" />
                <DeleteAccount className="inline-flex min-h-9 items-center underline-offset-[0.2em] hover:underline print:hidden" />
            </footer>
        </div>
    );
};

/** What a client sees once the server refuses them: the access ended, or the agency's plan no longer has it. */
export const ClientEnded = (): ReactNode => (
    <section aria-labelledby="ended-h" className="grid max-w-[65ch] gap-3">
        <h1 className="font-display text-[1.75rem] leading-[1.15] font-medium" id="ended-h">
            <Trans>Du hast hier keinen Zugang mehr</Trans>
        </h1>
        <p>
            <Trans>Der Zugang wurde beendet, oder der Tarif der Agentur enthält ihn nicht mehr. Wende dich an die Agentur, wenn du ihn wieder brauchst.</Trans>
        </p>
    </section>
);
