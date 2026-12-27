import { CheckIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "~/lib/utils";

import { DitherField } from "./dither-field";

/** The padding inside a sheet, one value for every block so edges line up from the head down to the last row. */
export const PAD = "px-6 min-[900px]:px-14";

/** One white sheet on the grey canvas. Its head and rows are separated by hairlines. */
export const PageSheet = ({ className, ...props }: ComponentProps<"section">): ReactNode => (
    <section className={cn("bg-card scroll-mt-20", className)} {...props} />
);

/** The small square label above a headline ("Preise", "FAQ"). */
export const SheetTag = ({ children }: { children: ReactNode }): ReactNode => (
    <span className="bg-muted text-muted-foreground inline-block border px-2.5 py-1 text-xs leading-tight font-medium">{children}</span>
);

export const HEADLINE = "font-display text-[clamp(2rem,1.2rem+2.6vw,2.75rem)] leading-[1.08] font-medium tracking-[-0.035em] text-balance";

/**
 * The head of a sheet: a tag, a headline in two tones (the first line in ink, `dim` in grey) and a short text.
 * `center` stacks them in the middle, otherwise the text sits at the right edge.
 */
export const SheetHead = ({
    as: Heading = "h2",
    center = false,
    dim,
    id,
    intro,
    tag,
    title,
}: {
    /** `h1` when the head opens a page of its own. */
    as?: "h1" | "h2";
    center?: boolean;
    dim?: ReactNode;
    id: string;
    intro?: ReactNode;
    tag: ReactNode;
    title: ReactNode;
}): ReactNode => (
    <div
        className={cn(
            PAD,
            "grid gap-6 py-12 min-[900px]:py-14",
            center ? "justify-items-center text-center" : "min-[900px]:grid-cols-2 min-[900px]:items-end min-[900px]:gap-16",
        )}
    >
        <div className={cn("grid gap-6", center ? "justify-items-center" : "justify-items-start min-[900px]:gap-16")}>
            <SheetTag>{tag}</SheetTag>
            <Heading className={HEADLINE} id={id}>
                {title}
                {dim === undefined ? undefined : <span className="text-dim block">{dim}</span>}
            </Heading>
        </div>
        {intro === undefined ? undefined : (
            <p className={cn("text-muted-foreground max-w-104", center ? "" : "min-[900px]:justify-self-end min-[900px]:text-end")}>{intro}</p>
        )}
    </div>
);

/** A list whose marks are orange ticks. */
export const Ticks = ({ className, ...props }: ComponentProps<"ul">): ReactNode => (
    <ul className={cn("text-body-sm text-muted-foreground grid gap-2.5", className)} {...props} />
);

export const Tick = ({ children }: { children: ReactNode }): ReactNode => (
    <li className="flex items-baseline gap-3">
        <CheckIcon aria-hidden="true" className="text-tick size-4 shrink-0 translate-y-[0.2em]" strokeWidth={2} />
        <span>{children}</span>
    </li>
);

/** How many blobs a tone has and how large they are, so neighbouring fields do not look alike. */
const BLOBS = { default: { blobs: 4, size: 0.6 }, mist: { blobs: 5, size: 0.5 }, top: { blobs: 3, size: 0.75 } } as const;

/** A dithered colour field that carries a product window. The paper colour shows until the first frame is drawn. */
export const Photo = ({ children, className, tone = "default", ...props }: ComponentProps<"div"> & { tone?: keyof typeof BLOBS }): ReactNode => (
    <div className={cn("relative isolate bg-(--field-paper)", className)} {...props}>
        <DitherField {...BLOBS[tone]} />
        {children}
    </div>
);

/** A product window, drawn in HTML so its words stay translatable and its numbers stay an example. */
export const Win = ({ className, ...props }: ComponentProps<"figure">): ReactNode => (
    <figure className={cn("bg-card text-body-sm m-0 border shadow-[0_24px_60px_-24px_rgb(60_30_10/0.4)]", className)} {...props} />
);

export const WinBar = ({ children }: { children: ReactNode }): ReactNode => <div className="flex items-center gap-3 border-b px-4 py-2.5">{children}</div>;
