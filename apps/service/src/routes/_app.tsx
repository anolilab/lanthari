import { Trans } from "@lingui/react/macro";
import { useQuery } from "@lunora/react";
import { createFileRoute, Link, Navigate, Outlet, useRouterState } from "@tanstack/react-router";
import { useState } from "react";

import { api } from "../../lunora/_generated/api";
import { isClientRole } from "../../lunora/lib/permissions";
import { queryParameter } from "../../lunora/auth-ui/core/browser-location";
import { authClient } from "../auth-client";
import { AppShell } from "~/components/app/app-shell";
import { ClientDataProvider } from "~/components/app/client-data";
import { ClientShell } from "~/components/app/client-shell";
import { DeleteAccount } from "~/components/app/delete-account";
import { Gate, GateBody, GateFoot } from "~/components/app/gate";
import { MeProvider } from "~/components/app/me-context";
import { OrgDataProvider } from "~/components/app/org-data";
import { OrganizationPicker } from "~/components/app/organization-picker";
import { RedirectToSignIn } from "~/components/app/redirect-to-sign-in";
import { TermsConsent } from "~/components/app/terms-consent";
import { isPlatformAdmin } from "~/lib/platform-admin";
import { isSignedOutError } from "~/lib/signed-out";

export const Route = createFileRoute("/_app")({
    component: AppLayout,
});

/**
 * The signed-in layout. It owns the one question every screen below needs answered, who is
 * looking and in which organization, read on the root shard because the organization id is what
 * every other call needs to know where to go.
 *
 * `authorizeShard` turns an anonymous caller away from every shard, the root included, so a
 * caller whose session ended after the page loaded sees this subscription fail rather than resolve
 * to `null` (a visitor with no session at all never subscribes: see the query below). A refused
 * subscription keeps returning its last good value, so the refusal has to win over it:
 * otherwise a user who signs out, or is removed from the organization, keeps looking at its
 * data. A new value is a new identity (signed back in), which lifts the refusal.
 */
// react-doctor-disable-next-line react-doctor/no-high-complexity-react-function -- the app shell: its branches are the plain gate states before the page renders
function AppLayout() {
    const [signedOut, setSignedOut] = useState(false);
    const { data: session, error: sessionError, isPending: sessionPending } = authClient.useSession();
    // Asked only once better-auth knows there is someone. Without a session the socket is refused, and the client keeps retrying the
    // handshake until this layout is gone: one refused request every few seconds for a visitor on their way to the sign-in page.
    const me = useQuery(api.saas.me, session ? {} : "skip", { onError: (error) => setSignedOut(isSignedOutError(error.code)) });
    const [seen, setSeen] = useState(me);
    const { data: organization } = authClient.useActiveOrganization();
    const { data: organizations } = authClient.useListOrganizations();

    if (me !== seen) {
        setSeen(me);
        setSignedOut(false);
    }

    // The refusal above is the source of truth once the socket answers; a visitor with no session at all
    // is known sooner, from better-auth, and would otherwise watch a blank page while the socket retries.
    if (signedOut || me === null || (!sessionPending && !session && !sessionError)) {
        return <RedirectToSignIn refused={session !== null && session !== undefined} />;
    }

    if (me === undefined) {
        return <div aria-busy="true" className="lanthari-theme min-h-dvh bg-background" />;
    }

    if (!me?.organizationId) {
        // Signing in normally opens an organisation already (`lunora/auth/index.ts`); this is the rest: no account, no
        // organisation yet (a first visit: the three steps ahead), or memberships but none chosen (pick one).
        const email = session?.user.email;

        const foot = (
            <GateFoot>
                <SignOut />
                <DeleteAccount className="w-fit text-body-sm text-muted-foreground underline underline-offset-[0.2em]" />
                {isPlatformAdmin(session?.user) ? (
                    <Link className="text-link text-body-sm underline underline-offset-[0.2em]" to="/admin">
                        <Trans>Zur Plattform-Verwaltung</Trans>
                    </Link>
                ) : undefined}
            </GateFoot>
        );

        // Set by the deletion of an organisation (`organization-picker.tsx`), which leaves none open.
        const deleted = queryParameter("deleted") === "organization";

        if ((organizations?.length ?? 0) === 0) {
            return (
                <Gate eyebrow={email === undefined ? undefined : <Trans>Angemeldet als {email}</Trans>} title={deleted ? <Trans>Die Organisation ist gelöscht</Trans> : <Trans>Willkommen</Trans>}>
                    <GateBody>
                        {deleted ? (
                            <p>
                                <Trans>Dein Konto besteht weiter. Lege eine neue Organisation an, oder lösche unten auch dein Konto.</Trans>
                            </p>
                        ) : (
                            <>
                                <p>
                                    <Trans>In drei Schritten zur ersten Prüfung:</Trans>
                                </p>
                                <ol className="grid list-decimal gap-1 pl-5">
                                    <li>
                                        <Trans>eine Organisation für dein Unternehmen oder deine Agentur anlegen,</Trans>
                                    </li>
                                    <li>
                                        <Trans>die erste Website hinzufügen,</Trans>
                                    </li>
                                    <li>
                                        <Trans>zeigen, dass sie dir gehört. Dann startet die erste Prüfung von selbst.</Trans>
                                    </li>
                                </ol>
                            </>
                        )}
                    </GateBody>
                    <OrganizationPicker organizations={[]} />
                    {foot}
                </Gate>
            );
        }

        return (
            <Gate eyebrow={email === undefined ? undefined : <Trans>Angemeldet als {email}</Trans>} title={<Trans>Wähle eine Organisation</Trans>}>
                <GateBody>
                    {deleted ? (
                        <p className="font-semibold">
                            <Trans>Die Organisation ist gelöscht. Deine anderen Organisationen sind noch da.</Trans>
                        </p>
                    ) : undefined}
                    <p className="text-muted-foreground">
                        {deleted ? <Trans>Öffne eine davon oder lege eine neue an.</Trans> : <Trans>Danach siehst du ihre Übersicht. Du kannst jederzeit in der Navigation wechseln.</Trans>}
                    </p>
                </GateBody>
                <OrganizationPicker organizations={organizations ?? []} />
                {foot}
            </Gate>
        );
    }

    // A client of an agency sees its own frame and its own routes only (`/client`); the server refuses everything else too.
    if (isClientRole(me.orgRole)) {
        return (
            <MeProvider value={{ name: me.name, organizationId: me.organizationId, orgRole: me.orgRole, userId: me.userId }}>
                <ClientDataProvider>
                    <ClientShell organizationName={organizations?.find((entry) => entry.id === me.organizationId)?.name}>
                        <ClientRoutes />
                    </ClientShell>
                </ClientDataProvider>
            </MeProvider>
        );
    }

    return (
        <MeProvider value={{ name: me.name, organizationId: me.organizationId, orgRole: me.orgRole, userId: me.userId }}>
            {/* Keyed by the organisation: each one is asked for itself. */}
            <TermsConsent key={me.organizationId} organizationName={organization?.name}>
                <OrgDataProvider seats={me.seats}>
                    <AppShell organizationName={organization?.name} userEmail={session?.user.email} userName={me.name ?? session?.user.name}>
                        <Outlet />
                    </AppShell>
                </OrgDataProvider>
            </TermsConsent>
        </MeProvider>
    );
}

/** The client's routes are the ones under `/client`; any other address leads there, so a client never lands on a page of the team's app. */
const ClientRoutes = () => {
    const pathname = useRouterState({ select: (state) => state.location.pathname });

    return pathname === "/client" || pathname.startsWith("/client/") ? <Outlet /> : <Navigate replace to="/client" />;
};

/**
 * Signs out and only then leads to the sign-in page. A failed sign-out says so and stays: on a shared computer, a page
 * that looked signed out while the session lived on would leave the account open to the next person.
 */
const SignOut = () => {
    const [failed, setFailed] = useState(false);

    const signOut = async (): Promise<void> => {
        setFailed(false);

        const result = await authClient.signOut().catch(() => undefined);

        if (result === undefined || result.error) {
            setFailed(true);

            return;
        }

        globalThis.location.assign("/auth/sign-in");
    };

    return (
        <div className="grid gap-1">
            <button className="w-fit text-body-sm text-muted-foreground underline underline-offset-[0.2em]" onClick={() => void signOut()} type="button">
                <Trans>Abmelden</Trans>
            </button>
            {failed ? (
                <p className="text-body-sm" role="alert">
                    <Trans>Die Abmeldung hat nicht geklappt. Du bist noch angemeldet. Versuche es noch einmal.</Trans>
                </p>
            ) : undefined}
        </div>
    );
};
