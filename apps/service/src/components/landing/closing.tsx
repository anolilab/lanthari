import { Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";

import { CheckForm } from "./check-form";
import { PAD, PageSheet } from "./page-sheet";
import { ReportExcerpt } from "./report-excerpt";
import { SignUpLink } from "./sign-up-link";

/** The page's last word: the free check once more, for a visitor who read to the end, with a look at the report it ends in, and the way to an account. */
export const ClosingCall = (): ReactNode => (
    <PageSheet aria-labelledby="closing-h">
        <div className="grid min-[900px]:grid-cols-2">
            <div className={cn(PAD, "grid content-center justify-items-start gap-5 py-14 min-[900px]:py-20 min-[900px]:pe-10")}>
                <h2
                    className="font-display text-[clamp(2.25rem,1.4rem+3.4vw,3.5rem)] leading-[1.05] font-medium tracking-[-0.04em] text-balance"
                    id="closing-h"
                >
                    <Trans>Sieh nach,</Trans>
                    <span className="text-dim block">
                        <Trans>was deine Website heute tut.</Trans>
                    </span>
                </h2>
                <p className="text-muted-foreground max-w-lg">
                    <Trans>
                        Ein Bericht über Einwilligung, Impressum und Datenschutz, Barrierefreiheit, Shop-Pflichten sowie Suche und Technik, mit der Grundlage zu
                        jeder Beobachtung.
                    </Trans>
                </p>
                <CheckForm className="mt-2" />
                <p className="text-caption text-muted-foreground">
                    <Trans>
                        Oder gleich{" "}
                        <SignUpLink className="text-foreground underline decoration-[max(1px,0.08em)] underline-offset-[0.2em]">ein Konto anlegen</SignUpLink>.
                    </Trans>
                </p>
            </div>
            <ReportExcerpt />
        </div>
    </PageSheet>
);
