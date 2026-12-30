import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";

import { authClient } from "../auth-client";
import { Failure } from "~/components/app/team";
import { FOCUS_TITLE, FocusFrame } from "~/components/landing/focus-frame";
import { Button } from "~/components/ui/button";
import { buttonVariants } from "~/components/ui/button-variants";
import { invitationToOrganization, invitationToService } from "~/lib/intl/messages";
import { roleLabel, teamErrorMessage } from "~/lib/team";
import { NOINDEX_NOFOLLOW } from "~/lib/seo";

interface Search {
    email?: string;
    invitationId?: string;
}

export const Route = createFileRoute("/invitation")({
    validateSearch: (search: Record<string, unknown>): Search => ({
        ...(typeof search["email"] === "string" ? { email: search["email"] } : {}),
        ...(typeof search["invitationId"] === "string" ? { invitationId: search["invitationId"] } : {}),
    }),
    component: InvitationPage,
    head: ({ match }) => ({ meta: [NOINDEX_NOFOLLOW, { title: match.context.i18n._(msg`Einladung`) }] }),
});

const Shell = ({ children, title }: { children: ReactNode; title: string }): ReactNode => (
    <FocusFrame labelledBy="invitation-h">
        <div className="grid justify-items-start gap-4">
            <h1 className={FOCUS_TITLE} id="invitation-h">
                {title}
            </h1>
            {children}
        </div>
    </FocusFrame>
);

/** The way back to this page after signing in or signing up; only a same-origin path, which the auth screens insist on. */
const returnPath = ({ email, invitationId }: Search): string =>
    `/invitation?${new URLSearchParams({ ...(invitationId ? { invitationId } : {}), ...(email ? { email } : {}) }).toString()}`;

const SignedOut = ({ search }: { search: Search }): ReactNode => {
    const { i18n } = useLingui();
    const { email } = search;
    const query = { redirectTo: returnPath(search), ...(search.email ? { email: search.email } : {}) };

    return (
        <Shell title={invitationToService(i18n)}>
            <p className="text-muted-foreground">
                {email ? (
                    <Trans>
                        Du wurdest in eine Organisation eingeladen. Melde dich mit der eingeladenen Adresse {email} an oder lege ein Konto an. Danach kannst du
                        die Einladung annehmen.
                    </Trans>
                ) : (
                    <Trans>
                        Du wurdest in eine Organisation eingeladen. Melde dich mit der eingeladenen Adresse an oder lege ein Konto an. Danach kannst du die
                        Einladung annehmen.
                    </Trans>
                )}
            </p>
            <div className="flex flex-wrap gap-3">
                <Link className={buttonVariants()} params={{ view: "sign-in" }} search={query as never} to="/auth/$view">
                    <Trans>Anmelden</Trans>
                </Link>
                <Link className={buttonVariants({ variant: "outline" })} params={{ view: "sign-up" }} search={query as never} to="/auth/$view">
                    <Trans>Konto anlegen</Trans>
                </Link>
            </div>
        </Shell>
    );
};

const Decision = ({ invitationId }: { invitationId: string }): ReactNode => {
    const { i18n, t } = useLingui();
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<string>();
    const { data: loaded, isPending } = useQuery({
        queryFn: async () => authClient.organization.getInvitation({ query: { id: invitationId } }),
        queryKey: ["invitation", invitationId],
        retry: false,
    });

    if (isPending) {
        return (
            <Shell title={t`Einladung`}>
                <p aria-busy="true">
                    <Trans>Einladung wird geladen …</Trans>
                </p>
            </Shell>
        );
    }

    const invitation = loaded?.data;

    if (!invitation || invitation.status !== "pending") {
        return (
            <Shell title={t`Einladung`}>
                <p className="text-muted-foreground">{teamErrorMessage(loaded?.error ?? { code: "INVITATION_NOT_FOUND" }, i18n)}</p>
                <Link className={buttonVariants({ variant: "outline" })} to="/dashboard">
                    <Trans>Zur Übersicht</Trans>
                </Link>
            </Shell>
        );
    }

    const decide = async (accept: boolean): Promise<void> => {
        setBusy(true);
        setFailure(undefined);

        const { error } = await (
            accept ? authClient.organization.acceptInvitation({ invitationId }) : authClient.organization.rejectInvitation({ invitationId })
        ).finally(() => setBusy(false));

        if (error) {
            setFailure(teamErrorMessage(error, i18n));

            return;
        }

        // A full load: the session now has an organization, and every live query was the old one's.
        globalThis.location.assign(accept ? "/dashboard" : "/auth/organizations");
    };

    const { inviterEmail: inviter, organizationName: organization } = invitation;
    const role = roleLabel(invitation.role, i18n);

    return (
        <Shell title={invitationToOrganization(i18n, organization)}>
            <p className="text-muted-foreground">
                <Trans>
                    {inviter} lädt dich zu <b>{organization}</b> bei Lanthari ein, als {role}.
                </Trans>
            </p>
            <div className="flex flex-wrap gap-3">
                <Button disabled={busy} onClick={() => void decide(true)}>
                    <Trans>Einladung annehmen</Trans>
                </Button>
                <Button disabled={busy} onClick={() => void decide(false)} variant="outline">
                    <Trans>Ablehnen</Trans>
                </Button>
            </div>
            <Failure message={failure} />
        </Shell>
    );
};

function InvitationPage() {
    const search = Route.useSearch();
    const { data: session, isPending } = authClient.useSession();
    const { t } = useLingui();

    if (!search.invitationId) {
        return (
            <Shell title={t`Einladung`}>
                <p className="text-muted-foreground">
                    <Trans>Dieser Link ist unvollständig. Öffne die Einladung noch einmal aus der Mail.</Trans>
                </p>
            </Shell>
        );
    }

    if (isPending) {
        return (
            <Shell title={t`Einladung`}>
                <p aria-busy="true">
                    <Trans>Einladung wird geladen …</Trans>
                </p>
            </Shell>
        );
    }

    return session ? <Decision invitationId={search.invitationId} /> : <SignedOut search={search} />;
}
