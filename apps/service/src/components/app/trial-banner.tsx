import { Trans, useLingui } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { usePaidPlansOnSale } from "~/hooks/use-paid-plans";
import { trialUntil } from "~/lib/intl/messages";
import { useNow } from "~/lib/use-debounced";
import { useOrgData } from "./org-data";

/** How often the banner checks whether the trial has ended. */
const CLOCK_TICK_MS = 60_000;

/**
 * The line above every page while the Pro trial runs: until when, and the way to a plan, or to what follows while none can be bought. Gone once the end has passed, even
 * when the live answer has not been refreshed yet.
 */
export const TrialBanner = (): ReactNode => {
    const { i18n } = useLingui();
    const { trialEndsAt } = useOrgData();
    const now = useNow(CLOCK_TICK_MS);
    const paidPlans = usePaidPlansOnSale();

    if (trialEndsAt === undefined || now >= trialEndsAt) {
        return undefined;
    }

    const day = i18n.date(new Date(trialEndsAt), { dateStyle: "medium", timeZone: "Europe/Berlin" });

    return (
        <p
            className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b bg-card px-4 py-2 text-body-sm md:px-8"
            role="status"
        >
            <b className="font-semibold">{trialUntil(i18n, day)}</b>
            <Link className="text-link underline underline-offset-[0.2em] [@media(hover:hover)]:hover:text-foreground" to="/settings/billing">
                {paidPlans ? <Trans>Plan wählen</Trans> : <Trans>Was danach gilt</Trans>}
            </Link>
        </p>
    );
};
