import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { ScrollRow } from "./scroll-row";

/**
 * One part of a settings page: what it is for, in a title and a line of words, above the controls it holds (beside them once
 * the column is wide). The page is a stack of these, so each part answers one question and the reader can tell where one ends.
 * The margin on top keeps a part that was jumped to clear of the bars that stay at the top of the page.
 */
export const SettingsGroup = ({ children, description, id, title }: { children: ReactNode; description?: ReactNode; id: string; title: string }): ReactNode => (
    <section aria-labelledby={`${id}-h`} className="grid scroll-mt-28 gap-4 @min-[56rem]:grid-cols-[15rem_minmax(0,1fr)] @min-[56rem]:gap-10" id={id}>
        <div className="grid content-start gap-1">
            <h2 className="font-title text-title font-semibold" id={`${id}-h`}>
                {title}
            </h2>
            {description ? <p className="text-body-sm text-muted-foreground">{description}</p> : undefined}
        </div>
        <div className="grid max-w-[44rem] min-w-0 gap-4">{children}</div>
    </section>
);

/** The white sheet that holds the fields of a settings group. */
export const SettingsPanel = ({ children, className }: { children: ReactNode; className?: string }): ReactNode => (
    <div className={cn("bg-card grid gap-6 border p-6", className)}>{children}</div>
);

/** How far below the top of the screen a part counts as the one being read: under the two bars that stay there. */
const READING_LINE = 130;

/**
 * The parts of a long settings page as a row of tabs under the website's own: it stays at the top while the page scrolls and marks
 * the part being read. It sits next to the page's content inside the wrapper `SiteHead` makes (a sticky bar cannot leave its own
 * row of the page's grid), spans the sheet like the tabs above it, and scrolls sideways when it does not fit.
 */
export const SettingsAnchors = ({ items, label }: { items: readonly { id: string; label: string }[]; label: string }): ReactNode => {
    const ids = items.map((item) => item.id).join(",");
    const [active, setActive] = useState<string | undefined>(items[0]?.id);

    useEffect(() => {
        const parts = ids.split(",");
        const update = (): void => {
            const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
            const passed = parts.filter((id) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) <= READING_LINE);

            setActive(atEnd ? parts.at(-1) : (passed.at(-1) ?? parts[0]));
        };

        update();
        window.addEventListener("scroll", update, { passive: true });
        window.addEventListener("resize", update);

        return () => {
            window.removeEventListener("scroll", update);
            window.removeEventListener("resize", update);
        };
    }, [ids]);

    return (
        <nav aria-label={label} className="bg-card sticky top-11 z-20 col-[1/-1]! border-b print:hidden">
            <ScrollRow className="gap-6 px-4 md:px-8" current={active}>
                {items.map((item) => (
                    <a
                        aria-current={item.id === active ? "true" : undefined}
                        className="text-muted-foreground aria-[current=true]:border-foreground aria-[current=true]:text-foreground [@media(hover:hover)]:hover:text-foreground -mb-px inline-flex min-h-10 shrink-0 items-center border-b-2 border-transparent font-mono text-[0.65rem] font-semibold tracking-[0.1em] whitespace-nowrap uppercase"
                        href={`#${item.id}`}
                        key={item.id}
                    >
                        {item.label}
                    </a>
                ))}
            </ScrollRow>
        </nav>
    );
};
