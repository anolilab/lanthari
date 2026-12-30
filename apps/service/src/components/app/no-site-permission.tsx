import { Trans } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { PageHead } from "~/components/app/page-head";
import { buttonVariants } from "~/components/ui/button-variants";
import { Card } from "~/components/ui/card";

/** A page about adding websites, for a person who may not add any. */
export const NoSitePermission = ({ title }: { title: string }): ReactNode => (
    <>
        <PageHead title={title} />
        <Card className="items-start gap-3 px-6 py-8">
            <p className="font-semibold">
                <Trans>Dafür fehlt dir die Berechtigung.</Trans>
            </p>
            <p className="text-muted-foreground">
                <Trans>Websites legen Admins und Inhaber der Organisation an.</Trans>
            </p>
            <Link className={buttonVariants({ variant: "outline" })} to="/sites">
                <Trans>Zurück zu den Websites</Trans>
            </Link>
        </Card>
    </>
);
