import { Trans, useLingui } from "@lingui/react/macro";
import { useAction } from "@lunora/react";
import { useState } from "react";
import type { ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import type { CheckAdminResult } from "../../../lunora/public-check-admin";
import { Field } from "~/components/app/field";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { errorMessage } from "~/lib/errors";
import { AdminPage, Failure } from "./admin-page";

type Done = CheckAdminResult & { kind: "block" | "remove" | "unblock" };

const Outcome = ({ blocked, deleted, host, kind }: Done): ReactNode => {
    if (kind === "unblock") {
        return <Trans>{host} steht nicht mehr auf der Sperrliste.</Trans>;
    }

    return blocked ? (
        <Trans>
            {host}: {deleted} gespeicherte Ergebnisse gelöscht, die Website steht auf der Sperrliste.
        </Trans>
    ) : (
        <Trans>
            {host}: {deleted} gespeicherte Ergebnisse gelöscht. Die Website steht nicht auf der Sperrliste, eine neue Prüfung speichert wieder ein Ergebnis.
        </Trans>
    );
};

/**
 * The answer to an objection to the free check: delete a website's stored results, keep it off the check for good, or take it off the list again.
 * The three buttons are the three platform-admin actions of `lunora/public-check-admin.ts`; the host or the address is all they take.
 */
export const AdminCheck = (): ReactNode => {
    const { i18n, t } = useLingui();
    const { call: remove, pending: removing } = useAction(api.public_check_admin.adminRemoveHost);
    const { call: block, pending: blocking } = useAction(api.public_check_admin.adminBlockHost);
    const { call: unblock, pending: unblocking } = useAction(api.public_check_admin.adminUnblockHost);
    const [host, setHost] = useState("");
    const [done, setDone] = useState<Done>();
    const [failure, setFailure] = useState<string>();
    const busy = removing || blocking || unblocking;

    const run = async (kind: Done["kind"], change: () => Promise<CheckAdminResult>): Promise<void> => {
        setFailure(undefined);
        setDone(undefined);

        try {
            setDone({ ...(await change()), kind });
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    return (
        <AdminPage subtitle={<Trans>Ergebnisse löschen oder eine Website von der Prüfung ausnehmen</Trans>} title={t`Kostenlose Prüfung`}>
            <Card className="max-w-[44rem] gap-6 p-6">
                <Field hint={<Trans>Die Adresse oder nur der Host, mit oder ohne www. Eine Unterseite gilt als dieselbe Website.</Trans>} id="check-host" label={t`Website`}>
                    <Input aria-describedby="check-host-hint" id="check-host" maxLength={2048} onChange={(event) => setHost(event.target.value)} placeholder="beispiel.de" value={host} />
                </Field>
                <div className="flex flex-wrap gap-2">
                    <Button className="max-w-full" disabled={busy || host.trim() === ""} onClick={() => void run("remove", () => remove({ host }))} size="sm" variant="outline">
                        <Trans>Ergebnisse löschen</Trans>
                    </Button>
                    <Button className="max-w-full" disabled={busy || host.trim() === ""} onClick={() => void run("block", () => block({ host }))} size="sm">
                        <Trans>Sperren und Ergebnisse löschen</Trans>
                    </Button>
                    <Button className="max-w-full" disabled={busy || host.trim() === ""} onClick={() => void run("unblock", () => unblock({ host }))} size="sm" variant="outline">
                        <Trans>Sperre aufheben</Trans>
                    </Button>
                </div>
                <p className="text-body-sm empty:sr-only" role="status">
                    {done === undefined ? undefined : <Outcome {...done} />}
                </p>
                <Failure>{failure}</Failure>
            </Card>
        </AdminPage>
    );
};
