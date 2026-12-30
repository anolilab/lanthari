import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import type { AccountDeletionPreview } from "../../../lunora/lib/account-organizations";
import { authClient } from "~/auth-client";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { openExport } from "./organization-picker";

/** Where the link in the mail leads once the account is gone (`account-deletion-result.tsx`). */
const AFTER_DELETION = "/auth/account-deletion?result=done";

/** What becomes of the organisations the person owns alone; nothing when there is none. */
const Organizations = ({ deleted, handedOver }: AccountDeletionPreview): ReactNode => (
    <>
        {deleted.length === 0 ? undefined : (
            <section aria-labelledby="delete-with" className="grid gap-2 text-body-sm">
                <h3 className="font-semibold" id="delete-with">
                    <Trans>Wird mitgelöscht</Trans>
                </h3>
                <ul className="divide-y border">
                    {deleted.map(({ id, name }) => (
                        <li className="flex flex-wrap items-center justify-between gap-x-4 px-4 py-2" key={id}>
                            <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{name}</span>
                            <button className="text-link min-h-8 underline underline-offset-[0.2em]" onClick={() => void openExport(id)} type="button">
                                <Trans>Zum Export</Trans>
                                <span className="sr-only"> ({name})</span>
                            </button>
                        </li>
                    ))}
                </ul>
                <p className="text-muted-foreground">
                    <Trans>Mit allen Websites und Berichten, weil sonst niemand im Team sie weiterführen kann. Ein bezahlter Plan endet sofort.</Trans>
                </p>
            </section>
        )}
        {handedOver.length === 0 ? undefined : (
            <section aria-labelledby="delete-passes" className="grid gap-2 text-body-sm">
                <h3 className="font-semibold" id="delete-passes">
                    <Trans>Geht an jemand anderen</Trans>
                </h3>
                <ul className="divide-y border">
                    {handedOver.map(({ id, name, successor }) => (
                        <li className="px-4 py-2 [overflow-wrap:anywhere]" key={id}>
                            <Trans>
                                <span className="font-semibold">{name}</span> geht an {successor}
                            </Trans>
                        </li>
                    ))}
                </ul>
                <p className="text-muted-foreground">
                    <Trans>Ein bezahlter Plan endet zum Ende der bezahlten Zeit. Soll jemand anderes die Organisation bekommen, übertrage sie vorher unter „Team“.</Trans>
                </p>
            </section>
        )}
    </>
);

/**
 * Deleting one's account: the button, and a dialog that shows what goes with it before the confirmation mail is sent. Nothing is deleted here; the link in the
 * mail does it. It needs no organisation, so a person who has none, and a client, can leave too.
 */
export const DeleteAccount = ({ className }: { className: string }): ReactNode => {
    const { t } = useLingui();
    const { data: session } = authClient.useSession();
    const [open, setOpen] = useState(false);
    const [state, setState] = useState<"error" | "idle" | "sending" | "sent">("idle");
    const close = useRef<HTMLButtonElement>(null);
    const email = session?.user.email ?? "";
    const preview = useQuery({
        enabled: open,
        // Read again each time the dialog opens: the team may have changed.
        gcTime: 0,
        queryFn: async (): Promise<AccountDeletionPreview> => {
            const { data, error } = await authClient.$fetch<AccountDeletionPreview>("/delete-user/preview", { method: "GET" });

            if (error || !data) {
                throw new Error("the preview could not be read");
            }

            return data;
        },
        queryKey: ["account-deletion"],
        retry: false,
    });

    // The button that sent the mail is gone then, and the focus with it.
    useEffect(() => {
        if (state === "sent") {
            close.current?.focus();
        }
    }, [state]);

    const send = async (): Promise<void> => {
        setState("sending");

        const { error } = await authClient.deleteUser({ callbackURL: AFTER_DELETION });

        setState(error ? "error" : "sent");
    };

    return (
        <>
            <button
                className={className}
                onClick={() => {
                    setState("idle");
                    setOpen(true);
                }}
                type="button"
            >
                <Trans>Konto löschen</Trans>
            </button>
            <AlertDialog onOpenChange={(next) => setOpen(next || state === "sending")} open={open}>
                <AlertDialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto data-[size=default]:sm:max-w-lg">
                    <AlertDialogHeader>
                        <AlertDialogTitle>{state === "sent" ? t`Sieh in dein Postfach` : t`Konto löschen?`}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {state === "sent" ? (
                                <Trans>Wir haben einen Link an {email} geschickt. Erst wenn du ihn öffnest, wird dein Konto gelöscht. Er gilt 24 Stunden. Öffne ihn in diesem Browser, hier bist du angemeldet.</Trans>
                            ) : (
                                <Trans>Dein Konto, deine Mitgliedschaften und deine Sitzungen werden gelöscht. Das lässt sich nicht rückgängig machen.</Trans>
                            )}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    {state === "sent" ? undefined : preview.data ? (
                        <>
                            <Organizations {...preview.data} />
                            <p className="text-body-sm">
                                <Trans>Du bestätigst das Löschen mit einem Link, den wir an {email} schicken.</Trans>
                            </p>
                        </>
                    ) : preview.isError ? (
                        <div className="grid justify-items-start gap-3">
                            <p className="text-body-sm text-destructive font-semibold" role="alert">
                                <Trans>Das hat nicht geklappt. Versuche es noch einmal.</Trans>
                            </p>
                            <Button onClick={() => void preview.refetch()} size="sm" variant="outline">
                                <Trans>Noch einmal laden</Trans>
                            </Button>
                        </div>
                    ) : (
                        <div aria-busy="true">
                            <span className="sr-only">
                                <Trans>Lädt …</Trans>
                            </span>
                            <Skeleton className="h-16 rounded-none" />
                        </div>
                    )}
                    {state === "error" ? (
                        <p className="text-body-sm text-destructive font-semibold" role="alert">
                            <Trans>Das hat nicht geklappt. Versuche es noch einmal.</Trans>
                        </p>
                    ) : undefined}
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={state === "sending"} ref={close}>{state === "sent" ? t`Schließen` : t`Abbrechen`}</AlertDialogCancel>
                        {state === "sent" ? undefined : (
                            <Button disabled={state === "sending" || preview.data === undefined} onClick={() => void send()} variant="destructive">
                                <Trans>Bestätigungsmail senden</Trans>
                            </Button>
                        )}
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
};
