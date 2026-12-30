import { Trans, useLingui } from "@lingui/react/macro";
import { useAction, useMutation, useQuery } from "@lunora/react";
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import { contactCounts } from "../../../lunora/lib/client-caps";
import { isClientRole } from "../../../lunora/lib/permissions";
import { authClient } from "../../auth-client";
import { Field } from "~/components/app/field";
import { useMe } from "~/components/app/me-context";
import { PaidPlansNote } from "~/components/paid-plans-note";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { OptionSelect } from "~/components/ui/option-select";
import { usePostHog } from "~/hooks/use-posthog";
import { askForMoreHref } from "~/lib/contact-cap";
import { contactsProblem, errorMessage } from "~/lib/errors";
import { asClientId } from "~/lib/ids";
import { formatWhen } from "~/lib/site-row";
import { teamErrorMessage } from "~/lib/team";
import { useNow } from "~/lib/use-debounced";

/** How many of the latest entries of the history show; the rest sit behind "Ältere Einträge". */
const HISTORY_SHOWN = 5;
/** How often the count looks again at which invitations have lapsed. */
const CLOCK_TICK_MS = 60_000;

/**
 * The contacts of one client, on the client's page (owners and admins): who can see its websites, the invitations still open, and an
 * invitation for a new contact of the client. A contact is the agency's customer: they read the websites of the client they are
 * given, and nothing else; they take no seat of the plan. The invitation is two steps that the server checks together: the client
 * and the caps are held first (`clients.invite`), then the invitation with the role `client` is sent (the hold is what lets it through).
 */
export const ClientContacts = ({ clientId }: { clientId: string }): ReactNode => {
    const { organizationId } = useMe();
    const { i18n, t } = useLingui();
    const shard = { shardKey: organizationId };
    const overview = useQuery(api.clients.overview, {}, { ...shard, onError: () => undefined });
    const history = useQuery(api.clients.history, { clientId: asClientId(clientId) }, { ...shard, onError: () => undefined });
    const { data: org, refetch } = authClient.useActiveOrganization();
    const { mutate: invite } = useMutation(api.clients.invite);
    const { capture } = usePostHog();
    const { mutate: cancelInvite } = useMutation(api.clients.cancelInvite);
    const { call: addContact } = useAction(api.clients.addContact);
    const { mutate: removeContact } = useMutation(api.clients.removeContact);
    const [email, setEmail] = useState("");
    const [existing, setExisting] = useState("");
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<string>();
    const [sent, setSent] = useState<"added" | "invited" | undefined>();
    const now = useNow(CLOCK_TICK_MS);

    if (overview === undefined || org === undefined || org === null) {
        return undefined;
    }

    const people = new Map(org.members.filter((member) => isClientRole(member.role)).map((member) => [member.userId, { id: member.id, label: member.user.name ? `${member.user.name} (${member.user.email})` : member.user.email }]));
    const names = new Map(org.members.map((member) => [member.userId, member.user.name || member.user.email]));
    const who = (userId: string | undefined): string => (userId === undefined ? undefined : names.get(userId)) ?? t`Entfernte Person`;
    const mine = overview.contacts.filter((row) => row.clientId === clientId);
    // Members who hold the client role and are not contacts of this client yet: they need no invitation, only this client.
    const eligible = [...people].filter(([userId]) => !mine.some((contact) => contact.userId === userId));
    const waiting = overview.invites.filter((entry) => entry.clientIds.includes(clientId));
    const perClient = overview.maxPerClient;
    const perOrganization = overview.maxPerOrganization;
    const { inClient, inOrganization } = contactCounts({ clientId, holds: { contacts: overview.contacts, invites: overview.invites }, now });
    const atClientCap = inClient >= perClient;
    const atOrganizationCap = inOrganization >= perOrganization;
    const holds = { contacts: overview.contacts, invites: overview.invites };
    // What the server would refuse for this person or address: one already counted (renewed, or given one more client) is not counted twice.
    const addBlocked = (except: { exceptEmail?: string; exceptUserId?: string }): boolean => {
        const after = contactCounts({ clientId, holds, now, ...except });

        return after.inClient + 1 > perClient || after.inOrganization + 1 > perOrganization;
    };
    const address = email.trim().toLowerCase();
    const typed = org.members.find((entry) => isClientRole(entry.role) && entry.user.email.toLowerCase() === address);
    const typedBlocked = addBlocked(typed === undefined ? { exceptEmail: address } : { exceptUserId: typed.userId });
    const existingBlocked = addBlocked({ exceptUserId: existing });
    const capProblem = atClientCap ? "client" : atOrganizationCap ? "organization" : undefined;
    const organizationName = org.name;
    const askForMore = askForMoreHref(
        t`Mehr Ansprechpartner für ${organizationName}`,
        [
            t`Hallo,`,
            "",
            t`ich brauche mehr Ansprechpartner für meine Organisation.`,
            "",
            t`Organisation: ${organizationName} (${organizationId})`,
            t`Aktuelle Grenze: ${perClient} je Kunde, ${perOrganization} in der Organisation`,
        ].join("\n"),
    );

    const run = async (action: () => Promise<void>): Promise<void> => {
        setBusy(true);
        setFailure(undefined);
        setSent(undefined);

        await action()
            .catch((error: unknown) => setFailure(errorMessage(error, i18n)))
            .finally(() => setBusy(false));
    };

    const send = async (event: FormEvent): Promise<void> => {
        event.preventDefault();
        await run(async () => {
            // Someone who is a client of the organisation already needs no invitation: they become a contact of this client too.
            if (typed !== undefined) {
                await addContact({ clientId: asClientId(clientId), userId: typed.userId }, shard);
                setEmail("");
                setSent("added");

                return;
            }

            const { added } = await invite({ clientId: asClientId(clientId), email: address }, shard);
            // An address that has a pending invitation gets it again (better-auth refuses a second one); the hold decides what accepting grants.
            const pending = org.invitations.some((entry) => entry.status === "pending" && entry.email.toLowerCase() === address && isClientRole(entry.role));
            const { error } = await authClient.organization.inviteMember({ email: address, organizationId, resend: pending, role: "client" as never });

            if (error) {
                // What this call added to the hold was made for an invitation that was not sent: give it back, or it counts against the caps for two days. A hold that was there before stays.
                await cancelInvite({ added, clientId: asClientId(clientId), email: address }, shard).catch(() => undefined);
                setFailure(teamErrorMessage(error, i18n));

                return;
            }

            setEmail("");
            setSent("invited");
            capture("client_invited");
            await refetch();
        });
    };

    const addExisting = async (): Promise<void> => {
        await run(async () => {
            await addContact({ clientId: asClientId(clientId), userId: existing }, shard);
            setExisting("");
            setSent("added");
        });
    };

    /** Takes the client from a person; one who would be left with nothing is removed, which ends their access at once. */
    const withdraw = async (userId: string): Promise<void> => {
        await run(async () => {
            const { remaining } = await removeContact({ clientId: asClientId(clientId), userId }, shard);

            if (remaining > 0) {
                return;
            }

            const row = people.get(userId);
            const { error } = await authClient.organization.removeMember({ memberIdOrEmail: row?.id ?? userId, organizationId });

            if (error) {
                setFailure(teamErrorMessage(error, i18n));

                return;
            }

            await refetch();
        });
    };

    const cancel = async (address: string): Promise<void> => {
        await run(async () => {
            const row = org.invitations.find((entry) => entry.status === "pending" && entry.email.toLowerCase() === address);

            if (row) {
                const { error } = await authClient.organization.cancelInvitation({ invitationId: row.id });

                if (error) {
                    setFailure(teamErrorMessage(error, i18n));

                    return;
                }
            }

            await cancelInvite({ email: address }, shard);
            await refetch();
        });
    };

    const historyRow = (row: NonNullable<typeof history>[number]): ReactNode => {
        const actor = who(row.actorId);
        const person = who(row.subjectId);

        return (
            <li className="[overflow-wrap:anywhere]" key={`${row.action}-${row.at}-${row.subjectId ?? ""}`}>
                {row.action === "client.contact_added" ? <Trans>{actor} hat {person} hinzugefügt</Trans> : undefined}
                {row.action === "client.contact_ended" ? <Trans>{actor} hat {person} den Zugang beendet</Trans> : undefined}
                {row.action === "client.joined" ? <Trans>{person} hat die Einladung angenommen</Trans> : undefined}
                {row.action === "client.invited" ? <Trans>{actor} hat einen Ansprechpartner eingeladen</Trans> : undefined}
                {" · "}
                <time dateTime={new Date(row.at).toISOString()}>{formatWhen(row.at, i18n)}</time>
            </li>
        );
    };

    return (
        // The group around it ("Ansprechpartner") is the visible title; the region keeps a name of its own for a screen reader.
        <Card aria-label={t`Zugang für Ansprechpartner`} role="region">
            <CardContent className="grid gap-4">
                <p className="max-w-[65ch] text-body-sm text-muted-foreground">
                    <Trans>
                        Ein Ansprechpartner des Kunden meldet sich mit seiner eigenen Adresse an und sieht nur die Websites dieses Kunden, auch spätere: den letzten Bericht, die früheren Prüfungen und den Stand der Beobachtungen. Er kann nichts ändern. Die
                        Seiten tragen deinen Namen und dein Logo, wenn du sie unter Berichte eingestellt hast. Ansprechpartner belegen keinen Platz im Team.
                    </Trans>
                </p>
                {overview.allowed ? undefined : (
                    <p className="font-semibold">
                        <Trans>Den Zugang für Ansprechpartner gibt es im Plan Agency.</Trans>
                        <PaidPlansNote audience="app" />
                    </p>
                )}
                {overview.allowed ? (
                    <p className="tabular-nums">
                        <Trans>
                            {inClient} von {perClient} Ansprechpartnern, in der Organisation {inOrganization} von {perOrganization}
                        </Trans>
                    </p>
                ) : undefined}
                {mine.length > 0 ? (
                    <ul aria-label={t`Ansprechpartner mit Zugang`} className="grid gap-2">
                        {mine.map((client) => (
                            <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md border px-4 py-3" key={client.userId}>
                                <span className="min-w-0 [overflow-wrap:anywhere]">
                                    {people.get(client.userId)?.label ?? t`Ansprechpartner`}
                                </span>
                                <Button
                                    disabled={busy}
                                    onClick={() => {
                                        void withdraw(client.userId);
                                    }}
                                    variant="outline"
                                >
                                    <Trans>Zugang beenden</Trans>
                                </Button>
                            </li>
                        ))}
                    </ul>
                ) : undefined}
                {waiting.length > 0 ? (
                    <ul aria-label={t`Offene Einladungen an Ansprechpartner`} className="grid gap-2">
                        {waiting.map((entry) => (
                            <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md border border-dashed px-4 py-3" key={entry.email}>
                                <span className="min-w-0 [overflow-wrap:anywhere]">
                                    {entry.email}
                                    <span className="ml-2 text-body-sm text-muted-foreground">
                                        <Trans>eingeladen, gültig bis {formatWhen(entry.expiresAt, i18n)}</Trans>
                                    </span>
                                </span>
                                <Button
                                    disabled={busy}
                                    onClick={() => {
                                        void cancel(entry.email);
                                    }}
                                    variant="outline"
                                >
                                    <Trans>Einladung zurückziehen</Trans>
                                </Button>
                            </li>
                        ))}
                    </ul>
                ) : undefined}
                {overview.allowed && capProblem !== undefined ? (
                    <p className="max-w-[65ch] font-semibold" id="client-cap-notice">
                        {contactsProblem(capProblem, i18n)}{" "}
                        <a className="underline underline-offset-[0.2em]" href={askForMore}>
                            <Trans>Mehr Ansprechpartner anfragen</Trans>
                        </a>
                    </p>
                ) : undefined}
                {overview.allowed && eligible.length > 0 ? (
                    <div className="grid max-w-[40rem] gap-3">
                        <Field hint={t`Wer schon Zugang zu einem anderen Kunden hat, braucht keine neue Einladung.`} id="client-existing" label={t`Vorhandene Person hinzufügen`}>
                            <OptionSelect aria-describedby="client-existing-hint" disabled={busy || atClientCap} id="client-existing" onValueChange={setExisting} value={existing}>
                                <option value="">{t`Person wählen`}</option>
                                {eligible.map(([userId, person]) => (
                                    <option key={userId} value={userId}>
                                        {person.label}
                                    </option>
                                ))}
                            </OptionSelect>
                        </Field>
                        <div>
                            <Button
                                aria-describedby={existingBlocked ? "client-cap-notice" : undefined}
                                disabled={busy || existing === "" || existingBlocked}
                                onClick={() => {
                                    void addExisting();
                                }}
                                type="button"
                            >
                                <Trans>Hinzufügen</Trans>
                            </Button>
                        </div>
                    </div>
                ) : undefined}
                {overview.allowed ? (
                    <form className="grid max-w-[40rem] gap-3" onSubmit={(event) => void send(event)}>
                        <Field hint={t`Die Einladung gilt zwei Tage. Ein Kunde kann ${perClient} Ansprechpartner haben, eine Organisation ${perOrganization}.`} id="client-email" label={t`E-Mail-Adresse des Ansprechpartners`}>
                            <Input aria-describedby="client-email-hint" autoComplete="off" disabled={atClientCap} id="client-email" onChange={(event) => setEmail(event.target.value)} required type="email" value={email} />
                        </Field>
                        <div className="flex flex-wrap items-center gap-3">
                            <Button aria-describedby={typedBlocked ? "client-cap-notice" : undefined} disabled={busy || email.trim() === "" || typedBlocked} type="submit">
                                <Trans>Ansprechpartner einladen</Trans>
                            </Button>
                            <span className="empty:sr-only" role="status">
                                {sent === undefined ? undefined : sent === "added" ? <Trans>Die Person hat jetzt auch Zugang zu diesem Kunden.</Trans> : <Trans>Die Einladung ist unterwegs.</Trans>}
                            </span>
                        </div>
                    </form>
                ) : undefined}
                {failure ? (
                    <p className="font-semibold text-destructive" role="alert">
                        {failure}
                    </p>
                ) : undefined}
                {history !== undefined && history.length > 0 ? (
                    <div className="grid gap-2">
                        <h3 className="text-body-sm font-semibold">
                            <Trans>Verlauf</Trans>
                        </h3>
                        <ul aria-label={t`Verlauf der Zugänge`} className="grid gap-1 text-body-sm text-muted-foreground">
                            {history.slice(0, HISTORY_SHOWN).map(historyRow)}
                        </ul>
                        {history.length > HISTORY_SHOWN ? (
                            <details className="text-body-sm text-muted-foreground">
                                <summary className="cursor-pointer underline underline-offset-[0.2em]">
                                    <Trans>Ältere Einträge</Trans>
                                </summary>
                                <ul className="mt-2 grid gap-1">{history.slice(HISTORY_SHOWN).map(historyRow)}</ul>
                            </details>
                        ) : undefined}
                    </div>
                ) : undefined}
            </CardContent>
        </Card>
    );
};
