import { Trans, useLingui } from "@lingui/react/macro";
import type { CSSProperties, ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { useCopied } from "~/lib/clipboard";
import { copyLabel, shotAlt } from "~/lib/intl/messages";
import type { ReportFinding, ReportLocation } from "../../../lunora/lib/report";
import { PrintableDisclosure } from "./printable-disclosure";

/** How long "Kopiert" stays on a button. */
const COPIED_MS = 2000;

interface PagePlaces {
    /** Each element with its position in the whole list. */
    elements: { location: ReportLocation; position: number }[];
    page: string;
}

/** The places in page order, each page once with the elements on it: the engine sends them by page and position. */
const byPage = (locations: ReadonlyArray<ReportLocation>): PagePlaces[] => {
    const pages: PagePlaces[] = [];

    for (const [position, location] of locations.entries()) {
        const last = pages.at(-1);

        if (last?.page === location.page) {
            last.elements.push({ location, position });
        } else {
            pages.push({ elements: [{ location, position }], page: location.page });
        }
    }

    return pages;
};

/** A page address as a link when it is an http(s) address, and as plain text otherwise: it comes from the checked website's pages and is never trusted as a link target. */
const PageAddress = ({ page }: { page: string }): ReactNode =>
    URL.canParse(page) && ["http:", "https:"].includes(new URL(page).protocol) ? (
        <a className="text-link underline underline-offset-[0.2em]" href={page} rel="noreferrer noopener">
            {page}
        </a>
    ) : (
        page
    );

/**
 * The picture of an element: a fixed box of the picture's own shape, so nothing moves when it arrives; loaded only when it comes into view, which
 * a closed list never does. Its text names the page and the finding. It is the checked website's own content, so it is shown small in print.
 * The copy for print sits in a block that is not displayed on screen, where a lazy image may never load before the page is printed: it loads at once, at low priority.
 */
const Shot = ({ image, isPrint, page, src, title }: { image: NonNullable<ReportLocation["image"]>; isPrint?: boolean | undefined; page: string; src: string; title: string }): ReactNode => {
    const { i18n } = useLingui();

    return (
        <img
            alt={shotAlt(i18n, page, title)}
            className="bg-tint h-auto w-full max-w-[min(100%,var(--shot-width))] border print:max-w-48"
            decoding="async"
            fetchPriority={isPrint === true ? "low" : undefined}
            height={image.height}
            loading={isPrint === true ? "eager" : "lazy"}
            src={src}
            style={{ "--shot-width": `${String(image.width)}px`, aspectRatio: `${String(image.width)} / ${String(image.height)}` } as CSSProperties}
            width={image.width}
        />
    );
};

/** `copied` is the position of the element whose selector was copied: the same selector is on many pages (a header, a footer), and only the button that was clicked answers. */
const Places = ({
    copied,
    isPrint,
    locations,
    onCopy,
    shotUrl,
    title,
}: {
    copied?: number | false;
    isPrint?: boolean | undefined;
    locations: ReadonlyArray<ReportLocation>;
    onCopy?: ((position: number) => void) | undefined;
    shotUrl?: ((id: string) => string) | undefined;
    title: string;
}): ReactNode => {
    const { i18n } = useLingui();

    return (
        <ul className="grid gap-3">
            {byPage(locations).map(({ elements, page }) => (
                <li className="grid gap-2 print:break-inside-avoid" key={page}>
                    <p className="text-caption font-mono font-bold [overflow-wrap:anywhere]">
                        <PageAddress page={page} />
                    </p>
                    <ul className="grid gap-2 border-l-2 pl-3">
                        {elements.map(({ location, position }) => (
                            <li className="grid gap-1 print:break-inside-avoid" key={position}>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                    <code className="text-caption min-w-0 flex-1 basis-60 font-mono [overflow-wrap:anywhere]">{location.selector}</code>
                                    {onCopy === undefined ? undefined : (
                                        <Button
                                            aria-label={copyLabel(i18n, location.selector, copied === position)}
                                            className="print:hidden"
                                            onClick={() => onCopy(position)}
                                            size="xs"
                                            variant="outline"
                                        >
                                            {copied === position ? <Trans>Kopiert</Trans> : <Trans>Kopieren</Trans>}
                                        </Button>
                                    )}
                                </div>
                                {location.image === undefined || shotUrl === undefined ? undefined : (
                                    <Shot image={location.image} isPrint={isPrint} page={location.page} src={shotUrl(location.image.id)} title={title} />
                                )}
                                {location.snippet === undefined ? undefined : (
                                    <pre className="bg-tint text-caption rounded-sm p-3 font-mono break-words whitespace-pre-wrap">
                                        <code>{location.snippet}</code>
                                    </pre>
                                )}
                            </li>
                        ))}
                    </ul>
                </li>
            ))}
        </ul>
    );
};

/**
 * Where a finding happened: the elements on their pages, each with its selector, a button to copy it, and the start of its markup.
 * The list is collapsed on screen and open in print (a closed `<details>` does not print, so the printout has its own copy of the list
 * without the buttons). When the engine's list is cut, it says how many of how many are shown. A finding without places shows nothing.
 * Selectors and snippets are text from the checked website, shown as text and never as markup.
 */
export const FindingLocations = ({ finding, shotUrl }: { finding: ReportFinding; shotUrl?: ((id: string) => string) | undefined }): ReactNode => {
    const [copied, copySelector] = useCopied<number>(COPIED_MS);
    const locations = finding.locations ?? [];

    if (locations.length === 0) {
        return undefined;
    }

    const hasShots = shotUrl !== undefined && locations.some((location) => location.image !== undefined);
    const shown = locations.length;
    const total = Math.max(finding.locationsTotal ?? shown, shown);
    const copy = (position: number): void => {
        void copySelector(locations[position]?.selector ?? "", position);
    };

    const heading = total > shown ? <Trans>Betroffene Stellen ({shown} von {total})</Trans> : <Trans>Betroffene Stellen ({shown})</Trans>;
    const shotNote = hasShots ? (
        <p className="text-muted-foreground">
            <Trans>Die Bilder sind Ausschnitte der geprüften Seite und zeigen deren Inhalt. Eingabefelder sind abgedeckt.</Trans>
        </p>
    ) : undefined;

    return (
        <PrintableDisclosure grid printHeading={heading} summary={heading}>
            {(isPrint) =>
                isPrint ? (
                    <>
                        {shotNote}
                        <Places isPrint locations={locations} shotUrl={shotUrl} title={finding.title} />
                    </>
                ) : (
                    <div className="mt-2 grid gap-3">
                        {total > shown ? (
                            <p className="text-muted-foreground">
                                <Trans>Gezeigt werden {shown} von {total} Stellen.</Trans>
                            </p>
                        ) : undefined}
                        {shotNote}
                        <Places copied={copied} locations={locations} onCopy={copy} shotUrl={shotUrl} title={finding.title} />
                        <span aria-live="polite" className="sr-only" role="status">
                            {copied === false ? undefined : <Trans>In die Zwischenablage kopiert.</Trans>}
                        </span>
                    </div>
                )
            }
        </PrintableDisclosure>
    );
};
