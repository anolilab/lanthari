import { Trans, useLingui } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon } from "lucide-react";
import type { ReactNode } from "react";

import { PageLink } from "~/components/pages/page-link";
import { CookieSettingsButton } from "~/components/app/cookie-settings-button";
import { LocaleSwitch } from "~/components/app/locale-switch";
import { cn } from "~/lib/utils";

import { Brand } from "./landing-chrome";
import { SkipLink } from "./public-frame";
import { PageSheet } from "./page-sheet";

/** The title of a page inside a `FocusFrame`: the headline's face, sized for a sheet one column wide. */
export const FOCUS_TITLE = "font-display text-[1.75rem] leading-[1.15] font-medium tracking-[-0.03em] text-balance";

const legalLink = "text-body-sm inline-flex min-h-9 items-center underline-offset-[0.2em] hover:underline";

/** The foot of the pages without footer columns: the legal links, centred on the canvas. */
export const LegalFooter = (): ReactNode => {
    const { t } = useLingui();

    return (
        <footer className="max-w-sheet mx-auto w-full px-3 pb-3 print:hidden">
            <nav aria-label={t`Rechtliches`} className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1 px-6 py-2">
                <Link className={legalLink} to="/legal-notice">
                    <Trans>Impressum</Trans>
                </Link>
                <Link className={legalLink} to="/privacy">
                    <Trans>Datenschutz</Trans>
                </Link>
                <Link className={legalLink} to="/terms">
                    <Trans>Nutzungsbedingungen</Trans>
                </Link>
                <CookieSettingsButton className={legalLink} />
            </nav>
        </footer>
    );
};

/**
 * The frame of a page that asks for one thing (sign in, accept an invitation, read a shared report): the public pages'
 * canvas and header bar, but no navigation and no footer columns, so the page stays focused. The brand and a visible
 * way back to the start page lead out; the footer keeps the legal links. One sheet carries the content: `wide` for a report,
 * narrow for a form, or `bare` for a page that brings its own cards. `branding` says whose page it is: the product's (the default), an agency's own, which leaves the product's
 * name and the way back out, or one not known yet (a shared report still loading), which leaves them out but keeps the row of the
 * way back, so the page does not move once it knows. Everything but the sheet is left out of a printout.
 */
export const FocusFrame = ({
    children,
    labelledBy,
    bare = false,
    branding = "product",
    wide = false,
}: {
    /** No sheet and no width limit but the canvas's: the page lays out its own cards (a shared report). */
    bare?: boolean;
    branding?: "agency" | "pending" | "product";
    children: ReactNode;
    labelledBy?: string;
    wide?: boolean;
}): ReactNode => {
    const unbranded = branding !== "product";

    return (
        <div className="lanthari-theme flex min-h-dvh flex-col">
            <SkipLink />
            <header className="max-w-sheet mx-auto w-full px-3 pt-3 print:hidden">
                <div className={cn("bg-card flex min-h-15 items-center gap-6 border px-6", unbranded ? "justify-end" : "justify-between")}>
                    {unbranded ? undefined : <Brand />}
                    <LocaleSwitch compact />
                </div>
            </header>
            <main className="max-w-sheet mx-auto w-full flex-1 p-3 print:p-0" id="main" tabIndex={-1}>
                <div className={cn("mx-auto grid w-full gap-3 print:max-w-none", bare ? "max-w-none" : wide ? "max-w-[55rem]" : "max-w-[30rem]")}>
                    {branding === "pending" ? <div aria-hidden="true" className="min-h-9 print:hidden" /> : undefined}
                    {unbranded ? undefined : (
                        <PageLink
                            className="text-label inline-flex min-h-9 items-center gap-2 justify-self-start font-semibold underline-offset-[0.2em] hover:underline print:hidden"
                            page="home"
                        >
                            <ArrowLeftIcon aria-hidden="true" className="size-4" />
                            <Trans>Zur Startseite</Trans>
                        </PageLink>
                    )}
                    {bare ? (
                        children
                    ) : (
                        <PageSheet aria-labelledby={labelledBy} className="px-6 py-10 min-[900px]:px-10 min-[900px]:py-12 print:p-0">
                            {children}
                        </PageSheet>
                    )}
                </div>
            </main>
            <LegalFooter />
        </div>
    );
};
