import { useLingui } from "@lingui/react/macro";
import { createFileRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { can } from "../../lunora/lib/permissions";
import { useMe } from "~/components/app/me-context";
import { NoSitePermission } from "~/components/app/no-site-permission";
import { PageHead } from "~/components/app/page-head";
import { SiteImport } from "~/components/app/site-import";

export const Route = createFileRoute("/_app/sites/import")({
    component: SiteImportPage,
});

function SiteImportPage(): ReactNode {
    const { orgRole } = useMe();
    const { t } = useLingui();
    const title = t`Mehrere Websites hinzufügen`;

    if (!can(orgRole, "sites.create")) {
        return <NoSitePermission title={title} />;
    }

    return (
        <>
            <PageHead subtitle={t`Schritt 1 von 2: die Liste. Danach bekommst du für jede Website einen Code, mit dem du zeigst, dass sie dir gehört.`} title={title} />
            <SiteImport />
        </>
    );
}
