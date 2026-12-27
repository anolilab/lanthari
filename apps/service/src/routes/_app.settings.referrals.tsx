import { Trans, useLingui } from "@lingui/react/macro";
import { useAction, useMutation, useQuery } from "@lunora/react";
import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useEffect, useId, useState } from "react";
import type { ReactNode } from "react";

import { useMe } from "~/components/app/me-context";
import { SettingsHead } from "~/components/app/settings-tabs";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Photo } from "~/components/landing/page-sheet";
import { usePaidPlansOnSale } from "~/hooks/use-paid-plans";
import { useSiteFlags } from "~/hooks/use-site-flags";
import { useCopied } from "~/lib/clipboard";
import { errorMessage } from "~/lib/errors";
import { copyLabel, euro } from "~/lib/intl/messages";
import { api } from "../../lunora/_generated/api";
import { can } from "../../lunora/lib/permissions";

/** Off with the programme (`REFERRALS_ENABLED`): the page is not offered and an address typed by hand leads back to billing, before any of its queries runs. */
const ReferralsGate = (): ReactNode => (useSiteFlags().referralsEnabled ? <ReferralsPage /> : <Navigate replace to="/settings/billing" />);

export const Route = createFileRoute("/_app/settings/referrals")({
    component: ReferralsGate,
});

/** The programme, or while no plan can be bought the one sentence for someone who opens the address or comes from the activity feed. */
function ReferralsPage(): ReactNode {
    const { t } = useLingui();

    if (usePaidPlansOnSale()) {
        return <ReferralProgramme />;
    }

    return (
        <>
            <SettingsHead subtitle={t`Empfehlungen`} />
            <p className="max-w-[65ch] text-body-sm">
                <Trans>Das Empfehlungsprogramm startet zusammen mit den bezahlten Plänen. Links, die es schon gibt, gelten weiter, und Anmeldungen darüber werden gezählt.</Trans>
            </p>
        </>
    );
}

const Figure = ({ children, label }: { children: ReactNode; label: string }): ReactNode => (
    <div className="grid content-start gap-1 bg-card px-6 py-4">
        <span className="font-figure text-figure leading-none font-medium tabular-nums">{children}</span>
        <span className="text-body-sm leading-snug text-muted-foreground">{label}</span>
    </div>
);

/** What the commission is, in short sentences instead of one paragraph. */
const Terms = (): ReactNode => (
    <Card aria-labelledby="terms-h" role="region">
        <CardHeader>
            <CardTitle className="font-title text-title font-semibold" id="terms-h">
                <Trans>So funktioniert es</Trans>
            </CardTitle>
        </CardHeader>
        <CardContent>
            <ul className="divide-y text-body-sm">
                <li className="py-3 first:pt-0">
                    <Trans>Du erhältst 20 % des Netto-Katalogpreises je bezahlter Periode einer Organisation, die über deinen Link kommt, 12 Monate ab deren erster Zahlung.</Trans>
                </li>
                <li className="py-3">
                    <Trans>Beträge unter 25 € werden in den nächsten Monat übertragen.</Trans>
                </li>
                <li className="py-3">
                    <Trans>Ausgezahlt wird von Hand.</Trans>
                </li>
                <li className="py-3 last:pb-0">
                    <Trans>Der Code steht nur im Link; im Browser wird nichts gespeichert.</Trans>
                </li>
            </ul>
        </CardContent>
    </Card>
);

/**
 * Referral link of the organisation: the link, how many organisations came through it and pay, what it earned, and the payout
 * details. The link carries the code and nothing is stored in the visitor's browser. Owners and admins; the details are the owner's.
 */
// react-doctor-disable-next-line react-doctor/no-high-complexity-react-function -- a page whose branches are the plain states of one referral flow
function ReferralProgramme(): ReactNode {
    const { i18n, t } = useLingui();
    const { organizationId, orgRole } = useMe();
    const mine = useQuery(api.referrals.mine, {});
    const { mutate: request, pending } = useMutation(api.referralLink.request);
    const [problem, setProblem] = useState<string>();
    const [copied, copy] = useCopied();
    const allowed = can(orgRole, "referrals.read");
    const link = mine?.code === undefined ? "" : `${globalThis.location.origin}/?ref=${mine.code}`;

    const ask = async (): Promise<void> => {
        setProblem(undefined);

        try {
            await request({}, { shardKey: organizationId });
        } catch (error) {
            setProblem((error as { code?: string }).code === "UNPROCESSABLE" ? t`Bestätige zuerst eine Website. Danach bekommst du einen Link.` : errorMessage(error, i18n));
        }
    };

    if (!allowed) {
        return (
            <>
                <SettingsHead subtitle={t`Ein Link, der dir 12 Monate lang Provision bringt`} />
                <p className="text-body-sm">
                    <Trans>Dafür brauchst du die Rolle Admin oder Inhaber.</Trans>
                </p>
            </>
        );
    }

    return (
        <>
            <SettingsHead subtitle={t`Ein Link, der dir 12 Monate lang Provision bringt`} />
            <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
                {mine === undefined ? (
                    <div aria-busy="true" />
                ) : (
                    <>
                        {/* The link and what it earned in a window on the colour field, like the figures of the overview. */}
                        <Photo className="-mx-4 -mt-8 px-4 py-8 md:-mx-8 md:px-8 md:py-10">
                            <section aria-labelledby="link-h" className="relative border bg-card shadow-[0_24px_60px_-24px_rgb(60_30_10/0.4)]">
                                <div className="grid justify-items-start gap-3 p-6">
                                    <h2 className="font-title text-title font-semibold" id="link-h">
                                        <Trans>Dein Link</Trans>
                                    </h2>
                                    {mine.code === undefined ? (
                                        <>
                                            <p className="text-body-sm">
                                                <Trans>Einen Link bekommt jede Organisation mit einer bestätigten Website.</Trans>
                                            </p>
                                            <Button disabled={pending} onClick={() => void ask()}>
                                                <Trans>Link anfordern</Trans>
                                            </Button>
                                            {problem === undefined ? undefined : (
                                                <p className="text-body-sm font-semibold text-destructive" role="alert">
                                                    {problem}
                                                </p>
                                            )}
                                        </>
                                    ) : (
                                        <>
                                            <div className="flex w-full flex-wrap gap-2">
                                                <Input aria-label={t`Empfehlungslink`} className="min-w-0 flex-1" onFocus={(event) => event.target.select()} readOnly value={link} />
                                                <Button
                                                    aria-label={copyLabel(i18n, t`Link`, copied)}
                                                    onClick={() => void copy(link)}
                                                    variant="outline"
                                                >
                                                    {copied ? <Trans>Kopiert</Trans> : <Trans>Kopieren</Trans>}
                                                </Button>
                                            </div>
                                            {mine.blocked ? (
                                                <p className="text-body-sm font-semibold text-destructive" role="alert">
                                                    <Trans>Dieser Link ist gesperrt. Neue Zahlungen bringen keine Provision.</Trans>
                                                </p>
                                            ) : undefined}
                                        </>
                                    )}
                                </div>
                                {mine.code === undefined ? undefined : (
                                    <div aria-label={t`Stand`} className="grid grid-cols-2 gap-px border-t bg-border @min-[40rem]:grid-cols-5 [&>:last-child]:col-span-2 @min-[40rem]:[&>:last-child]:col-span-1" role="group">
                                        <Figure label={t`angemeldet`}>{i18n.number(mine.signedUp)}</Figure>
                                        <Figure label={t`zahlen`}>{i18n.number(mine.paying)}</Figure>
                                        <Figure label={t`verdient`}>{euro(i18n, mine.earnedMinor)}</Figure>
                                        <Figure label={t`ausgezahlt`}>{euro(i18n, mine.paidMinor)}</Figure>
                                        <Figure label={t`offen`}>{euro(i18n, mine.openMinor)}</Figure>
                                    </div>
                                )}
                            </section>
                        </Photo>
                        <div className="grid items-start gap-6 @min-[56rem]:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
                            <Terms />
                            {mine.code === undefined ? undefined : can(orgRole, "referrals.payout") ? mine.canStoreDetails ? <PayoutDetails /> : (
                                <p className="text-body-sm text-muted-foreground">
                                    <Trans>Auszahlungsdaten kannst du hier noch nicht hinterlegen.</Trans>
                                </p>
                            ) : (
                                <p className="text-body-sm text-muted-foreground">
                                    <Trans>Die Auszahlungsdaten trägt ein Inhaber ein.</Trans>
                                </p>
                            )}
                        </div>
                    </>
                )}
            </div>
        </>
    );
}

/** The holder, IBAN and VAT id the payout goes to. Stored sealed; an owner reads them back here, nobody else does. */
const PayoutDetails = (): ReactNode => {
    const { i18n, t } = useLingui();
    const { call: load } = useAction(api.referrals.payoutDetails);
    const { call: save } = useAction(api.referrals.savePayoutDetails);
    const [holder, setHolder] = useState("");
    const [iban, setIban] = useState("");
    const [vatId, setVatId] = useState("");
    const [state, setState] = useState<"error" | "idle" | "saved" | "saving">("idle");
    const [message, setMessage] = useState<string>();
    const holderId = useId();
    const ibanId = useId();
    const vatId_ = useId();

    useEffect(() => {
        void load({}).then((found) => {
            if (found !== null) {
                setHolder(found.holder);
                setIban(found.iban);
                setVatId(found.vatId ?? "");
            }
        });
    }, [load]);

    const submit = async (): Promise<void> => {
        setState("saving");
        setMessage(undefined);

        try {
            await save({ holder, iban, ...(vatId.trim() === "" ? {} : { vatId }) });
            setState("saved");
        } catch (error) {
            setState("error");
            setMessage((error as { code?: string }).code === "VALIDATION_ERROR" ? t`Prüfe Name und IBAN.` : errorMessage(error, i18n));
        }
    };

    return (
        <Card aria-labelledby="details-h" role="region">
            <CardHeader>
                <CardTitle className="font-title text-title font-semibold" id="details-h">
                    <Trans>Auszahlungsdaten</Trans>
                </CardTitle>
            </CardHeader>
            <CardContent>
                <form
                    className="grid gap-4"
                    onSubmit={(event) => {
                        event.preventDefault();
                        void submit();
                    }}
                >
                    <div className="grid gap-1.5">
                        <Label htmlFor={holderId}>
                            <Trans>Kontoinhaber</Trans>
                        </Label>
                        <Input autoComplete="off" id={holderId} maxLength={120} onChange={(event) => setHolder(event.target.value)} required value={holder} />
                    </div>
                    <div className="grid gap-1.5">
                        <Label htmlFor={ibanId}>
                            <Trans>IBAN</Trans>
                        </Label>
                        <Input autoComplete="off" id={ibanId} maxLength={42} onChange={(event) => setIban(event.target.value)} required value={iban} />
                    </div>
                    <div className="grid gap-1.5">
                        <Label htmlFor={vatId_}>
                            <Trans>USt-IdNr. (falls vorhanden)</Trans>
                        </Label>
                        <Input autoComplete="off" id={vatId_} maxLength={20} onChange={(event) => setVatId(event.target.value)} value={vatId} />
                    </div>
                    <p className="text-body-sm text-muted-foreground">
                        <Trans>Die Daten werden verschlüsselt gespeichert. Sehen können sie nur Inhaber dieser Organisation und die Plattform-Verwaltung, wenn sie auszahlt.</Trans>
                    </p>
                    <div className="flex flex-wrap items-center gap-3">
                        <Button disabled={state === "saving"} type="submit">
                            <Trans>Speichern</Trans>
                        </Button>
                        <span aria-live="polite" className="text-body-sm empty:sr-only">
                            {state === "saved" ? <Trans>Gespeichert.</Trans> : undefined}
                        </span>
                        {message === undefined ? undefined : (
                            <span className="text-body-sm font-semibold text-destructive" role="alert">
                                {message}
                            </span>
                        )}
                    </div>
                </form>
            </CardContent>
        </Card>
    );
};
