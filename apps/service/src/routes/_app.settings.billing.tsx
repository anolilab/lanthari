import type { I18n } from "@lingui/core";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useAction, useQuery } from "@lunora/react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";

import { useMe } from "~/components/app/me-context";
import { useOrgData } from "~/components/app/org-data";
import { SettingsHead } from "~/components/app/settings-tabs";
import { TermsOffer } from "~/components/app/terms-consent";
import { UsageMeters } from "~/components/app/dashboard";
import type { UsageRow } from "~/components/app/dashboard";
import { Photo } from "~/components/landing/page-sheet";
import { PaidPlansNote } from "~/components/paid-plans-note";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { usePaidPlansOnSale } from "~/hooks/use-paid-plans";
import { usePostHog } from "~/hooks/use-posthog";
import { errorMessage } from "~/lib/errors";
import { cn } from "~/lib/utils";
import { useNow } from "~/lib/use-debounced";
import { euro, perMonth, seatsOverLimit, sitesOverLimit, switchTo, trialBillingNotice, trialFreeUntil } from "~/lib/intl/messages";
import { api } from "../../lunora/_generated/api";
import { DOWNGRADE_HISTORY_GRACE_DAYS, GRACE_MS } from "../../lunora/lib/billing";
import { PLANS, planById } from "../../lunora/plans";
import { currentSubscription } from "../../lunora/saas-ui/core";

type CatalogPlan = (typeof PLANS)[number];

interface BillingSearch {
    checkout?: "cancel" | "success";
}

export const Route = createFileRoute("/_app/settings/billing")({
    component: BillingPage,
    validateSearch: (search: Record<string, unknown>): BillingSearch => ({
        checkout: search["checkout"] === "success" || search["checkout"] === "cancel" ? search["checkout"] : undefined,
    }),
});

/** How often the page checks whether the trial has ended. */
const CLOCK_TICK_MS = 60_000;

/** Roles the server lets start a checkout or open the portal (`BILLING_ADMIN_ROLES` in `lunora/payment/index.ts`). */
const BILLING_ADMIN_ROLES = new Set(["admin", "owner"]);

const formatDay = (at: number, i18n: I18n): string => i18n.date(new Date(at), { dateStyle: "medium", timeZone: "Europe/Berlin" });

const price = (plan: CatalogPlan, i18n: I18n): string => (plan.priceMinor === 0 ? euro(i18n, 0) : perMonth(i18n, euro(i18n, plan.priceMinor)));

/**
 * The billing page. The plan catalog is `lunora/plans.ts`, the same list the server derives its entitlements from.
 * No `shardKey` on the billing calls, on purpose: a provider webhook arrives with no tenant to route by, so the billing
 * tables live on the root shard and carry the organisation in `referenceId`. The functions derive it from the verified
 * claim, so they are tenant-scoped all the same.
 */
// react-doctor-disable-next-line react-doctor/no-high-complexity-react-function -- a plan page whose branches are the plan states a subscription can be in
function BillingPage() {
    const { i18n, t } = useLingui();
    const { orgRole } = useMe();
    const { checkout: outcome } = Route.useSearch();
    const { limits, plan, ready, seats, sites, trialEndsAt } = useOrgData();
    const [loadError, setLoadError] = useState<string>();
    const subscriptions = useQuery(api.payment.mySubscriptions, {}, { onError: (error_) => setLoadError(errorMessage(error_, i18n)) });
    const { call: startCheckout } = useAction(api.payment.checkout);
    const { call: openPortal } = useAction(api.payment.portal);
    const { capture } = usePostHog();
    const [error, setError] = useState<string>();
    const [busy, setBusy] = useState(false);
    const now = useNow(CLOCK_TICK_MS);
    const paidPlans = usePaidPlansOnSale();

    // Only hides the controls: `checkout` and `portal` enforce the role on the server either way.
    const canManage = orgRole?.split(",").some((role) => BILLING_ADMIN_ROLES.has(role.trim())) ?? false;

    // Until the subscriptions arrive the plan is unknown, and an empty list would offer a purchase to a paying organisation.
    if (subscriptions === undefined || !ready) {
        return (
            <>
                <SettingsHead subtitle={t`Plan, Nutzung und Zahlungsdaten`} />
                {loadError === undefined ? (
                    <div aria-busy="true" />
                ) : (
                    <p className="text-destructive font-semibold" role="alert">
                        {loadError}
                    </p>
                )}
            </>
        );
    }

    const subscription = currentSubscription(subscriptions);
    const open = subscription !== undefined && subscription.state !== "canceled";
    // While the trial gives the plan, nothing is paid: the plan the page switches from is Free, whatever the trial grants.
    const onTrial = trialEndsAt !== undefined && now < trialEndsAt && !open;
    const current = planById(onTrial ? "free" : plan.id);
    // Whether the page speaks of buying at all: once the plans are on sale, or for whoever already has a subscription.
    const buying = paidPlans || open;
    const granted = planById(plan.id);
    const trialDay = trialEndsAt === undefined ? "" : formatDay(trialEndsAt, i18n);
    const graceEnd = subscription?.state === "past_due" && subscription.currentPeriodEnd !== undefined ? subscription.currentPeriodEnd + GRACE_MS : undefined;
    const graceDay = graceEnd === undefined ? "" : formatDay(graceEnd, i18n);
    const periodDay = subscription?.currentPeriodEnd === undefined ? "" : formatDay(subscription.currentPeriodEnd, i18n);
    const planName = current.name;
    const historyGraceDays = DOWNGRADE_HISTORY_GRACE_DAYS;

    const redirectTo = async (start: () => Promise<{ url: string }>) => {
        setError(undefined);
        setBusy(true);

        try {
            const { url } = await start();

            globalThis.location.assign(url);
        } catch (error_) {
            setBusy(false);
            setError(errorMessage(error_, i18n));
        }
    };

    const rows: UsageRow[] = [
        { label: t`Websites`, total: limits.sites, used: sites.length },
        { label: t`Plätze im Team`, total: granted.seats, used: seats ?? 1 },
    ];

    return (
        <>
            <SettingsHead
                action={
                    canManage && open ? (
                        <Button disabled={busy} onClick={() => redirectTo(() => openPortal({}))} variant="outline">
                            <Trans>Zahlungsdaten verwalten</Trans>
                        </Button>
                    ) : undefined
                }
                subtitle={t`Plan, Nutzung und Zahlungsdaten der Organisation`}
            />
            <div className="grid gap-6">
                <TermsOffer />
                {/* The plan and its use in one window on the colour field, like the figures of the overview. */}
                <Photo className="-mx-4 -mt-8 px-4 py-8 md:-mx-8 md:px-8 md:py-10">
                    <div className="relative grid gap-px border bg-border shadow-[0_24px_60px_-24px_rgb(60_30_10/0.4)] @min-[48rem]:grid-cols-[5fr_7fr]">
                        <section aria-labelledby="pl-h" className="grid content-start gap-3 bg-card p-6">
                            <h2 className="font-title text-title font-semibold" id="pl-h">
                                <Trans>Aktueller Plan</Trans>
                            </h2>
                            <p className="font-display text-[2.5rem] leading-none font-medium tabular-nums">{euro(i18n, onTrial ? 0 : current.priceMinor)}</p>
                            <p className="text-muted-foreground">
                                {onTrial ? (
                                    trialFreeUntil(i18n, trialDay)
                                ) : current.priceMinor === 0 ? (
                                    <Trans>Der Plan Free ist kostenlos.</Trans>
                                ) : (
                                    <Trans>pro Monat für den Plan {planName}, netto zzgl. USt.</Trans>
                                )}
                            </p>
                            {open && subscription.currentPeriodEnd !== undefined && !subscription.cancelAtPeriodEnd ? (
                                <p className="text-body-sm">
                                    <Trans>
                                        Nächste Abrechnung <b className="font-semibold">{periodDay}</b>
                                    </Trans>
                                </p>
                            ) : undefined}
                        </section>
                        <UsageMeters billingLink={false} className="rounded-none border-0 shadow-none" month={i18n.date(new Date(now), { month: "long", timeZone: "UTC" })} plan={granted.name} rows={rows} />
                    </div>
                </Photo>
                {outcome === "success" ? (
                    <Notice>
                        <Trans>Danke. Sobald der Zahlungsanbieter die Zahlung bestätigt, gilt der neue Plan. Das dauert meist nur Sekunden.</Trans>
                    </Notice>
                ) : undefined}
                {outcome === "cancel" ? (
                    <Notice>
                        <Trans>Der Kauf wurde abgebrochen. Es wurde nichts berechnet.</Trans>
                    </Notice>
                ) : undefined}
                {onTrial ? (
                    <Notice>
                        {trialBillingNotice(i18n, trialDay)}
                        <PaidPlansNote audience="app" />
                    </Notice>
                ) : undefined}
                {graceEnd === undefined ? undefined : (
                    <Notice alert>
                        <Trans>
                            Die letzte Zahlung ist fehlgeschlagen. Bis zum {graceDay} bleibt der Plan {planName} bestehen. Danach wechselt die Organisation auf
                            Free. Websites über dem Limit werden pausiert, nicht gelöscht. Berichte, die älter sind als die Aufbewahrungszeit von Free, werden{" "}
                            {historyGraceDays} Tage nach dem Wechsel gelöscht; lade sie vorher herunter.
                        </Trans>{" "}
                        {canManage ? (
                            <Trans>Aktualisiere die Zahlungsdaten über „Zahlungsdaten verwalten“.</Trans>
                        ) : (
                            <Trans>Bitte einen Inhaber oder Admin, die Zahlungsdaten zu aktualisieren.</Trans>
                        )}
                    </Notice>
                )}
                {subscription?.state === "past_due" && graceEnd === undefined ? (
                    <Notice alert>
                        <Trans>
                            Die letzte Zahlung ist fehlgeschlagen, die Organisation ist auf Free zurückgestellt. Aktualisiere die Zahlungsdaten, um den Plan
                            zurückzubekommen.
                        </Trans>
                    </Notice>
                ) : undefined}
                {subscription?.cancelAtPeriodEnd === true && subscription.currentPeriodEnd !== undefined ? (
                    <Notice>
                        <Trans>
                            Das Abo ist gekündigt. Der Plan {planName} gilt noch bis zum {periodDay}. Danach wechselt die Organisation auf Free. Websites über dem
                            Limit werden pausiert, nicht gelöscht. Berichte, die älter sind als die Aufbewahrungszeit von Free, werden {historyGraceDays} Tage
                            nach dem Wechsel gelöscht; lade sie vorher herunter.
                        </Trans>
                    </Notice>
                ) : undefined}

                <section aria-labelledby="ch-h" className="grid gap-4">
                    <h2 className="font-title text-title font-semibold" id="ch-h">
                        {buying ? <Trans>Plan ändern</Trans> : <Trans>Pläne</Trans>}
                    </h2>
                    {buying ? undefined : (
                        <p className="max-w-[65ch] text-body-sm">
                            <Trans>Free gibt es ab sofort. Pro und Agency kommen später, ihre Preise sind geplant.</Trans>
                        </p>
                    )}
                    <ul className="grid gap-4 @min-[48rem]:grid-cols-3">
                        {PLANS.map((candidate) => (
                            <li className={cn("grid content-between gap-6 border bg-card p-6", candidate.id === current.id && "border-t-2 border-t-foreground")} key={candidate.id}>
                                <div className="grid gap-2">
                                    <h3 className="font-title text-title font-semibold">{candidate.name}</h3>
                                    <p className="font-display text-[2rem] leading-none font-medium tabular-nums">{price(candidate, i18n)}</p>
                                    {candidate.priceMinor === 0 ? undefined : (
                                        <p className="text-body-sm text-muted-foreground">
                                            {buying ? <Trans>Nur für Unternehmen und Selbstständige. Preise netto, zzgl. USt.</Trans> : <Trans>Geplanter Preis, netto, zzgl. USt. Nur für Unternehmen und Selbstständige.</Trans>}
                                        </p>
                                    )}
                                    <p className="text-body-sm text-muted-foreground">
                                        <Plural one="# Website" other="# Websites" value={candidate.limits.sites} /> · <Plural one="# Platz im Team" other="# Plätze im Team" value={candidate.seats} />
                                    </p>
                                    <p className="text-body-sm text-muted-foreground">
                                        {candidate.limits.a11yPagesPerRun === 0 ? <Trans>Barrierefreiheit: bis zu {candidate.limits.a11yPages} Seiten</Trans> : <Trans>Barrierefreiheit: bis zu {candidate.limits.a11yPages} Seiten im Wechsel</Trans>}
                                    </p>
                                </div>
                                <PlanSwitch
                                    busy={busy}
                                    candidate={candidate}
                                    canManage={canManage}
                                    current={current}
                                    onCheckout={(priceId) =>
                                        redirectTo(async () => {
                                            const link = await startCheckout({ priceId });

                                            capture("checkout_started");

                                            return link;
                                        })
                                    }
                                    onPortal={() => redirectTo(() => openPortal({}))}
                                    open={open}
                                    paidPlans={paidPlans}
                                    seatsUsed={seats ?? 1}
                                    sitesUsed={sites.length}
                                />
                            </li>
                        ))}
                    </ul>
                    {error ? (
                        <p className="text-destructive font-semibold" role="alert">
                            {error}
                        </p>
                    ) : undefined}
                    {buying ? (
                        <>
                            <p className="text-body-sm text-muted-foreground max-w-[65ch]">
                                <Trans>
                                    Mit dem Kauf gelten unsere{" "}
                                    <Link className="text-link underline underline-offset-[0.2em]" to="/terms">
                                        Nutzungsbedingungen
                                    </Link>{" "}
                                    und die{" "}
                                    <a className="text-link underline underline-offset-[0.2em]" href="https://creem.io/buyer-terms" rel="noreferrer noopener" target="_blank">
                                        Käuferbedingungen
                                    </a>{" "}
                                    von Creem; Creem ist Verkäuferin und stellt die Rechnung aus.
                                </Trans>
                            </p>
                            <p className="text-body-sm text-muted-foreground max-w-[65ch]">
                                <Trans>Nur für Unternehmen und Selbstständige. Preise netto, zzgl. USt. Rechnungen und Zahlungsdaten liegen beim Zahlungsanbieter, dort öffnest du sie als PDF.</Trans>
                                {canManage ? undefined : (
                                    <>
                                        {" "}
                                        <Trans>Den Plan ändern können nur Inhaber und Admins der Organisation.</Trans>
                                    </>
                                )}
                            </p>
                        </>
                    ) : undefined}
                </section>
            </div>
        </>
    );
}

const Notice = ({ alert, children }: { alert?: boolean; children: ReactNode }): ReactNode => (
    <p className="border-foreground bg-card text-body-sm rounded-md border px-4 py-3" role={alert ? "alert" : "status"}>
        {children}
    </p>
);

interface PlanSwitchProps {
    busy: boolean;
    canManage: boolean;
    candidate: CatalogPlan;
    current: CatalogPlan;
    onCheckout: (priceId: string) => Promise<void>;
    onPortal: () => Promise<void>;
    open: boolean;
    paidPlans: boolean;
    seatsUsed: number;
    sitesUsed: number;
}

/**
 * What the Wechsel cell offers for one plan. A plan the organisation has outgrown on is not offered, with the reason; a new
 * organisation buys through checkout, one with a subscription changes it in the provider's portal (a checkout on top of a
 * subscription is refused by the server). While the paid plans are not on sale, only a subscription that exists can be changed.
 */
const PlanSwitch = ({ busy, canManage, candidate, current, onCheckout, onPortal, open, paidPlans, seatsUsed, sitesUsed }: PlanSwitchProps): ReactNode => {
    const { i18n } = useLingui();

    if (candidate.id === current.id) {
        return (
            <Badge>
                <Trans>aktueller Plan</Trans>
            </Badge>
        );
    }

    if (!paidPlans && !open) {
        return candidate.priceMinor === 0 ? undefined : (
            <Badge>
                <Trans>kommt später</Trans>
            </Badge>
        );
    }

    const reasons = [
        sitesUsed > candidate.limits.sites ? sitesOverLimit(i18n, sitesUsed, candidate.name, candidate.limits.sites) : undefined,
        seatsUsed > candidate.seats ? seatsOverLimit(i18n, seatsUsed, candidate.name, candidate.seats) : undefined,
    ].filter((reason) => reason !== undefined);
    const { priceId } = candidate;

    // Free is reached by cancelling in the portal; only a paid plan is bought here.
    const action = priceId === undefined ? onPortal : open ? onPortal : () => onCheckout(priceId);
    const label = priceId === undefined && !open ? undefined : switchTo(i18n, candidate.name);

    if (label === undefined) {
        return undefined;
    }

    return (
        <div className="grid justify-items-start gap-1">
            <Button disabled={busy || !canManage || reasons.length > 0} onClick={action} size="sm" variant="outline">
                {label}
            </Button>
            {reasons.map((reason) => (
                <span className="text-body-sm text-muted-foreground" key={reason}>
                    {reason}
                </span>
            ))}
        </div>
    );
};
