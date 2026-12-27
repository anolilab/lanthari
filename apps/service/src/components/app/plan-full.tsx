import { Plural, Trans } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { buttonVariants } from "~/components/ui/button-variants";
import { Card } from "~/components/ui/card";
import { usePaidPlansOnSale } from "~/hooks/use-paid-plans";

/** Instead of a form that adds websites, when the plan has no room for another one. */
export const PlanFull = ({ limit, planName }: { limit: number; planName: string }): ReactNode => {
    const paidPlans = usePaidPlansOnSale();

    return (
        <Card className="items-start gap-3 px-6 py-6">
            <p className="font-semibold">
                <Trans>
                    Der Plan {planName} erlaubt höchstens <Plural one="# Website" other="# Websites" value={limit} />.
                </Trans>
            </p>
            <p className="text-muted-foreground">
                {paidPlans ? (
                    <Trans>Mit einem größeren Plan kommen mehr dazu. Oder entferne eine Website, die du nicht mehr brauchst.</Trans>
                ) : (
                    <Trans>Größere Pläne kommen später. Bis dahin kannst du eine Website entfernen, die du nicht mehr brauchst.</Trans>
                )}
            </p>
            <div className="flex flex-wrap gap-3">
                {paidPlans ? (
                    <Link className={buttonVariants()} to="/settings/billing">
                        <Trans>Plan erweitern</Trans>
                    </Link>
                ) : undefined}
                <Link className={buttonVariants({ variant: paidPlans ? "outline" : "default" })} to="/sites">
                    <Trans>Zu den Websites</Trans>
                </Link>
            </div>
        </Card>
    );
};
