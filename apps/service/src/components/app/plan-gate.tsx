import { Trans } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { PaidPlansNote } from "~/components/paid-plans-note";
import { buttonVariants } from "~/components/ui/button-variants";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { usePaidPlansOnSale } from "~/hooks/use-paid-plans";

/** The way to the plans, under the sentence that says what a plan adds. While none can be bought it says so first. */
export const PlansLink = (): ReactNode => {
    const paidPlans = usePaidPlansOnSale();

    return (
        <>
            {paidPlans ? undefined : (
                <p className="text-body-sm text-muted-foreground">
                    <PaidPlansNote audience="app" />
                </p>
            )}
            <p>
                <Link className={buttonVariants({ variant: "outline" })} to="/settings/billing">
                    <Trans>Pläne ansehen</Trans>
                </Link>
            </p>
        </>
    );
};

/** What a settings page shows in place of a feature the plan does not have: which plan has it (`title`), what it adds (`children`), and the way to the plans. */
export const PlanGate = ({ children, className, id, title }: { children: ReactNode; className?: string; id: string; title: ReactNode }): ReactNode => (
    <Card aria-labelledby={id} className={className} role="region">
        <CardHeader>
            <CardTitle className="font-title text-title font-semibold" id={id}>
                {title}
            </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
            <p className="max-w-[65ch] text-body-sm">{children}</p>
            <PlansLink />
        </CardContent>
    </Card>
);
