import type { ReactNode } from "react";

import { MeshGradient } from "~/components/dithercn/mesh-gradient";
import type { DitherPalette } from "~/lib/dither";
import { cn } from "~/lib/utils";

/** Paper first, then one colour per blob (up to five), read from the tokens in `lanthari-theme.css`. */
const PALETTE = [
    "--field-paper",
    "--field-candle",
    "--field-persimmon",
    "--field-vermilion",
    "--field-persimmon",
    "--field-candle",
] as const satisfies DitherPalette;

/**
 * The colour field of the public pages: drifting blobs of candle yellow, persimmon and vermilion on white, drawn as a dither. It sits behind the
 * parent's content, moves only while it is on screen, and holds still for a visitor who asked for less motion. With `fade` its top edge melts
 * into whatever is behind it, for a field that follows another section.
 */
export const DitherField = ({ blobs, fade = false, size }: { blobs?: 3 | 4 | 5; fade?: boolean; size?: number }): ReactNode => (
    <MeshGradient
        aria-hidden="true"
        blobs={blobs}
        className={cn("pointer-events-none absolute inset-0 -z-10", fade && "[mask-image:linear-gradient(to_bottom,transparent,black_220px)]")}
        palette={PALETTE}
        size={size}
        speed={0.6}
    />
);
