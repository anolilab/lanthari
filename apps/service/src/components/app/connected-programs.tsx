import { Trans, useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { authClient } from "../../../lunora/auth-ui/client";

interface Consent {
    clientId: string;
    createdAt?: number | string;
    id: string;
    referenceId?: string | null;
}

interface Row extends Consent {
    clientName: string;
    organization: string;
}

/**
 * The programs (MCP clients) the person allowed to act for them, one row per program and organisation. Revoking one ends
 * its access at once: the MCP server checks the consent on every request.
 */
export const ConnectedPrograms = (): ReactNode => {
    const { i18n } = useLingui();
    const [rows, setRows] = useState<Row[] | undefined>(undefined);

    const load = useCallback(async (): Promise<void> => {
        const [consents, organizations] = await Promise.all([
            authClient.$fetch<Consent[]>("/oauth2/get-consents", { method: "GET" }),
            authClient.$fetch<{ id: string; name: string }[]>("/organization/list", { method: "GET" }),
        ]);
        const names = new Map((organizations.data ?? []).map((organization) => [organization.id, organization.name]));
        const list = Array.isArray(consents.data) ? consents.data : [];
        const withClients = await Promise.all(
            list.map(async (consent) => {
                const client = await authClient.$fetch<{ client_name?: string }>("/oauth2/public-client", { method: "GET", query: { client_id: consent.clientId } });

                return { ...consent, clientName: client.data?.client_name ?? consent.clientId, organization: names.get(consent.referenceId ?? "") ?? "–" };
            }),
        );

        setRows(withClients);
    }, []);

    useEffect(() => {
        // react-doctor-disable-next-line react-hooks-js/set-state-in-effect -- loads the consent list from the auth server on mount
        void load();
    }, [load]);

    const revoke = async (id: string): Promise<void> => {
        await authClient.$fetch("/oauth2/delete-consent", { body: { id }, method: "POST" });
        await load();
    };

    // Shown only when there is something to show, or the server does not run the MCP sign-in at all.
    if (rows === undefined || rows.length === 0) {
        return undefined;
    }

    return (
        <Card aria-labelledby="programs-h" className="max-w-[40rem]" role="region">
            <CardHeader>
                <CardTitle className="font-title text-title font-semibold" id="programs-h">
                    <Trans>Verbundene Programme</Trans>
                </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
                <p className="text-body-sm text-muted-foreground">
                    <Trans>Programme, denen du über den MCP-Server Zugriff gegeben hast. Widerrufen beendet den Zugriff sofort.</Trans>
                </p>
                <ul className="divide-y rounded-md border">
                    {rows.map((row) => (
                        <li className="flex flex-wrap items-center justify-between gap-3 p-3" key={row.id}>
                            <div className="min-w-0">
                                <p className="font-semibold break-words">{row.clientName}</p>
                                <p className="text-caption text-muted-foreground">
                                    {row.organization}
                                    {row.createdAt ? ` · ${i18n.date(new Date(row.createdAt), { dateStyle: "medium" })}` : ""}
                                </p>
                            </div>
                            <Button
                                onClick={() => {
                                    void revoke(row.id);
                                }}
                                size="sm"
                                variant="outline"
                            >
                                <Trans>Widerrufen</Trans>
                            </Button>
                        </li>
                    ))}
                </ul>
            </CardContent>
        </Card>
    );
};
