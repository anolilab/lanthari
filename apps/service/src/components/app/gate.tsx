import { Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { LegalFooter } from "~/components/landing/focus-frame";
import { Brand } from "~/components/landing/landing-chrome";
import { Photo, SheetTag } from "~/components/landing/page-sheet";
import { SkipLink } from "~/components/landing/public-frame";
import { LocaleSwitch } from "./locale-switch";
import { Lantern } from "./marks";
import { SERVICE_NAME } from "~/brand";

/**
 * The screens before the app: no organisation yet, or none chosen. The public header bar on top, then two panes: the
 * colour field with the product's mark in a window, and a white sheet with the question and what the visitor can do about it.
 * Below 900px only the sheet is left. Without a `title` the sheet carries no heading of its own: the screens of the sign-in kit bring theirs.
 */
export const Gate = ({ children, eyebrow, title }: { children: ReactNode; eyebrow?: ReactNode; title?: ReactNode }): ReactNode => (
    <div className="lanthari-theme flex min-h-dvh flex-col">
        <SkipLink />
        <header className="max-w-sheet mx-auto w-full px-3 pt-3">
            <div className="bg-card flex min-h-15 items-center justify-between border px-4 min-[375px]:px-6">
                <Brand />
                <LocaleSwitch compact />
            </div>
        </header>
        <main className="max-w-sheet mx-auto grid w-full flex-1 gap-3 p-3 min-[900px]:grid-cols-[5fr_6fr]">
            <Photo className="hidden min-h-[34rem] place-items-center p-8 min-[900px]:grid">
                <div className="bg-card grid justify-items-center gap-1 border px-10 py-8 text-center shadow-[0_24px_60px_-24px_rgb(60_30_10/0.4)]">
                    <Lantern className="mb-3 h-24" glow />
                    <p className="font-display text-xl font-semibold tracking-[-0.01em]" translate="no">
                        {SERVICE_NAME}
                    </p>
                    <p className="text-body-sm text-muted-foreground">
                        <Trans>Website-Check mit Verlauf</Trans>
                    </p>
                </div>
            </Photo>
            <section className="bg-card flex flex-col" id="main" tabIndex={-1}>
                {title === undefined ? undefined : (
                    <div className="px-6 pt-10 pb-7 min-[900px]:px-12 min-[900px]:pt-11">
                        {eyebrow === undefined ? undefined : <SheetTag>{eyebrow}</SheetTag>}
                        <h1 className="font-display mt-4 text-[clamp(2rem,1.2rem+2.6vw,2.5rem)] leading-[1.05] font-medium tracking-[-0.04em] text-balance">
                            {title}
                        </h1>
                    </div>
                )}
                {children}
            </section>
        </main>
        <LegalFooter />
    </div>
);

/** The paragraph under the title and, below it, a place for the one action. */
export const GateBody = ({ children }: { children: ReactNode }): ReactNode => (
    <div className="grid justify-items-start gap-4 px-6 pb-8 min-[900px]:px-12">{children}</div>
);

/** The foot of the sheet, separated by a hairline: the way out and, for a platform admin, the way to the administration. */
export const GateFoot = ({ children }: { children: ReactNode }): ReactNode => (
    <div className="mt-auto flex flex-wrap items-center gap-x-6 gap-y-2 border-t px-6 py-4 min-[900px]:px-12">{children}</div>
);
