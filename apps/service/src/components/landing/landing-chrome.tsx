import { Trans, useLingui } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useRef } from "react";

import { PageLink } from "~/components/pages/page-link";
import { authClient } from "~/auth-client";
import { buttonVariants } from "~/components/ui/button-variants";
import { Lantern } from "~/components/app/marks";
import { SERVICE_NAME } from "~/brand";
import { useHideOnScrollDown } from "~/hooks/use-hide-on-scroll-down";
import { brandHomeLabel } from "~/lib/intl/messages";
import { SIGNED_IN_HOME } from "~/lib/signed-in-redirect";
import { cn } from "~/lib/utils";

import { DesktopNav, MobileNav } from "./nav-menu";
import { SignUpLink } from "./sign-up-link";

export const Brand = ({ large = false }: { large?: boolean }): ReactNode => {
    const { i18n } = useLingui();

    return (
        <PageLink aria-label={brandHomeLabel(i18n)} className={cn("inline-flex min-h-11 items-center", large ? "gap-4" : "gap-2")} page="home">
            <Lantern className={large ? "h-28" : undefined} glow />
            <span className={cn("font-display leading-none font-semibold tracking-[-0.01em]", large ? "text-4xl" : "text-xl")} translate="no">
                {SERVICE_NAME}
            </span>
        </PageLink>
    );
};

export const SiteHeader = (): ReactNode => {
    const header = useRef<HTMLElement>(null);
    const bar = useRef<HTMLDivElement>(null);
    const { data: session } = authClient.useSession();

    useHideOnScrollDown(header);

    return (
        <header className="site-header max-w-sheet mx-auto w-full px-3 pt-3" ref={header}>
            <div
                className="bg-card grid min-h-15 grid-cols-[1fr_auto] items-center gap-2 border px-4 min-[375px]:gap-6 min-[375px]:px-6 min-[1200px]:grid-cols-[1fr_auto_1fr]"
                ref={bar}
            >
                <div className="col-start-1">
                    <Brand />
                </div>
                <div className="col-start-2 hidden min-[1200px]:block">
                    <DesktopNav anchor={bar} />
                </div>
                <div className="col-start-2 flex items-center justify-end gap-2 min-[375px]:gap-4 min-[1200px]:col-start-3">
                    {/* Until the session is read, and on the server, the visitor counts as signed out: most are. */}
                    {session ? (
                        <>
                            <Link className="text-body-sm inline-flex min-h-11 items-center px-1 font-medium hover:underline hover:underline-offset-4 min-[1200px]:hidden" to={SIGNED_IN_HOME}>
                                <Trans>Dashboard</Trans>
                            </Link>
                            <Link className={cn(buttonVariants({ size: "sm" }), "hidden min-[1200px]:inline-flex")} to={SIGNED_IN_HOME}>
                                <Trans>Dashboard</Trans>
                            </Link>
                        </>
                    ) : (
                        <>
                            <Link className="text-body-sm inline-flex min-h-11 items-center px-1 font-medium hover:underline hover:underline-offset-4" params={{ view: "sign-in" }} to="/auth/$view">
                                <Trans>Anmelden</Trans>
                            </Link>
                            <SignUpLink className={cn(buttonVariants({ size: "sm" }), "hidden min-[1200px]:inline-flex")}>
                                <Trans>Konto anlegen</Trans>
                            </SignUpLink>
                        </>
                    )}
                    <MobileNav />
                </div>
            </div>
        </header>
    );
};
