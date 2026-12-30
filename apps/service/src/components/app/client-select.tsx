import { Trans, useLingui } from "@lingui/react/macro";
import { useMutation, useQuery } from "@lunora/react";
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import { MAX_CLIENT_NAME } from "../../../lunora/lib/client-name";
import { useMe } from "~/components/app/me-context";
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { OptionSelect } from "~/components/ui/option-select";
import { errorMessage } from "~/lib/errors";

/** The value of the entry that makes a client; it never reaches the server. */
const NEW = "__new__";

/**
 * A name-only dialog that makes a client (it needs `clients.manage`, which the screens that show it already check) and hands back
 * its id. It is the dropdown's last entry, so a website can be put under a client that does not exist yet without leaving the form.
 */
export const NewClientDialog = ({ onClose, onCreated }: { onClose: () => void; onCreated: (client: { id: string; name: string }) => void }): ReactNode => {
    const { organizationId } = useMe();
    const { i18n } = useLingui();
    const { mutate: create, pending } = useMutation(api.client_records.create);
    const [name, setName] = useState("");
    const [failure, setFailure] = useState<string>();

    const submit = async (event: FormEvent): Promise<void> => {
        event.preventDefault();
        // The dialog sits inside the page's own form in the React tree (its portal does not change that): its submit is not the page's.
        event.stopPropagation();
        setFailure(undefined);

        try {
            const id = await create({ name }, { shardKey: organizationId });

            onCreated({ id: String(id), name: name.trim().replaceAll(/\s+/g, " ") });
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    return (
        <AlertDialog
            onOpenChange={(open) => {
                if (!open && !pending) {
                    onClose();
                }
            }}
            open
        >
            <AlertDialogContent>
                <form className="grid gap-4" noValidate onSubmit={(event) => void submit(event)}>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            <Trans>Neuen Kunden anlegen</Trans>
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            <Trans>Der Name steht in der Übersicht, bei den Beobachtungen und in den Berichten. Er lässt sich später ändern.</Trans>
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <label className="text-body-sm grid gap-2 font-semibold">
                        <Trans>Name des Kunden</Trans>
                        <Input autoComplete="off" autoFocus maxLength={MAX_CLIENT_NAME} onChange={(event) => setName(event.target.value)} value={name} />
                    </label>
                    {failure ? (
                        <p className="text-body-sm text-destructive font-semibold" role="alert">
                            {failure}
                        </p>
                    ) : undefined}
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={pending} type="button">
                            <Trans>Abbrechen</Trans>
                        </AlertDialogCancel>
                        <Button disabled={pending || name.trim() === ""} type="submit">
                            <Trans>Kunden anlegen</Trans>
                        </Button>
                    </AlertDialogFooter>
                </form>
            </AlertDialogContent>
        </AlertDialog>
    );
};

/**
 * The organisation's clients, with the count of contacts each has; `undefined` until they have loaded, and while `enabled` is false
 * (only an owner or admin can read them). A screen that shows `ClientSelect` reads them once and hands them down, so the same screen
 * can also say something about the chosen client without a second subscription.
 */
export const useClientList = (enabled = true) => {
    const { organizationId } = useMe();

    return useQuery(api.client_records.list, enabled ? {} : "skip", { onError: () => undefined, shardKey: organizationId });
};

/**
 * The client of a website, chosen from the organisation's clients (the id, or empty for none), with "Neuen Kunden anlegen …" as
 * the last entry. For owners and admins (`clients.manage`); everyone else sees the name only.
 */
export const ClientSelect = ({
    "aria-describedby": describedBy,
    clients,
    currentName,
    disabled,
    id,
    onChange,
    value,
}: {
    "aria-describedby"?: string;
    /** The clients to choose from, from `useClientList`; none while they load. */
    clients: readonly { id: string; name: string }[] | undefined;
    /** The name of the client in `value`, when the caller knows it, so the trigger is not blank before the list has loaded. */
    currentName?: string | undefined;
    disabled?: boolean;
    id: string;
    onChange: (clientId: string) => void;
    value: string;
}): ReactNode => {
    const { t } = useLingui();
    const [creating, setCreating] = useState(false);
    // A client made a moment ago may not be in the list yet: its name stays known until the list has it.
    const [made, setMade] = useState<{ id: string; name: string }>();
    const listed = clients ?? [];
    // Until the list has it, the chosen client is shown by the name the caller knows, so the trigger is never blank.
    const known = made ?? (value === "" || currentName === undefined ? undefined : { id: value, name: currentName });
    const extra = known !== undefined && !listed.some((client) => client.id === known.id) ? known : undefined;

    return (
        <>
            <OptionSelect
                aria-describedby={describedBy}
                disabled={disabled}
                id={id}
                onValueChange={(next) => (next === NEW ? setCreating(true) : onChange(next))}
                value={value}
            >
                <option value="">{t`Kein Kunde`}</option>
                {listed.map((client) => (
                    <option key={client.id} value={client.id}>
                        {client.name}
                    </option>
                ))}
                {extra === undefined ? undefined : <option value={extra.id}>{extra.name}</option>}
                <option value={NEW}>{t`Neuen Kunden anlegen …`}</option>
            </OptionSelect>
            {creating ? (
                <NewClientDialog
                    onClose={() => setCreating(false)}
                    onCreated={(client) => {
                        setMade(client);
                        setCreating(false);
                        onChange(client.id);
                    }}
                />
            ) : undefined}
        </>
    );
};
