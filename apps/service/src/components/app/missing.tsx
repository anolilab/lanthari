import { Trans, useLingui } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { buttonVariants } from "~/components/ui/button-variants";
import { PageHead } from "./page-head";

/**
 * A website or a check that is not there (deleted, another organisation's, or a mistyped address), inside the frame: says
 * so and leads back to the list. The server answers the same for "not yours" and "gone", so this page does too.
 */
export const Missing = ({ kind }: { kind: "run" | "site" }): ReactNode => {
    const { t } = useLingui();

    return (
        <>
            <PageHead title={kind === "site" ? t`Website nicht gefunden` : t`Prüfung nicht gefunden`} />
            <div className="grid max-w-[65ch] gap-4">
                <p>
                    {kind === "site" ? (
                        <Trans>Diese Website gibt es in dieser Organisation nicht, oder nicht mehr. Vielleicht wurde sie entfernt, oder sie gehört zu einer anderen Organisation.</Trans>
                    ) : (
                        <Trans>Diese Prüfung gibt es in dieser Organisation nicht, oder nicht mehr. Ältere Prüfungen werden nach der Aufbewahrungszeit des Tarifs gelöscht.</Trans>
                    )}
                </p>
                <p>
                    <Link className={buttonVariants({ variant: "outline" })} to="/sites">
                        <Trans>Zu den Websites</Trans>
                    </Link>
                </p>
            </div>
        </>
    );
};

/** While a page's data is on its way: the page header's height and a quiet line, so nothing jumps when it arrives. */
export const Loading = (): ReactNode => (
    <div aria-busy="true" className="col-[1/-1]! min-h-[6.75rem] border-b px-4 py-5 text-body-sm text-muted-foreground md:px-8">
        <Trans>Lädt …</Trans>
    </div>
);
