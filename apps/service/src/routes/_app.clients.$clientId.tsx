import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useMutation, useQuery } from "@lunora/react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { api } from "../../lunora/_generated/api";
import { can, isClientRole } from "../../lunora/lib/permissions";
import { clientDisplayName, MAX_CLIENT_NAME } from "../../lunora/lib/client-name";
import { authClient } from "../auth-client";
import { ClientContacts } from "~/components/app/client-access";
import { Field } from "~/components/app/field";
import { useMe, type Shard } from "~/components/app/me-context";
import { Loading } from "~/components/app/missing";
import { PageHead } from "~/components/app/page-head";
import { SettingsGroup, SettingsPanel } from "~/components/app/settings-group";
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { buttonVariants } from "~/components/ui/button-variants";
import { Card } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { errorMessage } from "~/lib/errors";
import { asClientId } from "~/lib/ids";

export const Route = createFileRoute("/_app/clients/$clientId")({
    component: ClientPage,
});

const Gone = (): ReactNode => {
    const { t } = useLingui();

    return (
        <>
            <PageHead title={t`Kunde nicht gefunden`} />
            <div className="grid max-w-[65ch] gap-4">
                <p>
                    <Trans>Diesen Kunden gibt es in dieser Organisation nicht, oder nicht mehr.</Trans>
                </p>
                <p>
                    <Link className={buttonVariants({ variant: "outline" })} to="/clients">
                        <Trans>Zu den Kunden</Trans>
                    </Link>
                </p>
            </div>
        </>
    );
};

/**
 * Deleting a client takes its contacts' access away and leaves its websites without a client, so the button stays off until the
 * client's name is typed, as for an organisation. The dialog says how many websites, contacts and invitations are concerned.
 */
const DeleteClientDialog = ({
    client,
    contacts,
    invites,
    onClose,
    ready,
    shard,
    sites,
}: {
    client: { id: string; name: string };
    contacts: number;
    invites: number;
    onClose: () => void;
    /** False until the counts are known: a destructive button is not offered on zeros that are only unloaded. */
    ready: boolean;
    shard: Shard;
    sites: number;
}): ReactNode => {
    const { i18n } = useLingui();
    const navigate = useNavigate();
    const { mutate: remove } = useMutation(api.client_records.remove);
    const { data: org } = authClient.useActiveOrganization();
    const [typed, setTyped] = useState("");
    // The deletion and the removal of those left with nothing are one action: the dialog stays shut to a second click until both are done.
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<string>();
    const [notRemoved, setNotRemoved] = useState(0);

    const confirm = async (): Promise<void> => {
        setBusy(true);
        setFailure(undefined);

        try {
            const { orphans } = await remove({ clientId: asClientId(client.id) }, shard);
            // Whoever is left with no access at all is a client member with nothing to see: they leave the organisation too. Only a member
            // with the client role is ever removed here, whatever the server named.
            const leaving = orphans.flatMap((userId) => org?.members.filter((member) => member.userId === userId && isClientRole(member.role)) ?? []);
            const results = await Promise.all(
                leaving.map(async (member) => authClient.organization.removeMember({ memberIdOrEmail: member.id, organizationId: shard.shardKey })),
            );
            const failed = results.filter((result) => result.error).length;

            if (failed > 0) {
                // The client is gone already; say who is left, so nobody is forgotten, and let the person leave when they have read it.
                setNotRemoved(failed);
                setBusy(false);

                return;
            }

            await navigate({ to: "/clients" });
        } catch (error) {
            setFailure(errorMessage(error, i18n));
            setBusy(false);
        }
    };

    return (
        <AlertDialog
            onOpenChange={(open) => {
                if (!open && !busy) {
                    onClose();
                }
            }}
            open
        >
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        <Trans>{client.name} löschen?</Trans>
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        <Trans>Das lässt sich nicht rückgängig machen.</Trans>
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <ul className="text-body-sm grid gap-1">
                    <li>
                        <Plural
                            one="# Website bleibt bestehen und gehört danach zu keinem Kunden."
                            other="# Websites bleiben bestehen und gehören danach zu keinem Kunden."
                            value={sites}
                        />
                    </li>
                    <li>
                        <Plural one="# Ansprechpartner verliert den Zugang." other="# Ansprechpartner verlieren den Zugang." value={contacts} />
                    </li>
                    <li>
                        <Plural one="# offene Einladung verfällt." other="# offene Einladungen verfallen." value={invites} />
                    </li>
                </ul>
                <label className="text-body-sm grid gap-2 font-semibold">
                    <span>
                        <Trans>
                            Tippe <span className="font-mono">{client.name}</span>, um das Löschen zu bestätigen
                        </Trans>
                    </span>
                    <Input autoComplete="off" onChange={(event) => setTyped(event.target.value)} spellCheck={false} value={typed} />
                </label>
                {failure ? (
                    <p className="text-body-sm text-destructive font-semibold" role="alert">
                        {failure}
                    </p>
                ) : undefined}
                {notRemoved > 0 ? (
                    <p className="text-body-sm font-semibold" role="alert">
                        <Plural
                            one="Der Kunde ist gelöscht. # Person konnte nicht aus der Organisation entfernt werden; sie hat keinen Zugang mehr und steht im Team."
                            other="Der Kunde ist gelöscht. # Personen konnten nicht aus der Organisation entfernt werden; sie haben keinen Zugang mehr und stehen im Team."
                            value={notRemoved}
                        />
                    </p>
                ) : undefined}
                <AlertDialogFooter>
                    {notRemoved > 0 ? (
                        <Button onClick={() => void navigate({ to: "/clients" })} type="button">
                            <Trans>Zu den Kunden</Trans>
                        </Button>
                    ) : (
                        <>
                            <AlertDialogCancel disabled={busy}>
                                <Trans>Abbrechen</Trans>
                            </AlertDialogCancel>
                            <Button disabled={busy || !ready || clientDisplayName(typed) !== client.name} onClick={() => void confirm()} variant="destructive">
                                <Trans>Kunden löschen</Trans>
                            </Button>
                        </>
                    )}
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
};

const RenameClient = ({ id, name, shard }: { id: string; name: string; shard: Shard }): ReactNode => {
    const { i18n, t } = useLingui();
    const { mutate: rename, pending } = useMutation(api.client_records.rename);
    const [draft, setDraft] = useState<string>();
    const [failure, setFailure] = useState<string>();
    const value = draft ?? name;

    const submit = async (event: FormEvent): Promise<void> => {
        event.preventDefault();
        setFailure(undefined);

        try {
            await rename({ clientId: asClientId(id), name: value }, shard);
            setDraft(undefined);
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    return (
        <SettingsPanel>
            <form className="grid gap-4" noValidate onSubmit={(event) => void submit(event)}>
                <Field id="client-name" label={t`Name`}>
                    <Input autoComplete="off" id="client-name" maxLength={MAX_CLIENT_NAME} onChange={(event) => setDraft(event.target.value)} value={value} />
                </Field>
                {failure ? (
                    <p className="text-destructive font-semibold" role="alert">
                        {failure}
                    </p>
                ) : undefined}
                <div>
                    <Button disabled={pending || draft === undefined || draft.trim() === "" || draft.trim() === name} type="submit">
                        <Trans>Name speichern</Trans>
                    </Button>
                </div>
            </form>
        </SettingsPanel>
    );
};

function ClientPage() {
    const { clientId } = Route.useParams();
    const { t } = useLingui();
    const { organizationId, orgRole } = useMe();
    const shard = { shardKey: organizationId };
    const manages = can(orgRole, "clients.manage");
    const [missing, setMissing] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const detail = useQuery(api.client_records.get, manages ? { clientId: asClientId(clientId) } : "skip", { ...shard, onError: () => setMissing(true) });
    const overview = useQuery(api.clients.overview, manages ? {} : "skip", { ...shard, onError: () => undefined });

    if (!manages) {
        return <Gone />;
    }

    if (detail === undefined) {
        return missing ? <Gone /> : <Loading />;
    }

    // Everyone who loses access: the client's contacts.
    const contacts = overview?.contacts.filter((row) => row.clientId === clientId).length ?? 0;
    const invites = overview?.invites.filter((row) => row.clientIds.includes(clientId)).length ?? 0;

    return (
        <>
            <PageHead
                action={
                    <Button onClick={() => setDeleting(true)} variant="outline">
                        <Trans>Kunden löschen</Trans>
                    </Button>
                }
                subtitle={
                    <Link className="underline underline-offset-[0.2em]" to="/clients">
                        <Trans>Alle Kunden</Trans>
                    </Link>
                }
                title={detail.client.name}
            />
            <div className="grid gap-12">
                <SettingsGroup
                    description={t`So steht der Kunde in der Übersicht, bei den Beobachtungen und in den Berichten.`}
                    id="client-name-part"
                    title={t`Name`}
                >
                    <RenameClient id={clientId} name={detail.client.name} shard={shard} />
                </SettingsGroup>
                <SettingsGroup
                    description={t`Die Websites, die zu diesem Kunden gehören. Einen Kunden ordnest du in den Einstellungen der Website zu.`}
                    id="client-sites"
                    title={t`Websites`}
                >
                    <Card className="gap-0 py-0">
                        {detail.sites.length === 0 ? (
                            <p className="text-body-sm text-muted-foreground px-6 py-6">
                                <Trans>Noch keine Website. Wähle in den Einstellungen einer Website diesen Kunden aus.</Trans>
                            </p>
                        ) : (
                            <ul>
                                {detail.sites.map((site) => (
                                    <li className="flex flex-wrap items-baseline justify-between gap-x-4 border-b px-6 py-3 last:border-b-0" key={site.id}>
                                        <Link
                                            className="font-semibold [overflow-wrap:anywhere] underline-offset-[0.2em] [@media(hover:hover)]:hover:underline"
                                            params={{ siteId: site.id }}
                                            to="/sites/$siteId"
                                        >
                                            {site.name}
                                        </Link>
                                        <span className="text-body-sm text-muted-foreground [overflow-wrap:anywhere]">{site.host}</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </Card>
                </SettingsGroup>
                <SettingsGroup
                    description={t`Wer sich mit der eigenen Adresse anmeldet und alle Websites dieses Kunden sieht, auch spätere.`}
                    id="client-contacts"
                    title={t`Ansprechpartner`}
                >
                    <ClientContacts clientId={clientId} />
                </SettingsGroup>
            </div>
            {deleting ? (
                <DeleteClientDialog
                    client={{ id: clientId, name: detail.client.name }}
                    contacts={contacts}
                    invites={invites}
                    onClose={() => setDeleting(false)}
                    ready={overview !== undefined}
                    shard={shard}
                    sites={detail.sites.length}
                />
            ) : undefined}
        </>
    );
}
