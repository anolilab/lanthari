import { Plural, Trans } from "@lingui/react/macro";
import type { ReactNode } from "react";

import type { Coverage } from "../../../lunora/lib/a11y-rotation";

/*
 * What part of a website the accessibility step has covered, said only as far as the stored data holds. A site whose pages rotate says how
 * many of the pages of its page list (at most the plan's) some check has scanned. Any other site, and one whose page list is not known, says
 * what its latest check scanned, and nothing when that is not known: a figure for the whole site would claim more than the checks read.
 */

/** What the coverage figure leaves out, said apart so it is not taken for the whole list: pages on another site, which the browser scan never reads, and pages that did not answer at several checks in a row and are left out for a while. */
const LeftOutNotes = ({ coverage }: { coverage: Coverage }): ReactNode => (
    <>
        {coverage.offSite === undefined ? undefined : (
            <p className="text-body-sm text-muted-foreground">
                <Trans>
                    <Plural one="# Seite der Seitenliste liegt auf einer anderen Domain und wird nicht geprüft" other="# Seiten der Seitenliste liegen auf einer anderen Domain und werden nicht geprüft" value={coverage.offSite} />
                </Trans>
            </p>
        )}
        {coverage.unreachable === undefined ? undefined : (
            <p className="text-body-sm text-muted-foreground">
                <Trans>
                    <Plural one="# Seite war bei mehreren Prüfungen nicht erreichbar und wird vorerst übersprungen" other="# Seiten waren bei mehreren Prüfungen nicht erreichbar und werden vorerst übersprungen" value={coverage.unreachable} />
                </Trans>
            </p>
        )}
    </>
);

/** The line of a website's overview; nothing while the site has no record yet. */
export const A11yCoverageLine = ({ coverage, lastRunScanned }: { coverage: Coverage | undefined; lastRunScanned: number | undefined }): ReactNode => {
    if (coverage === undefined) {
        return undefined;
    }

    const note = <LeftOutNotes coverage={coverage} />;

    if (coverage.total !== undefined) {
        return (
            <>
                <p className="text-body-sm text-muted-foreground">
                    <Trans>
                        Barrierefreiheit: {coverage.scanned} von {coverage.total} Seiten bisher geprüft
                    </Trans>
                </p>
                {note}
            </>
        );
    }

    return lastRunScanned === undefined ? (
        note
    ) : (
        <>
            <p className="text-body-sm text-muted-foreground">
                <Trans>
                    Barrierefreiheit: <Plural one="# Seite" other="# Seiten" value={lastRunScanned} /> im letzten Lauf
                </Trans>
            </p>
            {note}
        </>
    );
};

/** The line of a run's report: the pages its accessibility step scanned; nothing for a check whose browser scan did not run or that was made before it was kept. */
export const A11yRunLine = ({ scanned }: { scanned: number | undefined }): ReactNode =>
    scanned === undefined ? undefined : (
        <p className="text-body-sm text-muted-foreground mb-4">
            <Trans>
                Barrierefreiheit, in diesem Lauf: <Plural one="# Seite" other="# Seiten" value={scanned} />
            </Trans>
        </p>
    );
