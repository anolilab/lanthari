import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { createFileRoute, Link, useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { CAPTCHA_ACTION } from "../../lunora/auth-ui/core";
import { authClient } from "../../lunora/auth-ui/client";
import { authClient as sessionClient } from "../auth-client";
import { AuthUIProvider, AuthView, Captcha } from "../../lunora/auth-ui/react";
import { AccountDeletionResult } from "~/components/app/account-deletion-result";
import { SERVICE_NAME } from "~/brand";
import { Gate } from "~/components/app/gate";
import { OrganizationsPage } from "~/components/app/organizations-page";
import { usePostHog } from "~/hooks/use-posthog";
import authLocalization from "~/lib/intl/auth-localization";
import { signedInTarget } from "~/lib/signed-in-redirect";

import "../../lunora/auth-ui/styles.css";
import "~/styles/auth.css";
import { NOINDEX_NOFOLLOW } from "~/lib/seo";

const CAPTCHA_SITE_KEY = import.meta.env["VITE_AUTH_CAPTCHA"] === "1" ? (import.meta.env["VITE_TURNSTILE_SITE_KEY"] as string | undefined) : undefined;

/** What the browser tab says: a visitor with several tabs, or one who hears the title first, tells the views apart by it. */
const VIEW_TITLES: Partial<Record<string, MessageDescriptor>> = {
    "forgot-password": msg`Passwort zurücksetzen`,
    "reset-password": msg`Passwort zurücksetzen`,
    "sign-in": msg`Anmelden`,
    "sign-up": msg`Konto anlegen`,
};
const ACCOUNT_TITLE = msg`Konto`;

export const Route = createFileRoute("/auth/$view")({
    component: AuthPage,
    // robots.txt leaves these pages crawlable so that this tag is seen.
    head: ({ match, params }) => ({ meta: [{ title: `${match.context.i18n._(VIEW_TITLES[params.view] ?? ACCOUNT_TITLE)} | ${SERVICE_NAME}` }, NOINDEX_NOFOLLOW] }),
});

function AuthPage() {
    const { view } = Route.useParams();
    const navigate = useNavigate();
    const { i18n } = useLingui();
    const { capture } = usePostHog();
    const router = useRouter();
    const { data: session, isPending } = sessionClient.useSession();
    // Only for someone who ARRIVES signed in: a session that starts on this page (the person just signed in or up) belongs to the auth kit, which
    // knows the next step (an organisation, an invitation, a second factor), and must not be overruled here.
    const [arrivedSignedIn, setArrivedSignedIn] = useState<boolean | undefined>(() => (isPending ? undefined : session !== null && session !== undefined));
    const search = useLocation({ select: (location) => location.search as Record<string, unknown> });
    // Someone who is already signed in has nothing to do on the sign-in and sign-up pages: on to where they were going, or the dashboard.
    const target = signedInTarget({
        hasSession: arrivedSignedIn === true,
        reason: typeof search["reason"] === "string" ? search["reason"] : undefined,
        redirectTo: typeof search["redirectTo"] === "string" ? search["redirectTo"] : undefined,
        view,
    });

    useEffect(() => {
        if (!isPending && arrivedSignedIn === undefined) {
            setArrivedSignedIn(session !== null && session !== undefined);
        }
    }, [arrivedSignedIn, isPending, session]);

    useEffect(() => {
        if (target !== undefined) {
            router.history.replace(target);
        }
    }, [router, target]);

    if (target !== undefined) {
        return <div aria-busy="true" className="lanthari-theme min-h-dvh bg-background" />;
    }

    // Not an auth-kit view: choosing and creating an organisation is one screen of the app's own.
    if (view === "organizations") {
        return <OrganizationsPage />;
    }

    // Where the mailed link that deletes an account ends.
    if (view === "account-deletion") {
        return <AccountDeletionResult result={search["result"]} />;
    }

    return (
        <AuthUIProvider
            authClient={authClient}
            localization={authLocalization(i18n.locale)}
            // react-doctor-disable-next-line react-doctor/tanstack-start-no-navigate-in-render -- navigate is called from the auth UI's nav callbacks on user action, not during render
            nav={{ navigate: (to) => navigate({ to }), replace: (to) => navigate({ replace: true, to }) }}
            // Runs after a successful auth mutation; on the sign-up view that is the sign-up itself.
            onSessionChange={() => {
                if (view === "sign-up") {
                    capture("sign_up_completed");
                }
            }}
            // The session starts in an organisation (`lunora/auth/index.ts`), so signing in goes straight to its dashboard; with
            // none, the app's gate offers the organisation page. A `?redirectTo=` (an invitation, a deep link) still wins.
            redirects={{ afterSignIn: "/dashboard" }}
            viewPaths={{ base: "/auth" }}
        >
            <Gate>
                <div className="grid gap-6 px-6 py-10 min-[900px]:px-12 min-[900px]:py-12">
                    <AuthView
                        signUpNotice={
                            <p className="text-body-sm text-muted-foreground" data-sign-up-notice="">
                                <Trans>
                                    Mit der Registrierung akzeptierst du die{" "}
                                    <Link className="text-link underline underline-offset-[0.2em]" to="/terms">
                                        Nutzungsbedingungen
                                    </Link>{" "}
                                    (mit den{" "}
                                    <Link className="text-link underline underline-offset-[0.2em]" to="/scanning-terms">
                                        Prüfbedingungen
                                    </Link>
                                    ). Hinweise zum Datenschutz stehen in der{" "}
                                    <Link className="text-link underline underline-offset-[0.2em]" to="/privacy">
                                        Datenschutzerklärung
                                    </Link>
                                    .
                                </Trans>
                            </p>
                        }
                        view={view}
                    />
                    {view === "sign-up" ? (
                        <p className="text-body-sm text-muted-foreground">
                            <Trans>Danach legst du deine Organisation an und fügst die erste Website hinzu.</Trans>
                        </p>
                    ) : undefined}
                    {/* Last on the page, centred; the token still reaches the requests through the shared store. */}
                    {CAPTCHA_SITE_KEY === undefined || CAPTCHA_SITE_KEY === "" ? undefined : (
                        <div className="flex justify-center">
                            <Captcha action={CAPTCHA_ACTION} provider="cloudflare-turnstile" siteKey={CAPTCHA_SITE_KEY} />
                        </div>
                    )}
                </div>
            </Gate>
        </AuthUIProvider>
    );
}
