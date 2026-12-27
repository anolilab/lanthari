import { Trans, useLingui } from "@lingui/react/macro";
import { useMutation, useQuery } from "@lunora/react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useDeferredValue, useState } from "react";
import type { FormEvent } from "react";

import { api } from "../../lunora/_generated/api";
import { CADENCES } from "../../lunora/plans";
import { cadenceAllowed } from "../../lunora/plans";
import { can } from "../../lunora/lib/permissions";
import { ClientSelect, useClientList } from "~/components/app/client-select";
import { describedBy } from "~/components/app/described-by";
import { Field } from "~/components/app/field";
import { useMe } from "~/components/app/me-context";
import { NoSitePermission } from "~/components/app/no-site-permission";
import { useOrgData } from "~/components/app/org-data";
import { PageHead } from "~/components/app/page-head";
import { PlanFull } from "~/components/app/plan-full";
import { Button } from "~/components/ui/button";
import { buttonVariants } from "~/components/ui/button-variants";
import { Card, CardContent } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { OptionSelect } from "~/components/ui/option-select";
import { usePostHog } from "~/hooks/use-posthog";
import { cadenceHint } from "~/lib/intl/messages";
import { addressProblem, errorMessage } from "~/lib/errors";
import { CADENCE_WORD } from "~/lib/cadence-word";
import { asClientId } from "~/lib/ids";

export const Route = createFileRoute("/_app/sites/new")({
    component: NewSitePage,
});


// react-doctor-disable-next-line react-doctor/no-high-complexity-react-function -- a form whose branches are the plain steps of one onboarding
function NewSitePage() {
    const { organizationId, orgRole } = useMe();
    const { limits, plan, ready, sites } = useOrgData();
    const navigate = useNavigate();
    const { i18n, t } = useLingui();
    const { mutate: create, pending } = useMutation(api.sites.create);
    const { capture } = usePostHog();
    const [address, setAddress] = useState(() => {
        if (typeof window === "undefined") {
            return "";
        }

        try {
            return sessionStorage.getItem("lanthari:adresse") ?? "";
        } catch {
            return "";
        }
    });
    const [name, setName] = useState("");
    const [client, setClient] = useState("");
    const clients = useClientList();
    const [language, setLanguage] = useState<"de" | "en">("de");
    const [cadence, setCadence] = useState<"daily" | "monthly" | "weekly">("monthly");
    const [failure, setFailure] = useState<string>();
    const deferred = useDeferredValue(address.trim());
    const check = useQuery(api.sites.checkAddress, deferred === "" ? "skip" : { address: deferred }, { shardKey: organizationId });
    const problem = deferred === "" ? undefined : addressProblem(check?.problem, i18n);
    const taken = check?.taken === true;
    const addressError = problem ?? (taken ? t`Diese Website ist in der Organisation schon angelegt.` : undefined);
    const full = ready && sites.length >= limits.sites;
    const existing = taken ? sites.find((entry) => entry.site.host === check?.host) : undefined;
    const [showErrors, setShowErrors] = useState(false);
    const emptyError = showErrors && address.trim() === "" ? t`Gib die Adresse der Website ein.` : undefined;

    if (!can(orgRole, "sites.create")) {
        return <NoSitePermission title={t`Website hinzufügen`} />;
    }

    const submit = async (event: FormEvent): Promise<void> => {
        event.preventDefault();
        setFailure(undefined);
        setShowErrors(true);

        if (address.trim() === "" || addressError !== undefined) {
            document.getElementById("address")?.focus();

            return;
        }

        try {
            const siteId = await create(
                { address, cadence, ...(client === "" ? {} : { clientId: asClientId(client) }), language, ...(name.trim() === "" ? {} : { name }) },
                { shardKey: organizationId },
            );

            try {
                sessionStorage.removeItem("lanthari:adresse");
            } catch {
                // nothing to clear
            }

            capture("site_created");
            await navigate({ params: { siteId: String(siteId) }, to: "/sites/$siteId" });
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    const subtitle = t`Schritt 1 von 3: die Adresse. Danach zeigst du, dass die Website dir gehört, und die erste Prüfung startet von selbst.`;

    if (full) {
        return (
            <>
                <PageHead subtitle={subtitle} title={t`Website hinzufügen`} />
                <PlanFull limit={limits.sites} planName={plan.name} />
            </>
        );
    }

    return (
        <>
            <PageHead
                action={
                    limits.sites - sites.length > 1 ? (
                        <Link className={buttonVariants({ variant: "outline" })} to="/sites/import">
                            <Trans>Mehrere auf einmal</Trans>
                        </Link>
                    ) : undefined
                }
                subtitle={subtitle}
                title={t`Website hinzufügen`}
            />
            <Card>
                <CardContent>
                    <form className="grid max-w-xl gap-6" noValidate onSubmit={(event) => void submit(event)}>
                        <Field error={emptyError ?? addressError} hint={t`Zum Beispiel beispiel-shop.de. Pfade und Parameter werden weggelassen.`} id="address" label={t`Adresse der Website`}>
                            <Input
                                aria-describedby={describedBy("address", { error: emptyError ?? addressError, hint: true })}
                                aria-invalid={emptyError ?? addressError ? true : undefined}
                                autoCapitalize="none"
                                autoComplete="off"
                                autoCorrect="off"
                                id="address"
                                inputMode="url"
                                onChange={(event) => setAddress(event.target.value)}
                                required
                                spellCheck={false}
                                value={address}
                            />
                            {existing ? (
                                <Link className="text-body-sm text-link underline underline-offset-[0.2em]" params={{ siteId: String(existing.site._id) }} to="/sites/$siteId">
                                    <Trans>Zur vorhandenen Website</Trans>
                                </Link>
                            ) : undefined}
                            {check?.origin && !addressError ? <p className="text-body-sm text-muted-foreground">
                                    <Trans>Wir prüfen {check.origin}</Trans>
                                </p> : undefined}
                        </Field>
                        <Field hint={t`Wie die Website in der Übersicht heißt. Leer lassen, dann steht dort die Adresse.`} id="name" label={t`Name (optional)`}>
                            <Input aria-describedby="name-hint" id="name" maxLength={120} onChange={(event) => setName(event.target.value)} value={name} />
                        </Field>
                        <Field hint={t`Der Kunde, dem die Website gehört. Seine Ansprechpartner sehen die Berichte.`} id="client" label={t`Kunde (optional)`}>
                            <ClientSelect aria-describedby="client-hint" clients={clients?.clients} id="client" onChange={setClient} value={client} />
                        </Field>
                        {/* Rarely changed, with sensible defaults: one line says what is set, the controls wait behind it. */}
                        <details className="group rounded-md border px-4 py-3">
                            <summary className="cursor-pointer text-body-sm">
                                <span className="font-semibold">
                                    <Trans>Optionen</Trans>
                                </span>{" "}
                                <span className="text-muted-foreground">
                                    {language === "de" ? t`Deutsch` : t`Englisch`} · {i18n._(CADENCE_WORD[cadence])}
                                </span>
                            </summary>
                            <div className="mt-4 grid gap-6 @md:grid-cols-2">
                                <Field hint={t`Die Sprache der Mails und Berichte zu dieser Website.`} id="language" label={t`Sprache`}>
                                    <OptionSelect aria-describedby="language-hint" id="language" onValueChange={setLanguage} value={language}>
                                        <option value="de">{t`Deutsch`}</option>
                                        <option value="en">{t`Englisch`}</option>
                                    </OptionSelect>
                                </Field>
                                <Field hint={cadenceHint(i18n, plan.name, i18n._(CADENCE_WORD[limits.cadence]))} id="cadence" label={t`Wie oft prüfen`}>
                                    <OptionSelect aria-describedby="cadence-hint" id="cadence" onValueChange={setCadence} value={cadence}>
                                        {[...CADENCES].reverse().map((option) => (
                                            <option disabled={!cadenceAllowed(limits, option)} key={option} value={option}>
                                                {i18n._(CADENCE_WORD[option])}
                                            </option>
                                        ))}
                                    </OptionSelect>
                                </Field>
                            </div>
                        </details>
                        {failure ? (
                            <p className="font-semibold text-destructive" role="alert">
                                {failure}
                            </p>
                        ) : undefined}
                        <div className="flex flex-wrap gap-3">
                            <Button disabled={pending} type="submit">
                                {pending ? <Trans>Wird angelegt …</Trans> : <Trans>Weiter zum Nachweis</Trans>}
                            </Button>
                            <Link className={buttonVariants({ variant: "outline" })} to="/sites">
                                <Trans>Abbrechen</Trans>
                            </Link>
                        </div>
                    </form>
                </CardContent>
            </Card>
        </>
    );
}
