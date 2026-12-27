import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * tailwind-merge has to know the type scale of DESIGN.md (`text-label`, `font-display`,
 * `tracking-label`, ...). Without it `text-label` and `text-primary-foreground` look like two text
 * colours and one of them is dropped.
 */
const twMerge = extendTailwindMerge({
    // A `leading-*` stays beside a later font size: in Tailwind 4 it sets the line height in either order.
    override: { conflictingClassGroups: { "font-size": [] } },
    extend: {
        theme: {
            font: ["display", "headline", "figure", "title", "body-md", "body-sm", "caption", "label", "table-head"],
            text: ["display", "headline", "figure", "title", "body-md", "body-sm", "caption", "label", "table-head", "mono"],
            tracking: ["display", "headline", "label", "table-head"],
        },
    },
});

export function cn(...inputs: ClassValue[]): string {
    return twMerge(clsx(inputs));
}
