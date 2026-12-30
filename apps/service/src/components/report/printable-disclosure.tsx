import type { ReactNode } from "react";

import { cn } from "~/lib/utils";

/**
 * A part of a finding that is folded away on screen and open in print. A closed `<details>` does not print in every browser, so the printout has its
 * own copy under a heading, and the two are told apart by `children(isPrint)`: the screen's copy may hold controls, the printed one never does.
 * `tone` is `link` for a summary that invites a click and `muted` for one that is only there when wanted; `className` is for the `<details>`;
 * `grid` lays the printed copy out as a grid with gaps, for a list of parts.
 */
export const PrintableDisclosure = ({
    children,
    className,
    grid = false,
    printHeading,
    summary,
    tone = "link",
}: {
    children: (isPrint: boolean) => ReactNode;
    className?: string;
    grid?: boolean;
    printHeading: ReactNode;
    summary: ReactNode;
    tone?: "link" | "muted";
}): ReactNode => (
    <>
        <details className={cn(className, "text-body-sm print:hidden")}>
            <summary
                className={
                    tone === "muted"
                        ? "text-muted-foreground w-fit cursor-pointer underline-offset-[0.2em] [@media(hover:hover)]:hover:underline"
                        : "text-link w-fit cursor-pointer font-semibold underline-offset-[0.2em] [@media(hover:hover)]:hover:underline"
                }
            >
                {summary}
            </summary>
            {children(false)}
        </details>
        <div className={grid ? "text-body-sm hidden gap-3 print:grid" : "text-body-sm hidden print:block"}>
            <h4 className={tone === "muted" ? "text-muted-foreground font-semibold" : "font-semibold"}>{printHeading}</h4>
            {children(true)}
        </div>
    </>
);
