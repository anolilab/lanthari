import { Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { SiteHeader } from "./landing-chrome";
import { SiteFooter } from "./site-footer";

export const SkipLink = (): ReactNode => (
    <a
        className="bg-surface-inverse text-on-surface-inverse absolute -top-16 left-4 z-(--z-skip-link) px-4 py-3 focus-visible:top-2 focus-visible:outline-white"
        href="#main"
    >
        <Trans>Zum Inhalt springen</Trans>
    </a>
);

/**
 * The frame of every public page: the skip link, the header, one main column of sheets on the grey canvas, and the footer.
 * `.lanthari-theme` scopes the look (see `styles/lanthari-theme.css`); the signed-in app does not carry it.
 */
export const PublicFrame = ({ children }: { children: ReactNode }): ReactNode => (
    <div className="lanthari-theme min-h-dvh">
        <SkipLink />
        <SiteHeader />
        <main className="max-w-sheet mx-auto grid w-full gap-3 p-3" id="main" tabIndex={-1}>
            {children}
        </main>
        <SiteFooter />
    </div>
);
