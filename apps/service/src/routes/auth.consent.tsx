import { Trans, useLingui } from "@lingui/react/macro";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import { OAuthCard } from "~/components/auth/oauth-card";
import { RedirectToSignIn } from "~/components/app/redirect-to-sign-in";
import { followRedirect } from "~/lib/oauth";
import { Button } from "~/components/ui/button";
import { NOINDEX_NOFOLLOW } from "~/lib/seo";
import { authClient } from "../../lunora/auth-ui/client";

export const Route = createFileRoute("/auth/consent")({
    component: Consent,
    // robots.txt leaves these pages crawlable so that this tag is seen.
    head: () => ({ meta: [NOINDEX_NOFOLLOW] }),
});

interface ClientInfo {
    client_name?: string;
}

/** Step two: who asks, for which organisation, for what. The client's name is its own claim, so its address is shown too. */
function Consent(): ReactNode {
    const { t } = useLingui();
    const [client, setClient] = useState<ClientInfo | undefined>(undefined);
    const [organization, setOrganization] = useState<string | undefined>(undefined);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState(false);
    // The authorize query lives in the address, which only the browser has: read after hydration, so both renders match.
    const [request, setRequest] = useState<{ redirectUri: string; scopes: ReadonlySet<string> }>({ redirectUri: "", scopes: new Set() });
    const { redirectUri, scopes } = request;

    useEffect(() => {
        const query = new URLSearchParams(globalThis.location.search);
        // react-doctor-disable-next-line react-hooks-js/set-state-in-effect -- reads the authorize request from the browser address after hydration, then loads the client
        setRequest({ redirectUri: (query.get("redirect_uri") ?? "").slice(0, 300), scopes: new Set((query.get("scope") ?? "").split(" ")) });

        void (async () => {
            const clientId = query.get("client_id") ?? "";
            const [info, active] = await Promise.all([
                authClient.$fetch<ClientInfo>("/oauth2/public-client", { method: "GET", query: { client_id: clientId } }),
                authClient.$fetch<{ name?: string }>("/organization/get-full-organization", { method: "GET" }),
            ]);

            setClient(info.data ?? {});
            setOrganization(active.data?.name);
        })();
    }, []);

    const answer = async (accept: boolean): Promise<void> => {
        setBusy(true);

        // On success the page leaves for the client, so the buttons stay disabled; any failure frees them.
        const result = await authClient.$fetch("/oauth2/consent", { body: { accept }, method: "POST" }).catch(() => undefined);

        if (!result || result.error || !followRedirect(result.data)) {
            setFailed(true);
            // react-doctor-disable-next-line react-doctor/no-loading-flag-reset-outside-finally -- on success the page leaves for the client, so the buttons stay disabled; only failure frees them
            setBusy(false);
        }
    };

    const { data: session, error: sessionError, isPending } = authClient.useSession();

    if (!isPending && !session && !sessionError) {
        return <RedirectToSignIn />;
    }

    return (
        <OAuthCard title={t`Zugriff erlauben?`}>
            <p>
                <Trans>
                    <strong>{client?.client_name ?? "…"}</strong> möchte auf <strong>{organization ?? "…"}</strong> zugreifen.
                </Trans>
            </p>
            <p className="text-body-sm text-muted-foreground">
                <Trans>
                    Den Namen gibt das Programm selbst an, er ist nicht geprüft. Der Zugang geht an <code className="break-all">{redirectUri || "?"}</code>. Erlaube ihn
                    nur, wenn du das Programm gerade selbst gestartet hast.
                </Trans>
            </p>
            <ul className="grid list-disc gap-1 pl-5 text-body-sm">
                {scopes.has("lanthari:read") ? (
                    <li>
                        <Trans>Websites, Berichte und Beobachtungen dieser Organisation lesen</Trans>
                    </li>
                ) : undefined}
                {scopes.has("lanthari:write") ? (
                    <li>
                        <Trans>Beobachtungen als offen oder behoben markieren und eine Prüfung starten</Trans>
                    </li>
                ) : undefined}
                {scopes.has("offline_access") ? (
                    <li>
                        <Trans>Angemeldet bleiben, bis du den Zugriff widerrufst</Trans>
                    </li>
                ) : undefined}
            </ul>
            <p className="text-body-sm text-muted-foreground">
                <Trans>Es kann keine Websites, Mitglieder, Pläne oder Zahlungen ändern.</Trans>
            </p>
            <div className="flex flex-wrap gap-3">
                <Button
                    disabled={busy || client === undefined}
                    onClick={() => {
                        void answer(true);
                    }}
                >
                    <Trans>Zustimmen</Trans>
                </Button>
                <Button
                    disabled={busy}
                    onClick={() => {
                        void answer(false);
                    }}
                    variant="outline"
                >
                    <Trans>Ablehnen</Trans>
                </Button>
            </div>
            {failed ? (
                <p className="text-body-sm" role="alert">
                    <Trans>Das hat nicht geklappt. Starte die Anmeldung im Programm noch einmal.</Trans>
                </p>
            ) : undefined}
        </OAuthCard>
    );
}
