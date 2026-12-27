import { Trans, useLingui } from "@lingui/react/macro";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";

import { OAuthCard } from "~/components/auth/oauth-card";
import { RedirectToSignIn } from "~/components/app/redirect-to-sign-in";
import { followRedirect } from "~/lib/oauth";
import { Button } from "~/components/ui/button";
import { buttonVariants } from "~/components/ui/button-variants";
import { NOINDEX_NOFOLLOW } from "~/lib/seo";
import { authClient } from "../../lunora/auth-ui/client";

export const Route = createFileRoute("/auth/mcp-organisation")({
    component: PickOrganisation,
    // robots.txt leaves these pages crawlable so that this tag is seen.
    head: () => ({ meta: [NOINDEX_NOFOLLOW] }),
});

interface Organization {
    id: string;
    name: string;
}

/**
 * Step one of an MCP client's authorization: the one organisation the grant is for (one organisation per grant). The
 * choice becomes the active organisation, and the provider checks the membership again before it goes on to the consent.
 */
function PickOrganisation(): ReactNode {
    const { t } = useLingui();
    const [organizations, setOrganizations] = useState<Organization[] | undefined>(undefined);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        void (async () => {
            const { data } = await authClient.$fetch<Organization[]>("/organization/list", { method: "GET" });

            setOrganizations(Array.isArray(data) ? data : []);
        })();
    }, []);

    const choose = async (organizationId: string): Promise<void> => {
        setBusy(true);
        setFailed(false);

        // On success the page leaves for the next step, so the buttons stay disabled; any failure frees them.
        const active = await authClient.$fetch("/organization/set-active", { body: { organizationId }, method: "POST" }).catch(() => undefined);
        const next = !active || active.error ? undefined : await authClient.$fetch("/oauth2/continue", { body: { postLogin: true }, method: "POST" }).catch(() => undefined);

        if (!next || next.error || !followRedirect(next.data)) {
            setFailed(true);
            // react-doctor-disable-next-line react-doctor/no-loading-flag-reset-outside-finally -- on success the page leaves for the next step, so the buttons stay disabled; only failure frees them
            setBusy(false);
        }
    };

    const { data: session, error: sessionError, isPending } = authClient.useSession();

    if (!isPending && !session && !sessionError) {
        return <RedirectToSignIn />;
    }

    return (
        <OAuthCard title={t`Organisation wählen`}>
            <p className="text-body-sm text-muted-foreground">
                <Trans>Ein Programm möchte auf Lanthari zugreifen. Wähle die Organisation, für die es Zugriff bekommen soll. Andere Organisationen sieht es nicht.</Trans>
            </p>
            {organizations === undefined ? <p aria-busy="true" className="text-body-sm text-muted-foreground"><Trans>Lädt …</Trans></p> : undefined}
            {organizations?.length === 0 ? (
                <>
                    <p className="text-body-sm">
                        <Trans>Du gehörst noch zu keiner Organisation.</Trans>
                    </p>
                    <p className="text-body-sm text-muted-foreground">
                        <Trans>Nach dem Anlegen startest du die Verbindung im Programm noch einmal.</Trans>
                    </p>
                    <div className="flex flex-wrap gap-3">
                        <Link className={buttonVariants({ variant: "outline" })} params={{ view: "organizations" }} to="/auth/$view">
                            <Trans>Organisation anlegen</Trans>
                        </Link>
                    </div>
                </>
            ) : undefined}
            <ul className="grid gap-2">
                {organizations?.map((organization) => (
                    <li key={organization.id}>
                        <Button
                            className="h-auto min-h-12 w-full justify-start py-2 text-start leading-snug font-sans! tracking-normal! whitespace-normal normal-case!"
                            disabled={busy}
                            onClick={() => {
                                void choose(organization.id);
                            }}
                            variant="outline"
                        >
                            {organization.name}
                        </Button>
                    </li>
                ))}
            </ul>
            {failed ? (
                <p className="text-body-sm" role="alert">
                    <Trans>Das hat nicht geklappt. Starte die Anmeldung im Programm noch einmal.</Trans>
                </p>
            ) : undefined}
        </OAuthCard>
    );
}
