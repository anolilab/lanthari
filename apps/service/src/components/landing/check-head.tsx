import type { ReactNode } from "react";

import { cn } from "~/lib/utils";

import { HEADLINE, PAD, PageSheet, SheetTag } from "./page-sheet";

/**
 * The head of a page around the free check: the tag, the headline (with `dim` as its grey second line), the intro and the form on the left,
 * and `aside`, a colour field with a window, on the right. On a phone the field follows the form. `children` is the form and its notes.
 */
export const CheckHead = ({
    aside,
    children,
    dim,
    id,
    intro,
    tag,
    title,
}: {
    aside: ReactNode;
    children: ReactNode;
    dim?: ReactNode;
    id: string;
    intro: ReactNode;
    tag: ReactNode;
    title: ReactNode;
}): ReactNode => (
    <PageSheet aria-labelledby={id}>
        <div className="grid grid-cols-[minmax(0,1fr)] min-[900px]:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
            <div className={cn(PAD, "grid grid-cols-[minmax(0,1fr)] content-center justify-items-start gap-5 py-12 min-[900px]:py-16 min-[900px]:pe-6")}>
                <SheetTag>{tag}</SheetTag>
                <h1 className={cn(HEADLINE, "[overflow-wrap:anywhere]")} id={id}>
                    {title}
                    {dim === undefined ? undefined : <span className="text-dim block">{dim}</span>}
                </h1>
                <p className="text-muted-foreground max-w-xl">{intro}</p>
                {children}
            </div>
            {aside}
        </div>
    </PageSheet>
);
