import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";

/**
 * A row of tabs or filters that scrolls sideways when it does not fit. An edge fades while more lies beyond it (`fade-x` in
 * `globals.css`), and the entry marked with `aria-current` is brought into the row: at once when the page opens, gliding when
 * another one becomes `current`. Without that, the open tab could lie outside a phone's screen.
 */
export const ScrollRow = ({ children, className, current }: { children: ReactNode; className?: string; current: string | undefined }): ReactNode => {
    const row = useRef<HTMLDivElement>(null);
    const opened = useRef(false);

    useEffect(() => {
        const marked = row.current?.querySelector<HTMLElement>("[aria-current]:not([aria-current=false])");

        if (row.current && marked) {
            const still = !opened.current || globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;

            // Only the row moves: `scrollIntoView` would scroll the page too.
            row.current.scrollTo({ behavior: still ? "instant" : "smooth", left: marked.offsetLeft - (row.current.clientWidth - marked.clientWidth) / 2 });
        }

        opened.current = true;
    }, [current]);

    return (
        <div className={cn("fade-x relative flex overflow-x-auto", className)} ref={row}>
            {children}
        </div>
    );
};
