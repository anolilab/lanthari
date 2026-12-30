import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useMutation, useQuery } from "@lunora/react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { api } from "../../lunora/_generated/api";
import { can } from "../../lunora/lib/permissions";
import { MAX_CLIENT_NAME } from "../../lunora/lib/client-name";
import { Field } from "~/components/app/field";
import { useMe } from "~/components/app/me-context";
import { Loading } from "~/components/app/missing";
import { PageHead } from "~/components/app/page-head";
import { Button } from "~/components/ui/button";
import { buttonVariants } from "~/components/ui/button-variants";
import { Card, CardContent } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { errorMessage } from "~/lib/errors";

export const Route = createFileRoute("/_app/clients/")({
    component: ClientsPage,
});

const NoPermission = (): ReactNode => {
    const { t } = useLingui();

    return (
        <>
            <PageHead title={t`Kunden`} />
            <Card className="items-start gap-3 px-6 py-8">
                <p className="font-semibold">
                    <Trans>Dafür fehlt dir die Berechtigung.</Trans>
                </p>
                <p className="text-muted-foreground">
                    <Trans>Kunden legen Admins und Inhaber der Organisation an.</Trans>
                </p>
                <Link className={buttonVariants({ variant: "outline" })} to="/dashboard">
                    <Trans>Zur Übersicht</Trans>
                </Link>
            </Card>
        </>
    );
};

function ClientsPage() {
    const { i18n, t } = useLingui();
    const { organizationId, orgRole } = useMe();
    const navigate = useNavigate();
    const manages = can(orgRole, "clients.manage");
    const listed = useQuery(api.client_records.list, manages ? {} : "skip", { onError: () => undefined, shardKey: organizationId });
    const { mutate: create, pending } = useMutation(api.client_records.create);
    const [name, setName] = useState("");
    const [failure, setFailure] = useState<string>();

    if (!manages) {
        return <NoPermission />;
    }

    if (listed === undefined) {
        return <Loading />;
    }

    const submit = async (event: FormEvent): Promise<void> => {
        event.preventDefault();
        setFailure(undefined);

        try {
            const id = await create({ name }, { shardKey: organizationId });

            setName("");
            await navigate({ params: { clientId: String(id) }, to: "/clients/$clientId" });
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    return (
        <>
            <PageHead
                subtitle={
                    <>
                        <Plural one="# Kunde" other="# Kunden" value={listed.clients.length} />
                        {listed.allowed ? (
                            <>
                                {" · "}
                                <Trans>
                                    {listed.contactsInOrganization} von {listed.maxContactsPerOrganization} Ansprechpartnern
                                </Trans>
                            </>
                        ) : undefined}
                    </>
                }
                title={t`Kunden`}
            />
            <div className="grid gap-8">
                <Card>
                    <CardContent>
                        <form className="grid max-w-xl gap-4" noValidate onSubmit={(event) => void submit(event)}>
                            <Field hint={t`Zu einem Kunden gehören Websites und die Personen, die ihre Berichte sehen.`} id="new-client" label={t`Neuer Kunde`}>
                                <Input
                                    aria-describedby="new-client-hint"
                                    autoComplete="off"
                                    id="new-client"
                                    maxLength={MAX_CLIENT_NAME}
                                    onChange={(event) => setName(event.target.value)}
                                    value={name}
                                />
                            </Field>
                            {failure ? (
                                <p className="text-destructive font-semibold" role="alert">
                                    {failure}
                                </p>
                            ) : undefined}
                            <div>
                                <Button disabled={pending || name.trim() === ""} type="submit">
                                    <Trans>Kunden anlegen</Trans>
                                </Button>
                            </div>
                        </form>
                    </CardContent>
                </Card>
                <Card aria-label={t`Liste der Kunden`} className="border-t-foreground gap-0 border-t-2 py-0" role="region">
                    {listed.clients.length === 0 ? (
                        <CardContent className="text-muted-foreground px-6 py-10">
                            <Trans>Noch kein Kunde. Lege oben den ersten an, dann ordnest du ihm Websites zu.</Trans>
                        </CardContent>
                    ) : (
                        <ul>
                            {listed.clients.map((client) => (
                                <li
                                    className="relative grid items-center gap-x-4 gap-y-1 border-b px-6 py-4 last:border-b-0 @min-[40rem]:grid-cols-[minmax(0,1fr)_auto] [@media(hover:hover)]:hover:bg-muted/50"
                                    key={client.id}
                                >
                                    <Link
                                        className="min-w-0 font-semibold [overflow-wrap:anywhere] underline-offset-[0.2em] after:absolute after:inset-0 [@media(hover:hover)]:hover:underline"
                                        params={{ clientId: client.id }}
                                        to="/clients/$clientId"
                                    >
                                        {client.name}
                                    </Link>
                                    <span className="text-body-sm text-muted-foreground tabular-nums">
                                        <Plural one="# Website" other="# Websites" value={client.sites} />
                                        {listed.allowed ? (
                                            <>
                                                {" · "}
                                                <Trans>
                                                    {client.contacts + client.invites} von {listed.maxContactsPerClient} Ansprechpartnern
                                                </Trans>
                                                {client.contacts + client.invites >= listed.maxContactsPerClient ? (
                                                    <>
                                                        {" · "}
                                                        <strong className="font-semibold text-foreground"><Trans>voll</Trans></strong>
                                                    </>
                                                ) : undefined}
                                            </>
                                        ) : undefined}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                </Card>
            </div>
        </>
    );
}
