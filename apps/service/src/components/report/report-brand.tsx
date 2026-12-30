import type { ReactNode } from "react";

import { isLogoSrc } from "../../../lunora/lib/logo";
import type { Branding } from "../../../lunora/lib/logo";

/**
 * The agency's name and logo at the head of a report. The logo is only ever the `src` of an `<img>`: a browser does not run
 * an image's scripts, and nothing from the stored value reaches the DOM as markup. A value that is not the data URL the server
 * writes is not rendered at all. Free of message macros, so a test can render it on its own.
 */
export const ReportBrand = ({ branding, logoAlt }: { branding: Branding | null | undefined; logoAlt: string }): ReactNode => {
    if (!branding) {
        return undefined;
    }

    const logo = isLogoSrc(branding.logo) ? branding.logo : undefined;

    if (logo === undefined && !branding.name) {
        return undefined;
    }

    return (
        <div className="flex min-w-0 items-center gap-4" data-report-brand="">
            {/* Shown within 600 x 200 px, whatever size the file has; with a name beside it the image adds nothing for a screen reader. */}
            {logo === undefined ? undefined : <img alt={branding.name ? "" : logoAlt} className="block h-auto max-h-[200px] w-auto max-w-[min(600px,60%)] object-contain" src={logo} />}
            {branding.name ? <p className="font-display text-xl leading-tight font-medium [overflow-wrap:anywhere]">{branding.name}</p> : undefined}
        </div>
    );
};
