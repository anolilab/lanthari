import { Trans, useLingui } from "@lingui/react/macro";
import { createFileRoute, Link } from "@tanstack/react-router";

import { useMe } from "~/components/app/me-context";
import { useOrgData } from "~/components/app/org-data";
import { DashboardContent } from "~/components/app/dashboard";
import { PageHead } from "~/components/app/page-head";
import { buttonVariants } from "~/components/ui/button-variants";
import { usePaidPlansOnSale } from "~/hooks/use-paid-plans";
import { can } from "../../lunora/lib/permissions";

export const Route = createFileRoute("/_app/dashboard")({
    component: DashboardPage,
});

function DashboardPage() {
    const { orgRole } = useMe();
    const { limits, ready, sites } = useOrgData();
    const { t } = useLingui();
    const paidPlans = usePaidPlansOnSale();

    return (
        <>
            <PageHead
                action={
                    // An empty organisation gets the button in its empty state instead: one primary action per view. At the plan's
                    // limit the next step is a bigger plan, not a form that cannot work; none while no plan can be bought.
                    can(orgRole, "sites.create") && ready && sites.length > 0 ? (
                        sites.length >= limits.sites ? (
                            paidPlans ? (
                                <Link className={buttonVariants({ variant: "outline" })} to="/settings/billing">
                                    <Trans>Plan erweitern</Trans>
                                </Link>
                            ) : undefined
                        ) : (
                            <Link className={buttonVariants()} to="/sites/new">
                                <Trans>Website hinzufügen</Trans>
                            </Link>
                        )
                    ) : undefined
                }
                subtitle={
                    can(orgRole, "sites.create") ? undefined : can(orgRole, "runs.start") ? t`Websites legen Admins und Inhaber an.` : t`Du kannst hier alles lesen, aber nichts ändern.`
                }
                title={t`Übersicht`}
            />
            <DashboardContent />
        </>
    );
}
