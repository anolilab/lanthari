import { Trans } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { PageLink } from "~/components/pages/page-link";
import { buttonVariants } from "~/components/ui/button-variants";
import { Card } from "~/components/ui/card";

/** Carries the address through sign-up and organization creation, to the add-site form (`readRememberedAddress`). */
const rememberAddress = (host: string): void => {
    try {
        sessionStorage.setItem("lanthari:adresse", host);
    } catch {
        // private mode: the form just starts empty
    }
};

/** Under the result of a free check, for the person who ran it: the way on to regular checks. */
export const MonitorOffer = ({ host }: { host: string }): ReactNode => (
    <Card className="items-start gap-3 px-6 py-6 print:hidden">
        <p className="font-semibold">
            <Trans>Diese Website regelmäßig prüfen lassen?</Trans>
        </p>
        <p className="text-muted-foreground">
            <Trans>Mit einem kostenlosen Konto bestätigst du, dass {host} dir gehört. Danach prüft Lanthari jeden Monat und schickt dir per Mail, wie viel neu ist und wie viel behoben wurde.</Trans>
        </p>
        <div className="flex flex-wrap gap-3">
            <Link className={buttonVariants()} onClick={() => rememberAddress(host)} params={{ view: "sign-up" }} to="/auth/$view">
                <Trans>Website überwachen</Trans>
            </Link>
            <PageLink className={buttonVariants({ variant: "outline" })} hash="pricing" page="home">
                <Trans>Pläne ansehen</Trans>
            </PageLink>
        </div>
    </Card>
);
