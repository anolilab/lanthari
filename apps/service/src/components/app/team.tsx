import type { I18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { ASSIGNABLE_ROLES, canLeave, canTeam, memberRowRights } from "../../../lunora/lib/permissions";
import type { SupportEntry } from "../../../lunora/team";
import { authClient } from "../../auth-client";
import { describedBy } from "~/components/app/described-by";
import { Field } from "~/components/app/field";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "~/components/ui/alert-dialog";
import { PaidPlansNote } from "~/components/paid-plans-note";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { OptionSelect } from "~/components/ui/option-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { leaveTitle, removeTitle, roleOfLabel, transferTitle } from "~/lib/intl/messages";
import { formatDate, formatDateTime } from "~/lib/dates";
import { roleLabel, teamErrorMessage } from "~/lib/team";

export type Organization = NonNullable<ReturnType<typeof authClient.useActiveOrganization>["data"]>;
export type TeamMember = Organization["members"][number];
export type TeamInvitation = Organization["invitations"][number];

/** What a team action returns: better-fetch's `{ error }`. */
type Outcome = { error: { code?: string | undefined; message?: string | undefined } | null };

/** One action: its refusal as a sentence in the active language, or the organization re-read when it went through. */
const attempt = async (action: () => Promise<Outcome>, refetch: () => void | Promise<unknown>, i18n: I18n): Promise<string | undefined> => {
    try {
        const { error } = await action();

        if (error) {
            return teamErrorMessage(error, i18n);
        }

        await refetch();

        return undefined;
    } catch {
        return teamErrorMessage(undefined, i18n);
    }
};

/**
 * Runs one team action at a time: busy while it runs, its refusal as a sentence in the active language, and the organization
 * re-read afterwards. Everything the actions do is checked again by better-auth on the server.
 */
export const useTeamAction = (
    refetch: () => void | Promise<unknown>,
): { busy: boolean; failure: string | undefined; run: (action: () => Promise<Outcome>) => Promise<boolean> } => {
    const { i18n } = useLingui();
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<string>();
    const run = async (action: () => Promise<Outcome>): Promise<boolean> => {
        setBusy(true);
        setFailure(undefined);

        const problem = await attempt(action, refetch, i18n).finally(() => setBusy(false));

        setFailure(problem);

        return problem === undefined;
    };

    return { busy, failure, run };
};

export const Failure = ({ message }: { message: string | undefined }): ReactNode =>
    message ? (
        <p className="text-destructive font-semibold" role="alert">
            {message}
        </p>
    ) : undefined;

const PanelTitle = ({ children, id }: { children: ReactNode; id: string }): ReactNode => (
    <CardTitle className="font-title text-title font-semibold" id={id}>
        {children}
    </CardTitle>
);

const initials = (name: string): string =>
    name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part.charAt(0).toUpperCase())
        .join("");

export const SeatPanel = ({ limit, members, pending }: { limit: number; members: number; pending: number }): ReactNode => {
    const free = Math.max(0, limit - members - pending);

    return (
        <section aria-labelledby="seat-h" className="bg-surface-inverse text-on-surface-inverse grid content-start gap-1 rounded-md px-6 py-6">
            <h2 className="sr-only" id="seat-h">
                <Trans>Plätze</Trans>
            </h2>
            <span className="font-figure text-5xl leading-none font-medium tabular-nums">{members}</span>
            <p className="text-body-sm text-text-on-inverse-secondary">
                <Trans>von {limit} Plätzen belegt</Trans>
            </p>
            <p className="text-body-sm mt-3 flex flex-wrap gap-x-6 gap-y-1">
                <span>
                    <b>{pending}</b> <Plural one="Einladung offen" other="Einladungen offen" value={pending} />
                </span>
                <span>
                    <b>{free}</b> <Plural one="Platz frei" other="Plätze frei" value={free} />
                </span>
            </p>
        </section>
    );
};

export const InviteForm = ({
    className,
    full,
    org,
    refetch,
    viewerRole,
}: {
    className?: string;
    full: boolean;
    org: Organization;
    refetch: () => void | Promise<unknown>;
    viewerRole: string | undefined;
}): ReactNode => {
    const { i18n, t } = useLingui();
    const [email, setEmail] = useState("");
    const [role, setRole] = useState("member");
    const { busy, failure, run } = useTeamAction(refetch);
    const allowed = canTeam(viewerRole, "invitation.create");

    const submit = async (event: FormEvent): Promise<void> => {
        event.preventDefault();

        if (await run(async () => authClient.organization.inviteMember({ email: email.trim(), organizationId: org.id, role: role as "admin" | "member" }))) {
            setEmail("");
        }
    };

    return (
        <Card aria-labelledby="inv-h" className={className} role="region">
            <CardHeader>
                <PanelTitle id="inv-h">
                    <Trans>Person einladen</Trans>
                </PanelTitle>
            </CardHeader>
            {/* The form answers to the panel's own width, not the page's: beside the seats it has half of it, and the address needs the room. */}
            <CardContent className="@container">
                {allowed ? (
                    <form
                        className="grid gap-4 @min-[24rem]:grid-cols-[minmax(0,1fr)_auto] @min-[24rem]:items-end @min-[44rem]:grid-cols-[minmax(0,1fr)_12rem_auto]"
                        noValidate
                        onSubmit={(event) => void submit(event)}
                    >
                        <div className="@min-[24rem]:col-span-2 @min-[44rem]:col-span-1">
                            <Field id="inv-mail" label={t`E-Mail-Adresse`}>
                                <Input
                                    autoCapitalize="none"
                                    autoComplete="off"
                                    autoCorrect="off"
                                    id="inv-mail"
                                    inputMode="email"
                                    onChange={(event) => setEmail(event.target.value)}
                                    required
                                    spellCheck={false}
                                    type="email"
                                    value={email}
                                />
                            </Field>
                        </div>
                        <Field id="inv-role" label={t`Rolle`}>
                            <OptionSelect id="inv-role" onValueChange={setRole} value={role}>
                                {ASSIGNABLE_ROLES.map((entry) => (
                                    <option key={entry} value={entry}>
                                        {roleLabel(entry, i18n)}
                                    </option>
                                ))}
                            </OptionSelect>
                        </Field>
                        <Button disabled={busy || full || email.trim() === ""} type="submit">
                            <Trans>Einladung senden</Trans>
                        </Button>
                    </form>
                ) : (
                    <p className="text-muted-foreground">
                        <Trans>Einladen können Admins und Inhaber der Organisation.</Trans>
                    </p>
                )}
                {allowed && full ? (
                    <p className="mt-4 font-semibold">
                        <Trans>Alle Plätze deines Plans sind belegt oder vergeben. Für mehr Plätze brauchst du einen größeren Plan.</Trans>
                        <PaidPlansNote audience="app" />
                    </p>
                ) : undefined}
                <p className="text-body-sm text-muted-foreground mt-4" id={describedBy("inv-note", { hint: true })}>
                    <Trans>Die Einladung gilt zwei Tage. Die Rolle Inhaber vergibst du über „Inhaberschaft übertragen“ in der Mitgliederliste.</Trans>
                </p>
                <div className="mt-2">
                    <Failure message={failure} />
                </div>
            </CardContent>
        </Card>
    );
};

const Confirm = ({
    action,
    busy,
    children,
    confirm,
    title,
    trigger,
}: {
    action: () => void;
    busy: boolean;
    children: ReactNode;
    confirm: string;
    title: string;
    trigger: ReactNode;
}): ReactNode => (
    <AlertDialog>
        <AlertDialogTrigger render={<Button disabled={busy} size="sm" variant="outline" />}>{trigger}</AlertDialogTrigger>
        <AlertDialogContent>
            <AlertDialogHeader>
                <AlertDialogTitle>{title}</AlertDialogTitle>
                <AlertDialogDescription>{children}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
                <AlertDialogCancel>
                    <Trans>Abbrechen</Trans>
                </AlertDialogCancel>
                <AlertDialogAction onClick={action}>{confirm}</AlertDialogAction>
            </AlertDialogFooter>
        </AlertDialogContent>
    </AlertDialog>
);

/** The buttons of a row: side by side on a card and in a wide table, one above the other between the two, so the name keeps the room. */
const ACTIONS = "inline-flex flex-wrap gap-2 @min-[48rem]:flex-col @min-[48rem]:items-end @min-[64rem]:flex-row";

/** What may be done to a member: hand over ownership, remove. Each asks first. */
const MemberActions = ({ busy, name, onRemove, onTransfer, rights }: { busy: boolean; name: string; onRemove: () => void; onTransfer: () => void; rights: ReturnType<typeof memberRowRights> }): ReactNode => {
    const { i18n } = useLingui();

    return (
        <span className={ACTIONS}>
            {rights.transfer ? (
                <Confirm
                    action={onTransfer}
                    busy={busy}
                    confirm={i18n._(msg`Inhaberschaft übertragen`)}
                    title={transferTitle(i18n, name)}
                    trigger={
                        <>
                            <Trans>Inhaberschaft übertragen</Trans>
                            <span className="sr-only">
                                {" "}
                                <Trans>an {name}</Trans>
                            </span>
                        </>
                    }
                >
                    <Trans>{name} wird Inhaber der Organisation, du wirst Admin. Das kannst nur der neue Inhaber wieder ändern.</Trans>
                </Confirm>
            ) : undefined}
            {rights.remove ? (
                <Confirm
                    action={onRemove}
                    busy={busy}
                    confirm={i18n._(msg`Entfernen`)}
                    title={removeTitle(i18n, name)}
                    trigger={
                        <>
                            <Trans>Entfernen</Trans>
                            <span className="sr-only"> {name}</span>
                        </>
                    }
                >
                    <Trans>{name} verliert den Zugang zur Organisation und ihren Websites. Der Platz wird frei.</Trans>
                </Confirm>
            ) : undefined}
        </span>
    );
};

const MemberRow = ({
    busy,
    member,
    onRemove,
    onRole,
    onTransfer,
    viewerId,
    viewerRole,
}: {
    busy: boolean;
    member: TeamMember;
    onRemove: () => void;
    onRole: (role: string) => void;
    onTransfer: () => void;
    viewerId: string;
    viewerRole: string | undefined;
}): ReactNode => {
    const { i18n } = useLingui();
    const name = member.user.name || member.user.email;
    const isSelf = member.userId === viewerId;
    const rights = memberRowRights({ isSelf, targetRole: member.role, viewerRole });
    const current = ASSIGNABLE_ROLES.find((role) => role === member.role) ?? "member";

    return (
        <TableRow>
            {/* The one column that gives way: a head never wraps by default, and then the actions beside it leave the panel. */}
            <TableHead className="text-foreground h-auto py-3 pl-6 font-normal tracking-normal whitespace-normal normal-case" scope="row">
                <span className="flex items-center gap-3">
                    <span aria-hidden="true" className="text-body-sm hidden size-9 shrink-0 place-items-center rounded-full border font-semibold @min-[64rem]:grid">
                        {initials(name)}
                    </span>
                    <span className="grid min-w-0">
                        <b className="text-body-sm [overflow-wrap:anywhere]">
                            {isSelf ? (
                                <>
                                    {name} <Trans>(du)</Trans>
                                </>
                            ) : (
                                name
                            )}
                        </b>
                        <span className="text-body-sm text-muted-foreground [overflow-wrap:anywhere]">{member.user.email}</span>
                    </span>
                </span>
            </TableHead>
            <TableCell>
                {rights.changeRole ? (
                    <OptionSelect
                        aria-label={roleOfLabel(i18n, name)}
                        className="w-40" size="sm"
                        disabled={busy}
                        onValueChange={onRole}
                        value={current}
                    >
                        {ASSIGNABLE_ROLES.map((role) => (
                            <option key={role} value={role}>
                                {roleLabel(role, i18n)}
                            </option>
                        ))}
                    </OptionSelect>
                ) : (
                    roleLabel(member.role, i18n)
                )}
            </TableCell>
            <TableCell className="px-4">{formatDate(member.createdAt, i18n)}</TableCell>
            <TableCell className="pr-6 text-right">
                <MemberActions busy={busy} name={name} onRemove={onRemove} onTransfer={onTransfer} rights={rights} />
            </TableCell>
        </TableRow>
    );
};

/** A member on a narrow screen: the same facts and controls as a table row, stacked, so nothing is cut off. */
const MemberCard = ({
    busy,
    member,
    onRemove,
    onRole,
    onTransfer,
    viewerId,
    viewerRole,
}: {
    busy: boolean;
    member: TeamMember;
    onRemove: () => void;
    onRole: (role: string) => void;
    onTransfer: () => void;
    viewerId: string;
    viewerRole: string | undefined;
}): ReactNode => {
    const { i18n } = useLingui();
    const name = member.user.name || member.user.email;
    const isSelf = member.userId === viewerId;
    const rights = memberRowRights({ isSelf, targetRole: member.role, viewerRole });
    const current = ASSIGNABLE_ROLES.find((role) => role === member.role) ?? "member";

    return (
        <li className="grid gap-3 px-6 py-4">
            <div className="grid min-w-0">
                <b className="[overflow-wrap:anywhere]">
                    {name}
                    {isSelf ? (
                        <>
                            {" "}
                            <Trans>(du)</Trans>
                        </>
                    ) : undefined}
                </b>
                <span className="text-body-sm text-muted-foreground [overflow-wrap:anywhere]">{member.user.email}</span>
            </div>
            {rights.changeRole ? (
                <OptionSelect aria-label={roleOfLabel(i18n, name)} className="w-full" disabled={busy} onValueChange={onRole} value={current}>
                    {ASSIGNABLE_ROLES.map((role) => (
                        <option key={role} value={role}>
                            {roleLabel(role, i18n)}
                        </option>
                    ))}
                </OptionSelect>
            ) : (
                <p className="text-body-sm">{roleLabel(member.role, i18n)}</p>
            )}
            {rights.transfer || rights.remove ? <MemberActions busy={busy} name={name} onRemove={onRemove} onTransfer={onTransfer} rights={rights} /> : undefined}
        </li>
    );
};

export const MembersPanel = ({
    org,
    refetch,
    viewerId,
    viewerRole,
}: {
    org: Organization;
    refetch: () => void | Promise<unknown>;
    viewerId: string;
    viewerRole: string | undefined;
}): ReactNode => {
    const { i18n } = useLingui();
    const { busy, failure, run } = useTeamAction(refetch);
    const self = org.members.find((member) => member.userId === viewerId);

    const handlers = (member: TeamMember) => ({
        onRemove: () =>
                                    void run(async () => authClient.organization.removeMember({ memberIdOrEmail: member.id, organizationId: org.id })),
        onRole: (role: string) =>
                                    void run(async () =>
                                        authClient.organization.updateMemberRole({
                                            memberId: member.id,
                                            organizationId: org.id,
                                            role: role as "admin" | "member",
                                        }),
                                    ),
        onTransfer: () =>
                                    void run(async () => {
                                        // Owner first, so a failure between the two calls leaves two owners, never none.
                                        const promoted = await authClient.organization.updateMemberRole({
                                            memberId: member.id,
                                            organizationId: org.id,
                                            role: "owner",
                                        });

                                        return promoted.error || !self
                                            ? promoted
                                            : authClient.organization.updateMemberRole({ memberId: self.id, organizationId: org.id, role: "admin" });
                                    }).then((done) => {
                                        if (done) {
                                            globalThis.location.reload();
                                        }
                                    }),
    });

    return (
        <Card aria-labelledby="mem-h" className="gap-0 py-0" role="region">
            <CardHeader className="flex flex-row flex-wrap items-baseline justify-between gap-x-4 px-6 pt-6 pb-4">
                <PanelTitle id="mem-h">
                    <Trans>Mitglieder</Trans>
                </PanelTitle>
                <span className="text-muted-foreground">
                    <Plural one="# Person" other="# Personen" value={org.members.length} />
                </span>
            </CardHeader>
            <CardContent className="p-0">
                {/* A narrow column gets cards; the table needs about 48rem for its columns and controls. */}
                <ul aria-label={i18n._(msg`Mitglieder der Organisation`)} className="divide-y border-t @min-[48rem]:hidden">
                    {org.members.map((member) => (
                        <MemberCard busy={busy} key={member.id} member={member} {...handlers(member)} viewerId={viewerId} viewerRole={viewerRole} />
                    ))}
                </ul>
                <Table className="hidden @min-[48rem]:table">
                    <caption className="sr-only">
                        <Trans>Mitglieder der Organisation</Trans>
                    </caption>
                    <TableHeader>
                        <TableRow>
                            <TableHead className="px-6">
                                <Trans>Mitglied</Trans>
                            </TableHead>
                            <TableHead className="px-2">
                                <Trans>Rolle</Trans>
                            </TableHead>
                            <TableHead>
                                <Trans>Dabei seit</Trans>
                            </TableHead>
                            <TableHead className="pr-6 text-right">
                                <span className="sr-only">
                                    <Trans>Aktion</Trans>
                                </span>
                            </TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {org.members.map((member) => (
                            <MemberRow busy={busy} key={member.id} member={member} {...handlers(member)} viewerId={viewerId} viewerRole={viewerRole} />
                        ))}
                    </TableBody>
                </Table>
                <div className="px-6 pb-4">
                    <Failure message={failure} />
                </div>
            </CardContent>
        </Card>
    );
};

interface InvitationProps {
    busy: boolean;
    invitation: TeamInvitation;
    onCancel: () => void;
    onResend: () => void;
}

/** What may be done to an open invitation: send it again, take it back. */
const InvitationActions = ({ busy, invitation: { email }, onCancel, onResend }: InvitationProps): ReactNode => (
    <span className={ACTIONS}>
        <Button disabled={busy} onClick={onResend} size="sm" variant="outline">
            <Trans>Erneut senden</Trans>
            <span className="sr-only">
                {" "}
                <Trans>an {email}</Trans>
            </span>
        </Button>
        <Button disabled={busy} onClick={onCancel} size="sm" variant="ghost">
            <Trans>Zurückziehen</Trans>
            <span className="sr-only"> {email}</span>
        </Button>
    </span>
);

const InvitationRow = (props: InvitationProps): ReactNode => {
    const { i18n } = useLingui();
    const { invitation } = props;

    return (
        <TableRow>
            <TableHead className="text-foreground text-body-sm h-auto px-6 py-3 font-semibold tracking-normal [overflow-wrap:anywhere] whitespace-normal normal-case" scope="row">
                {invitation.email}
            </TableHead>
            <TableCell className="px-4">{roleLabel(invitation.role, i18n)}</TableCell>
            <TableCell className="px-4">{formatDateTime(invitation.expiresAt, i18n)}</TableCell>
            <TableCell className="pr-6 text-right">
                <InvitationActions {...props} />
            </TableCell>
        </TableRow>
    );
};

/** An open invitation on a narrow screen, stacked like a member: in the table its end date and its buttons lay outside the screen. */
const InvitationCard = (props: InvitationProps): ReactNode => {
    const { i18n } = useLingui();
    const { invitation } = props;
    const until = formatDateTime(invitation.expiresAt, i18n);

    return (
        <li className="grid gap-3 px-6 py-4">
            <div className="grid min-w-0">
                <b className="[overflow-wrap:anywhere]">{invitation.email}</b>
                <span className="text-body-sm text-muted-foreground">
                    {roleLabel(invitation.role, i18n)} · <Trans>läuft ab am {until}</Trans>
                </span>
            </div>
            <InvitationActions {...props} />
        </li>
    );
};

export const InvitationsPanel = ({
    invitations,
    org,
    refetch,
}: {
    invitations: TeamInvitation[];
    org: Organization;
    refetch: () => void | Promise<unknown>;
}): ReactNode => {
    const { i18n } = useLingui();
    const { busy, failure, run } = useTeamAction(refetch);
    const propsOf = (invitation: TeamInvitation): InvitationProps => ({
        busy,
        invitation,
        onCancel: () => void run(async () => authClient.organization.cancelInvitation({ invitationId: invitation.id })),
        onResend: () =>
            void run(async () =>
                authClient.organization.inviteMember({ email: invitation.email, organizationId: org.id, resend: true, role: invitation.role as "admin" | "member" }),
            ),
    });

    return (
        <Card aria-labelledby="pend-h" className="gap-0 py-0" role="region">
            <CardHeader className="flex flex-row flex-wrap items-baseline justify-between gap-x-4 px-6 pt-6 pb-4">
                <PanelTitle id="pend-h">
                    <Trans>Offene Einladungen</Trans>
                </PanelTitle>
                <span className="text-muted-foreground">
                    <Plural one="# Einladung" other="# Einladungen" value={invitations.length} />
                </span>
            </CardHeader>
            <CardContent className="p-0">
                {invitations.length === 0 ? (
                    <p className="text-muted-foreground px-6 pb-6">
                        <Trans>Keine offenen Einladungen.</Trans>
                    </p>
                ) : (
                    <>
                        <ul aria-label={i18n._(msg`Offene Einladungen`)} className="divide-y border-t @min-[48rem]:hidden">
                            {invitations.map((invitation) => (
                                <InvitationCard key={invitation.id} {...propsOf(invitation)} />
                            ))}
                        </ul>
                        <Table className="hidden @min-[48rem]:table">
                            <caption className="sr-only">
                                <Trans>Offene Einladungen</Trans>
                            </caption>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="px-6">
                                        <Trans>E-Mail-Adresse</Trans>
                                    </TableHead>
                                    <TableHead>
                                        <Trans>Rolle</Trans>
                                    </TableHead>
                                    <TableHead>
                                        <Trans>Läuft ab</Trans>
                                    </TableHead>
                                    <TableHead className="pr-6 text-right">
                                        <span className="sr-only">
                                            <Trans>Aktion</Trans>
                                        </span>
                                    </TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {invitations.map((invitation) => (
                                    <InvitationRow key={invitation.id} {...propsOf(invitation)} />
                                ))}
                            </TableBody>
                        </Table>
                    </>
                )}
                <div className="px-6 pb-4">
                    <Failure message={failure} />
                </div>
            </CardContent>
        </Card>
    );
};

export const LeavePanel = ({ org, ownerCount, viewerRole }: { org: Organization; ownerCount: number; viewerRole: string | undefined }): ReactNode => {
    const { i18n, t } = useLingui();
    const { busy, failure, run } = useTeamAction(() => {});
    const orgName = org.name;
    const allowed = canLeave({ ownerCount, viewerRole });

    return (
        <Card aria-labelledby="leave-h" role="region">
            <CardHeader>
                <PanelTitle id="leave-h">
                    <Trans>Organisation verlassen</Trans>
                </PanelTitle>
            </CardHeader>
            <CardContent className="grid justify-items-start gap-4">
                {allowed ? (
                    <>
                        <p className="text-muted-foreground">
                            <Trans>Du verlierst den Zugang zu {orgName}. Eine neue Einladung bringt dich wieder hinein.</Trans>
                        </p>
                        <Confirm
                            action={() =>
                                void run(async () => authClient.organization.leave({ organizationId: org.id })).then((done) => {
                                    if (done) {
                                        globalThis.location.assign("/auth/organizations");
                                    }
                                })
                            }
                            busy={busy}
                            confirm={t`Verlassen`}
                            title={leaveTitle(i18n, orgName)}
                            trigger={t`Organisation verlassen`}
                        >
                            <Trans>Du verlierst den Zugang zu den Websites und Berichten dieser Organisation.</Trans>
                        </Confirm>
                    </>
                ) : (
                    <p className="text-muted-foreground">
                        <Trans>
                            Du bist der einzige Inhaber. Übertrage zuerst die Inhaberschaft an ein anderes Mitglied, dann kannst du gehen. Eine Organisation
                            ohne Inhaber gibt es nicht.
                        </Trans>
                    </p>
                )}
                <Failure message={failure} />
            </CardContent>
        </Card>
    );
};

const SupportRow = ({ entry, names }: { entry: SupportEntry; names: ReadonlyMap<string, string> }): ReactNode => {
    const { i18n, t } = useLingui();
    const who = (entry.subjectId && names.get(entry.subjectId)) || t`ein Mitglied`;

    return (
        <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
            <span>
                {entry.action === "support.impersonation_started" ? (
                    <Trans>
                        Der Support hat sich als <b>{who}</b> angemeldet.
                    </Trans>
                ) : (
                    <Trans>
                        Der Support hat den Zugang als <b>{who}</b> beendet.
                    </Trans>
                )}
            </span>
            <span className="text-body-sm text-muted-foreground">{formatDateTime(entry.at, i18n)}</span>
        </li>
    );
};

export const SupportPanel = ({ entries, names }: { entries: readonly SupportEntry[] | undefined; names: ReadonlyMap<string, string> }): ReactNode => (
    <Card aria-labelledby="sup-h" role="region">
        <CardHeader>
            <PanelTitle id="sup-h">
                <Trans>Zugriffe des Supports</Trans>
            </PanelTitle>
        </CardHeader>
        <CardContent>
            {entries === undefined ? (
                <div aria-busy="true" className="h-10" />
            ) : entries.length === 0 ? (
                <p className="text-muted-foreground">
                    <Trans>Der Support hat bisher nicht in deine Organisation geschaut.</Trans>
                </p>
            ) : (
                <ul className="divide-y">
                    {entries.map((entry) => (
                        <SupportRow entry={entry} key={`${entry.at}-${entry.action}-${entry.subjectId ?? ""}`} names={names} />
                    ))}
                </ul>
            )}
        </CardContent>
    </Card>
);

export const RoleNotes = (): ReactNode => (
    <Card aria-labelledby="roles-h" role="region">
        <CardHeader>
            <PanelTitle id="roles-h">
                <Trans>Was die Rollen dürfen</Trans>
            </PanelTitle>
        </CardHeader>
        <CardContent>
            <ul className="grid gap-3 @min-[40rem]:grid-cols-2">
                <li className="grid content-start gap-0.5">
                    <b>
                        <Trans>Inhaber</Trans>
                    </b>
                    <span className="text-muted-foreground">
                        <Trans>Abrechnung, Organisation löschen, Inhaberschaft übertragen</Trans>
                    </span>
                </li>
                <li className="grid content-start gap-0.5">
                    <b>
                        <Trans>Admin</Trans>
                    </b>
                    <span className="text-muted-foreground">
                        <Trans>Mitglieder, Websites, Einstellungen</Trans>
                    </span>
                </li>
                <li className="grid content-start gap-0.5">
                    <b>
                        <Trans>Mitglied</Trans>
                    </b>
                    <span className="text-muted-foreground">
                        <Trans>Prüfungen starten, Status setzen, Berichte exportieren</Trans>
                    </span>
                </li>
                <li className="grid content-start gap-0.5">
                    <b>
                        <Trans>Betrachter</Trans>
                    </b>
                    <span className="text-muted-foreground">
                        <Trans>Websites und Berichte nur lesen</Trans>
                    </span>
                </li>
                <li className="grid content-start gap-0.5">
                    <b>
                        <Trans>Kunde</Trans>
                    </b>
                    <span className="text-muted-foreground">
                        <Trans>Nur die freigegebenen Websites und ihre Berichte lesen. Belegt keinen Platz.</Trans>
                    </span>
                </li>
            </ul>
        </CardContent>
    </Card>
);
