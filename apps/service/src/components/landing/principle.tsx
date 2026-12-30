import { Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";

import { PAD, PageSheet, SheetHead } from "./page-sheet";

const Principle = ({ children, title }: { children: ReactNode; title: ReactNode }): ReactNode => (
    <article className={cn(PAD, "py-10 not-first:border-t min-[900px]:not-first:border-t-0 min-[900px]:not-first:border-l")}>
        <h3 className="font-title text-title font-semibold">{title}</h3>
        <p className="text-body-sm text-muted-foreground mt-2 max-w-72">{children}</p>
    </article>
);

/** The stance of the product: the headline says it in three short sentences, the three columns say what each one means. */
export const Principles = (): ReactNode => (
    <PageSheet aria-labelledby="principle-h" id="principle">
        <SheetHead
            dim={<Trans>Keine Rechtsberatung.</Trans>}
            id="principle-h"
            intro={<Trans>Lanthari beschreibt, was gesehen wurde, und nennt die Grundlage. Was daraus im Einzelfall folgt, beurteilt eine Fachperson.</Trans>}
            tag={<Trans>Prinzip</Trans>}
            title={<Trans>Beobachtung. Keine Punktzahl.</Trans>}
        />
        <div className="grid border-t min-[900px]:grid-cols-3">
            <Principle title={<Trans>Keine Punktzahl</Trans>}>
                <Trans>Ein Bericht zeigt Beobachtungen mit Schweregrad, kein Gütesiegel und keine Note.</Trans>
            </Principle>
            <Principle title={<Trans>Keine Rechtsberatung</Trans>}>
                <Trans>Der Bericht bewertet nicht, ob etwas im Einzelfall ein Rechtsverstoß ist.</Trans>
            </Principle>
            <Principle title={<Trans>Mit Grundlage und Verlauf</Trans>}>
                <Trans>Zu jeder Beobachtung steht die Grundlage, und jeder Lauf wird mit dem davor verglichen.</Trans>
            </Principle>
        </div>
    </PageSheet>
);
