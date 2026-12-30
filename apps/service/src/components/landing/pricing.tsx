import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { ArrowRightIcon, CheckIcon } from "lucide-react";
import type { ReactNode } from "react";

import { TRIAL_DAYS, TRIAL_PLAN } from "../../../lunora/lib/trial";
import { MAX_PAGES_PER_CHECK, PLANS } from "../../../lunora/plans";
import type { Cadence } from "../../../lunora/plans";
import { PageLink } from "~/components/pages/page-link";
import { PaidPlansNote } from "~/components/paid-plans-note";
import { buttonVariants } from "~/components/ui/button-variants";
import { usePaidPlansOnSale } from "~/hooks/use-paid-plans";
import { euro, historyLabel } from "~/lib/intl/messages";
import { cn } from "~/lib/utils";

import { PAD, PageSheet, SheetHead, SheetTag, Tick, Ticks } from "./page-sheet";
import { SignUpLink } from "./sign-up-link";
import { CADENCE_WORD } from "~/lib/cadence-word";

type Plan = (typeof PLANS)[number];

/** Who each plan is for, and its button. Keyed by plan id, so a catalog change that drops a plan drops its copy too. */
const PLAN_COPY: Record<string, { cta: MessageDescriptor; for: MessageDescriptor }> = {
    agency: { cta: msg`Agency wählen`, for: msg`Für die Websites deiner Kunden` },
    free: { cta: msg`Kostenlos starten`, for: msg`Für eine einzelne Website` },
    pro: { cta: msg`Pro wählen`, for: msg`Für die eigenen Websites` },
};

/** The plan with the black button: the one with white label, the reason an agency pays. */
const FEATURED = "agency";

const YesNo = ({ value }: { value: boolean }): ReactNode =>
    value ? (
        <span className="inline-flex items-center gap-1.5 font-medium">
            <CheckIcon aria-hidden="true" className="text-tick size-4" strokeWidth={2} />
            <Trans>Ja</Trans>
        </span>
    ) : (
        <span className="text-muted-foreground">
            <Trans>Nein</Trans>
        </span>
    );

/** What a plan's page number is: pages beside the fixed ones, or, where it reaches the most a check reads, all the pages of the check. */
const PagesCell = ({ pages }: { pages: number }): ReactNode => (pages >= MAX_PAGES_PER_CHECK ? <Trans>bis zu {pages} insgesamt</Trans> : <Trans>{pages} weitere</Trans>);

const CadenceWord = ({ cadence }: { cadence: Cadence }): ReactNode => {
    const { i18n } = useLingui();

    return i18n._(CADENCE_WORD[cadence]);
};

/** The yes-or-no features of a plan, in the order of both the comparison table and the list in each plan column. */
const FEATURES = [
    { key: "api", label: msg`API und Schlüssel für Pipelines` },
    { key: "reportExport", label: msg`Export als JSON und CSV, Druckansicht als PDF` },
    { key: "guidedManualTests", label: msg`Geführte manuelle Tests zur Barrierefreiheit` },
    { key: "statementDraft", label: msg`Entwurf der Barrierefreiheits-Informationen` },
    { key: "whiteLabel", label: msg`White Label und Freigabe-Links` },
    { key: "siteLogin", label: msg`Testkonto-Login für Seiten hinter dem Login` },
] as const satisfies ReadonlyArray<{ key: keyof Plan["limits"]; label: MessageDescriptor }>;

/** The comparison rows, all read from the plan catalog. */
const COMPARE: ReadonlyArray<{ label: MessageDescriptor; value: (plan: Plan, historyText: string) => ReactNode }> = [
    { label: msg`Websites`, value: (plan) => plan.limits.sites },
    { label: msg`Angeheftete Unterseiten je Website`, value: (plan) => plan.limits.pinnedPagesPerSite },
    { label: msg`Seiten je Prüfung`, value: (plan) => <PagesCell pages={plan.limits.pagesPerCheck} /> },
    { label: msg`Barrierefreiheit: Seiten (bei Pro und Agency im Wechsel)`, value: (plan) => plan.limits.a11yPages },
    { label: msg`Plätze im Team`, value: (plan) => plan.seats },
    { label: msg`Regelmäßige Prüfung`, value: (plan) => <CadenceWord cadence={plan.limits.cadence} /> },
    { label: msg`Verlauf`, value: (_plan, historyText) => historyText },
    { label: msg`Ergebnis jeder regelmäßigen Prüfung per Mail`, value: (plan) => (plan.limits.alerts ? <Trans>als Alarm bei Neuem</Trans> : <YesNo value />) },
    { label: msg`Mail-Alarme`, value: (plan) => <YesNo value={plan.limits.alerts} /> },
    ...FEATURES.map(({ key, label }) => ({ label, value: (plan: Plan) => <YesNo value={plan.limits[key]} /> })),
    { label: msg`Prüfungen auf Abruf pro Monat`, value: (plan) => plan.limits.manualChecksPerMonth },
];

/** Where the button of a plan stands that cannot be bought yet: as tall as a button, so the columns stay in line, but nothing to press. */
const ComesLater = ({ plan }: { plan: Plan }): ReactNode => (
    <>
        <p className="text-body-sm mt-6 flex min-h-12 w-full items-center justify-center border font-medium">
            <Trans>Kommt später</Trans>
        </p>
        <p className="text-caption text-muted-foreground mt-3">
            {plan.id === TRIAL_PLAN ? <Trans>Mit einer neuen Organisation einmal {TRIAL_DAYS} Tage kostenlos testen.</Trans> : <Trans>Noch nicht buchbar.</Trans>}
        </p>
    </>
);

const PlanColumn = ({ plan }: { plan: Plan }): ReactNode => {
    const { i18n } = useLingui();
    const paidPlans = usePaidPlansOnSale();
    const copy = PLAN_COPY[plan.id];
    const { limits } = plan;
    const free = plan.priceMinor === 0;
    const available = free || paidPlans;
    const history = historyLabel(i18n, limits.historyDays);

    return (
        <article
            aria-labelledby={`plan-${plan.id}`}
            className={cn(PAD, "flex flex-col py-10 not-first:border-t min-[900px]:not-first:border-t-0 min-[900px]:not-first:border-l")}
        >
            <h3 className="w-fit" id={`plan-${plan.id}`} translate="no">
                <SheetTag>{plan.name}</SheetTag>
            </h3>
            {copy ? <p className="text-body-sm text-muted-foreground mt-4">{i18n._(copy.for)}</p> : undefined}
            <p className="mt-5 flex items-baseline gap-2">
                <span className="font-figure text-[3rem] leading-none font-medium tracking-[-0.045em] tabular-nums">{euro(i18n, plan.priceMinor)}</span>
                {free ? undefined : (
                    <span className="text-caption text-muted-foreground">
                        <Trans>/ Monat</Trans>
                    </span>
                )}
            </p>
            {free ? undefined : (
                <p className="text-caption text-muted-foreground mt-2">
                    {paidPlans ? <Trans>Nur für Unternehmen und Selbstständige. Preise netto, zzgl. USt.</Trans> : <Trans>Geplanter Preis, netto, zzgl. USt. Nur für Unternehmen und Selbstständige.</Trans>}
                </p>
            )}
            {copy && available ? (
                <SignUpLink className={cn(buttonVariants({ variant: plan.id === FEATURED || !paidPlans ? "default" : "outline" }), "mt-6 w-full")}>
                    {i18n._(copy.cta)}
                </SignUpLink>
            ) : undefined}
            {available ? (
                <p className="text-caption text-muted-foreground mt-3">{free ? <Trans>Ohne Zahlungsdaten.</Trans> : <Trans>Monatlich kündbar.</Trans>}</p>
            ) : (
                <ComesLater plan={plan} />
            )}

            <h4 className="text-caption mt-8 font-semibold">
                <Trans>Umfang</Trans>
            </h4>
            <Ticks className="mt-3.5">
                <Tick>
                    <Plural one="# Website" other="# Websites" value={limits.sites} />
                </Tick>
                <Tick>
                    <Plural one="# Platz im Team" other="# Plätze im Team" value={plan.seats} />
                </Tick>
                <Tick>
                    {limits.pagesPerCheck >= MAX_PAGES_PER_CHECK ? (
                        <Trans>bis zu {limits.pagesPerCheck} Seiten je Prüfung insgesamt</Trans>
                    ) : (
                        <Plural one="# weitere Seite je Prüfung" other="# weitere Seiten je Prüfung" value={limits.pagesPerCheck} />
                    )}
                </Tick>
                <Tick>
                    {limits.a11yPagesPerRun === 0 ? <Trans>Barrierefreiheit: bis zu {limits.a11yPages} Seiten</Trans> : <Trans>Barrierefreiheit: bis zu {limits.a11yPages} Seiten im Wechsel</Trans>}
                </Tick>
                <Tick>
                    <Plural one="# Prüfung auf Abruf pro Monat" other="# Prüfungen auf Abruf pro Monat" value={limits.manualChecksPerMonth} />
                </Tick>
            </Ticks>

            <h4 className="text-caption mt-8 font-semibold">
                <Trans>Beobachten und weitergeben</Trans>
            </h4>
            <Ticks className="mt-3.5">
                <Tick>
                    {limits.alerts ? (
                        <Trans>
                            <CadenceWord cadence={limits.cadence} /> geprüft, mit Mail-Alarmen
                        </Trans>
                    ) : (
                        <Trans>
                            <CadenceWord cadence={limits.cadence} /> geprüft, mit dem Ergebnis per Mail
                        </Trans>
                    )}
                </Tick>
                <Tick>
                    <Trans>Verlauf {history}</Trans>
                </Tick>
                {FEATURES.filter(({ key }) => limits[key]).map(({ key, label }) => (
                    <Tick key={key}>{i18n._(label)}</Tick>
                ))}
            </Ticks>
        </article>
    );
};

const mobileCell =
    "max-[719px]:flex max-[719px]:justify-between max-[719px]:gap-3 max-[719px]:before:font-medium max-[719px]:before:text-foreground max-[719px]:before:content-[attr(data-label)]";

export const Plans = (): ReactNode => {
    const { i18n } = useLingui();
    const paidPlans = usePaidPlansOnSale();

    return (
        <PageSheet aria-labelledby="plans-h" id="pricing">
            <SheetHead
                dim={<Trans>Für eine Website oder für alle deine Kunden.</Trans>}
                id="plans-h"
                intro={
                    paidPlans ? (
                        <Trans>Nur für Unternehmen und Selbstständige. Preise netto, zzgl. USt. Monatlich, ohne Mindestlaufzeit.</Trans>
                    ) : (
                        <Trans>Free gibt es ab sofort. Pro und Agency kommen später, ihre Preise sind geplant. Nur für Unternehmen und Selbstständige.</Trans>
                    )
                }
                tag={<Trans>Preise</Trans>}
                title={<Trans>Einfache Preise.</Trans>}
            />
            <div className="grid border-t min-[900px]:grid-cols-3">
                {PLANS.map((plan) => (
                    <PlanColumn key={plan.id} plan={plan} />
                ))}
            </div>

            <div className={cn(PAD, "flex flex-wrap items-center justify-between gap-4 border-t py-6")}>
                <div>
                    <h3 className="font-title text-body-sm font-semibold">
                        <Trans>Die einmalige Prüfung ist kostenlos.</Trans>
                    </h3>
                    <p className="text-body-sm text-muted-foreground">
                        <Trans>Ohne Konto, für jede öffentlich erreichbare Website.</Trans>
                    </p>
                </div>
                <PageLink className={buttonVariants({ variant: "outline" })} hash="check" page="home">
                    <Trans>Seite prüfen</Trans>
                    <ArrowRightIcon aria-hidden="true" />
                </PageLink>
            </div>

            <div className={cn(PAD, "border-t py-12")}>
                <h3 className="font-display text-[1.25rem] font-medium tracking-[-0.02em]">
                    <Trans>Alle Leistungen im Vergleich</Trans>
                </h3>
                <div className="mt-5">
                    <table className="text-body-sm w-full border-collapse">
                        <colgroup>
                            <col className="min-[720px]:w-2/5" />
                            {PLANS.map((plan) => (
                                <col className="min-[720px]:w-1/5" key={plan.id} />
                            ))}
                        </colgroup>
                        <thead className="max-[719px]:sr-only">
                            <tr className="bg-background">
                                <th className="text-caption text-muted-foreground px-4 py-3 text-start font-medium" scope="col">
                                    <span className="sr-only">
                                        <Trans>Leistung</Trans>
                                    </span>
                                </th>
                                {PLANS.map((plan) => (
                                    <th
                                        className="text-caption text-muted-foreground px-4 py-3 text-start font-medium"
                                        key={plan.id}
                                        scope="col"
                                        translate="no"
                                    >
                                        {plan.name}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody className="max-[719px]:grid">
                            {COMPARE.map((row) => (
                                <tr className="border-b max-[719px]:grid max-[719px]:py-3" key={row.label.id}>
                                    <th className="text-muted-foreground px-4 py-3 text-start font-normal max-[719px]:py-1" scope="row">
                                        {i18n._(row.label)}
                                    </th>
                                    {PLANS.map((plan) => (
                                        <td
                                            className={cn("px-4 py-3 text-start tabular-nums max-[719px]:py-1", mobileCell)}
                                            data-label={plan.name}
                                            key={plan.id}
                                        >
                                            {row.value(plan, historyLabel(i18n, plan.limits.historyDays))}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                <p className="text-caption text-muted-foreground mt-4">
                    <Trans>Nur für Unternehmen und Selbstständige. Preise netto, zzgl. USt.</Trans>
                    <PaidPlansNote />
                </p>
            </div>
        </PageSheet>
    );
};
