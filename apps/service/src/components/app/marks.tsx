import { Trans } from "@lingui/react/macro";
import { useId } from "react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";

import { BODY, EYES, FLAME, LANTERN_VIEWBOX } from "./lantern-shapes";

/** The flame's colours, hottest at the base: candle yellow, persimmon, vermilion at the tips. */
const FLAME_STOPS = [
    ["0", "var(--field-vermilion)"],
    ["0.5", "var(--field-persimmon)"],
    ["1", "var(--field-candle)"],
] as const;
/** The middle of the flame, which the hot core shrinks towards. */
const FLAME_CENTRE = "translate(150 291) scale(0.8) translate(-150 -291)";

/**
 * The mark: a soot-black spirit with two narrowed eyes, wrapped in a flame, the spirit of the lantern. Traced from a drawing
 * (`lantern-shapes.ts`). Decorative: the wordmark or an `aria-label` next to it carries the name. The favicon and app icons in
 * `public/` are drawn from the same shapes. With `glow` the flame sways and flickers around a brighter core and the eyes blink,
 * driven by `brand.css`.
 */
export const Lantern = ({ className = "h-10", glow = false }: { className?: string; glow?: boolean }): ReactNode => {
    const gradient = useId();

    return (
        <svg aria-hidden="true" className={cn(glow && "lantern-glow", className, "w-auto")} focusable="false" viewBox={LANTERN_VIEWBOX}>
            <defs>
                <linearGradient gradientUnits="userSpaceOnUse" id={gradient} x1="0" x2="0" y1="8" y2="468">
                    {FLAME_STOPS.map(([offset, colour]) => (
                        <stop key={offset} offset={offset} style={{ stopColor: colour }} />
                    ))}
                </linearGradient>
            </defs>
            {FLAME.map((d) => (
                <path className="lantern-flame" d={d} fill={`url(#${gradient})`} fillRule="evenodd" key={d} />
            ))}
            {FLAME.map((d) => (
                <path className="lantern-core fill-(--field-candle)" d={d} fillOpacity="0.85" fillRule="evenodd" key={d} transform={FLAME_CENTRE} />
            ))}
            {BODY.map((d) => (
                <path className="fill-foreground" d={d} fillRule="evenodd" key={d} />
            ))}
            {EYES.map((d) => (
                <path className="lantern-eye fill-[#f1e5dc]" d={d} fillRule="evenodd" key={d} />
            ))}
        </svg>
    );
};

export type Severity = "hoch" | "mittel" | "niedrig" | "pause" | "wait";

/**
 * Severity by shape as well as by word, in ink only: the warm colours of the brand never mean a finding
 * (▲ hoch, ◆ mittel, ○ niedrig, ▪ pausiert, three dots for waiting).
 */
export const SeverityMark = ({ level }: { level: Severity }): ReactNode => (
    <svg aria-hidden="true" className="text-foreground size-3 shrink-0" focusable="false" viewBox="0 0 16 16">
        {level === "hoch" ? <path d="M8 2.2L14.2 13.4H1.8z" fill="currentColor" /> : undefined}
        {level === "mittel" ? <path d="M8 1.8L14.2 8 8 14.2 1.8 8z" fill="currentColor" /> : undefined}
        {level === "niedrig" ? <circle cx="8" cy="8" fill="none" r="5" stroke="currentColor" strokeWidth="1.8" /> : undefined}
        {level === "pause" ? <rect fill="none" height="10" stroke="currentColor" strokeWidth="1.8" width="10" x="3" y="3" /> : undefined}
        {level === "wait" ? (
            <>
                <circle cx="3.5" cy="8" fill="currentColor" r="1.6" />
                <circle cx="8" cy="8" fill="currentColor" r="1.6" />
                <circle cx="12.5" cy="8" fill="currentColor" r="1.6" />
            </>
        ) : undefined}
    </svg>
);

/** "hinter dem Login": the mark of an observation about a page that was read with the site's test account. */
export const BehindLoginMark = (): ReactNode => (
    <>
        {" · "}
        <Trans>hinter dem Login</Trans>
    </>
);

/** The number of a step in a numbered list: a black square with the figure in it. Decorative, the list carries the order. */
export const StepNumber = ({ children, className }: { children: ReactNode; className?: string }): ReactNode => (
    <span aria-hidden="true" className={cn("bg-foreground text-background grid size-7 place-items-center font-mono text-xs font-bold", className)}>
        {children}
    </span>
);
