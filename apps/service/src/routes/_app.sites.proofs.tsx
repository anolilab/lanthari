import { useLingui } from "@lingui/react/macro";
import { createFileRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { can } from "../../lunora/lib/permissions";
import { useMe } from "~/components/app/me-context";
import { NoSitePermission } from "~/components/app/no-site-permission";
import { OpenProofs } from "~/components/app/open-proofs";
import { PageHead } from "~/components/app/page-head";

export const Route = createFileRoute("/_app/sites/proofs")({
    component: OpenProofsPage,
});

function OpenProofsPage(): ReactNode {
    const { orgRole } = useMe();
    const { t } = useLingui();
    const title = t`Offene Nachweise`;

    if (!can(orgRole, "verification.check")) {
        return <NoSitePermission title={title} />;
    }

    return (
        <>
            <PageHead subtitle={t`Zeig uns, dass diese Websites dir gehören. Ein Weg je Website genügt.`} title={title} />
            <OpenProofs />
        </>
    );
}
