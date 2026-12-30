import { Trans, useLingui } from "@lingui/react/macro";
import { useAction } from "@lunora/react";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";

import { authClient } from "~/auth-client";
import { useMe } from "~/components/app/me-context";
import { DeleteOrganizationDialog } from "~/components/app/organization-picker";
import { SettingsHead } from "~/components/app/settings-tabs";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { downloadText } from "~/lib/download";
import { errorMessage } from "~/lib/errors";
import { api } from "../../lunora/_generated/api";
import { can } from "../../lunora/lib/permissions";

export const Route = createFileRoute("/_app/settings/data")({
    component: DataPage,
});

/**
 * The export of the organisation's own data as one JSON file, in every plan. Owners and admins; the server checks the role too
 * (`data.export`), and allows a few exports per hour for the organisation.
 */
function DataPage(): ReactNode {
    const { orgRole } = useMe();

    return (
        <>
            <SettingsHead subtitle={<Trans>Deine Eingaben und was der Dienst für dich erzeugt hat, als eine Datei</Trans>} />
            <div className="mb-6 grid gap-6">
                {can(orgRole, "data.export") ? <ExportCard /> : <NoAccess />}
                {orgRole?.split(",").includes("owner") ? <DeleteCard /> : undefined}
            </div>
        </>
    );
}

const NoAccess = (): ReactNode => (
    <p className="max-w-[40rem] text-muted-foreground">
        <Trans>Den Export der Daten dürfen Inhaber und Administratoren der Organisation auslösen.</Trans>
    </p>
);

/** The end of an organisation, below the export of its data: for an owner, as better-auth's route asks too. */
const DeleteCard = (): ReactNode => {
    const { organizationId } = useMe();
    const { data: organization } = authClient.useActiveOrganization();
    const [open, setOpen] = useState(false);

    return (
        <Card aria-labelledby="delete-organization-h" role="region">
            <CardHeader>
                <CardTitle className="font-title text-title font-semibold" id="delete-organization-h">
                    <Trans>Organisation löschen</Trans>
                </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
                <p className="text-body-sm text-muted-foreground">
                    <Trans>Löscht die Organisation mit allen Websites und Berichten, für alle Mitglieder. Dein Konto bleibt, und du kannst danach eine neue Organisation anlegen.</Trans>
                </p>
                <div>
                    <Button onClick={() => setOpen(true)} type="button" variant="destructive">
                        <Trans>Organisation löschen</Trans>
                    </Button>
                </div>
                {open ? <DeleteOrganizationDialog onClose={() => setOpen(false)} organization={{ id: organizationId, name: organization?.name ?? "" }} /> : undefined}
            </CardContent>
        </Card>
    );
};

const ExportCard = (): ReactNode => {
    const { i18n, t } = useLingui();
    const { organizationId } = useMe();
    const { call: build } = useAction(api.data_export.build);
    const [state, setState] = useState<"done" | "error" | "idle" | "running">("idle");
    const [failure, setFailure] = useState<string>();

    const start = async (): Promise<void> => {
        setState("running");
        setFailure(undefined);

        try {
            const file = await build({}, { shardKey: organizationId });

            downloadText(file.filename, file.json, "application/json;charset=utf-8");
            setState("done");
        } catch (error) {
            setState("error");
            setFailure((error as { code?: string }).code === "RATE_LIMITED" ? t`Die Daten wurden in der letzten Stunde mehrfach exportiert. Versuche es später noch einmal.` : errorMessage(error, i18n));
        }
    };

    return (
        <>
            <Card aria-labelledby="export-h" id="export" role="region">
                <CardHeader>
                    <CardTitle className="font-title text-title font-semibold" id="export-h">
                        <Trans>Meine Eingaben exportieren</Trans>
                    </CardTitle>
                </CardHeader>
                <CardContent className="grid gap-4">
                    <p className="text-body-sm text-muted-foreground">
                        <Trans>Eine JSON-Datei mit den Einstellungen deiner Organisation, den Websites, Kunden, Empfängern, Befunden mit Notizen, manuellen Tests und dem Aktivitätsprotokoll. Der Export gehört zu jedem Plan.</Trans>
                    </p>
                    <div className="flex flex-wrap items-center gap-3">
                        <Button disabled={state === "running"} onClick={() => void start()} type="button">
                            <Trans>Meine Eingaben exportieren</Trans>
                        </Button>
                        <span aria-live="polite" className="text-body-sm text-muted-foreground" role="status">
                            {state === "running" ? <Trans>Die Datei wird erstellt …</Trans> : state === "done" ? <Trans>Die Datei wurde heruntergeladen.</Trans> : undefined}
                        </span>
                    </div>
                    {failure ? (
                        <p className="text-body-sm font-semibold text-destructive" role="alert">
                            {failure}
                        </p>
                    ) : undefined}
                    <p className="text-body-sm text-muted-foreground">
                        <Trans>Pro Stunde sind einige Exporte möglich. Jeder Export steht im Aktivitätsprotokoll. Die Datei nennt am Ende unter „notExported“, was sie nicht enthält und warum.</Trans>
                    </p>
                </CardContent>
            </Card>
        </>
    );
};
