import { Trans, useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { queryParameter } from "../../../lunora/auth-ui/core/browser-location";
import { slugify } from "../../../lunora/auth-ui/core/labels";
import { authClient } from "../../auth-client";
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
import { buttonVariants } from "~/components/ui/button-variants";
import { Input } from "~/components/ui/input";
import { useSiteFlags } from "~/hooks/use-site-flags";

const ROW = "grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-b px-6 py-4 min-[900px]:px-12";
const TEXT_BUTTON = "text-body-sm text-muted-foreground min-h-8 underline underline-offset-[0.2em] [@media(hover:hover)]:hover:text-foreground";

/** A change of the active organisation is a full load: every shard the page is subscribed to changes with it. */
const openOrganization = async (organizationId: string): Promise<void> => {
    await authClient.organization.setActive({ organizationId });
    globalThis.location.assign("/dashboard");
};

/** Opens the export of an organisation's data. The export is of the open organisation, so that one is opened first (a full load, as `openOrganization` does). */
export const openExport = async (organizationId: string): Promise<void> => {
    await authClient.organization.setActive({ organizationId });
    globalThis.location.assign("/settings/data#export");
};

/** The word to type before an organisation can be deleted. It is the same in every language, so the dialog can name it. */
const CONFIRM_WORD = "DELETE";

/**
 * What deleting means for the data, with the way to the export of it (`openExport`). A component of its own so a test can read it.
 */
export const DeleteNotice = ({ organizationId }: { organizationId: string }): ReactNode => (
    <p className="text-body-sm text-muted-foreground" data-delete-notice="">
        <Trans>
            Das Löschen ist endgültig und sofort. Sicherungen enthalten Kopien noch bis zu 30 Tage. Lade deine Daten vorher herunter.{" "}
            <a
                className="text-link underline underline-offset-[0.2em]"
                href="/settings/data#export"
                onClick={(event) => {
                    event.preventDefault();
                    void openExport(organizationId);
                }}
            >
                Meine Eingaben exportieren
            </a>
        </Trans>
    </p>
);

/** Deleting an organisation removes it for every member and cannot be undone, so the button stays off until the word is typed. */
export const DeleteOrganizationDialog = ({ onClose, organization }: { onClose: () => void; organization: { id: string; name: string } }): ReactNode => {
    const [typed, setTyped] = useState("");
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);

    const confirm = async (): Promise<void> => {
        setBusy(true);
        setFailed(false);

        const result = await authClient.organization.delete({ organizationId: organization.id });

        if (result.error) {
            setBusy(false);
            setFailed(true);

            return;
        }

        // With no organisation open, the app shows the remaining ones, or the form for a new one, and says that this one is gone (`_app.tsx`).
        globalThis.location.assign("/dashboard?deleted=organization");
    };

    return (
        <AlertDialog
            onOpenChange={(open) => {
                if (!open && !busy) {
                    onClose();
                }
            }}
            open
        >
            <AlertDialogContent className="data-[size=default]:sm:max-w-lg">
                <AlertDialogHeader>
                    <AlertDialogTitle>
                        <Trans>Organisation {organization.name} löschen?</Trans>
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        <Trans>Die Organisation wird für alle Mitglieder endgültig gelöscht, mit allen Websites und Berichten. Ein bezahlter Plan endet sofort. Dein Konto bleibt.</Trans>
                    </AlertDialogDescription>
                    <DeleteNotice organizationId={organization.id} />
                </AlertDialogHeader>
                <label className="text-body-sm grid gap-2 font-semibold">
                    <span>
                        <Trans>
                            Tippe <span className="font-mono">{CONFIRM_WORD}</span>, um das Löschen zu bestätigen
                        </Trans>
                    </span>
                    <Input autoComplete="off" onChange={(event) => setTyped(event.target.value)} spellCheck={false} value={typed} />
                </label>
                {failed ? (
                    <p className="text-body-sm text-destructive font-semibold" role="alert">
                        <Trans>Das hat nicht geklappt. Versuche es noch einmal.</Trans>
                    </p>
                ) : undefined}
                <AlertDialogFooter>
                    <AlertDialogCancel disabled={busy}>
                        <Trans>Abbrechen</Trans>
                    </AlertDialogCancel>
                    <Button disabled={busy || typed.trim() !== CONFIRM_WORD} onClick={() => void confirm()} variant="destructive">
                        <Trans>Organisation löschen</Trans>
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
};

/**
 * Whether the signed-in person owns an organisation: only an owner may delete it (`lunora/lib/org-roles.ts`; the server enforces it too).
 * Their own role in that organisation is asked for, whether or not it is the open one. A role that cannot ask (a client) or a failed call shows
 * no delete link: the organisation can still be deleted by an owner once the list loads again.
 */
const useOwns = (organizationId: string): boolean => {
    const { data: session } = authClient.useSession();
    const userId = session?.user.id;
    const { data: owns = false } = useQuery({
        enabled: userId !== undefined,
        queryFn: async (): Promise<boolean> => {
            const { data } = await authClient.organization.getActiveMemberRole({ query: { organizationId } });

            return data?.role.split(",").includes("owner") ?? false;
        },
        queryKey: ["organization-owner", organizationId, userId],
    });

    return owns;
};

/** The row's way to delete the organisation, for the owner only. */
const RemoveOrganization = ({ onRemove, organization }: { onRemove: (organization: { id: string; name: string }) => void; organization: { id: string; name: string } }): ReactNode =>
    useOwns(organization.id) ? (
        <button className={TEXT_BUTTON} onClick={() => onRemove(organization)} type="button">
            <Trans>Löschen</Trans>
            <span className="sr-only"> ({organization.name})</span>
        </button>
    ) : undefined;

/** The visitor's organisations, one row each: its mark, its name and the way in; the one that is open says so. */
const OrganizationList = ({
    activeId,
    organizations,
}: {
    activeId: string | undefined;
    organizations: ReadonlyArray<{ id: string; name: string }>;
}): ReactNode => {
    const [removing, setRemoving] = useState<{ id: string; name: string }>();

    return (
        <>
            <ul className="border-t">
                {organizations.map((organization) => (
                    <li className={ROW} key={organization.id}>
                        <span aria-hidden="true" className="bg-surface-inverse text-on-surface-inverse grid size-10 place-items-center text-lg font-semibold">
                            {organization.name.trim().charAt(0).toUpperCase() || "?"}
                        </span>
                        <span className="min-w-0 font-semibold break-words">{organization.name}</span>
                        {organization.id === activeId ? (
                            <Link className={buttonVariants({ size: "sm", variant: "outline" })} to="/dashboard">
                                <Trans>Zur Übersicht</Trans>
                                <span className="sr-only"> ({organization.name})</span>
                            </Link>
                        ) : (
                            <button
                                className={buttonVariants({ size: "sm", variant: "outline" })}
                                onClick={() => {
                                    void openOrganization(organization.id);
                                }}
                                type="button"
                            >
                                <Trans>Öffnen</Trans>
                                <span className="sr-only"> ({organization.name})</span>
                            </button>
                        )}
                        <span className="col-start-2 col-end-4 flex items-center gap-4">
                            {organization.id === activeId ? (
                                <span className="text-caption text-muted-foreground">
                                    <Trans>geöffnet</Trans>
                                </span>
                            ) : undefined}
                            <RemoveOrganization onRemove={setRemoving} organization={organization} />
                        </span>
                    </li>
                ))}
            </ul>
            {removing ? (
                <DeleteOrganizationDialog
                    onClose={() => {
                        setRemoving(undefined);
                    }}
                    organization={removing}
                />
            ) : undefined}
        </>
    );
};

/** The firm's name the server accepts (`lunora/lib/business-confirmation.ts`): 2 to 120 characters once trimmed. */
const COMPANY_NAME_MIN = 2;
const COMPANY_NAME_MAX = 120;

/**
 * Creates an organisation and opens it. The person confirms that they create it for their business (§ 14 BGB) and names the company;
 * both go with the request as metadata, and the server refuses without them. A referral code in the page's link goes with it too,
 * and the server checks it; nothing is stored here.
 */
const CreateOrganization = ({ heading }: { heading: ReactNode }): ReactNode => {
    const { t } = useLingui();
    const { referralsEnabled } = useSiteFlags();
    const [name, setName] = useState("");
    const [company, setCompany] = useState("");
    const [business, setBusiness] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string>();
    const ready = name.trim() !== "" && business && company.trim().length >= COMPANY_NAME_MIN;

    const submit = async (event: FormEvent): Promise<void> => {
        event.preventDefault();

        if (!ready) {
            return;
        }

        setBusy(true);
        setError(undefined);

        const referral = referralsEnabled ? queryParameter("ref") : undefined;
        const result = await authClient.organization.create({
            name: name.trim(),
            metadata: { businessConfirmed: true, companyName: company.trim(), ...(referral === undefined ? {} : { ref: referral }) },
            slug: slugify(name),
        });

        if (result.error || !result.data) {
            setBusy(false);
            setError(result.error?.message ?? t`Das hat nicht geklappt. Versuche es noch einmal.`);

            return;
        }

        await openOrganization(result.data.id);
    };

    return (
        <form className="grid gap-4 px-6 py-8 min-[900px]:px-12" noValidate onSubmit={(event) => void submit(event)}>
            <h2 className="font-title text-title font-semibold">{heading}</h2>
            <label className="text-body-sm grid gap-2 font-semibold">
                <Trans>Name der Organisation</Trans>
                <Input
                    aria-describedby={error ? "org-error" : undefined}
                    autoComplete="organization"
                    onChange={(event) => setName(event.target.value)}
                    value={name}
                />
            </label>
            <label className="text-body-sm grid gap-2 font-semibold">
                <Trans>Firma / Name des Unternehmens</Trans>
                <Input
                    autoComplete="organization"
                    maxLength={COMPANY_NAME_MAX}
                    onChange={(event) => setCompany(event.target.value)}
                    required
                    value={company}
                />
            </label>
            <label className="text-body-sm flex items-start gap-3" htmlFor="org-business">
                <input
                    checked={business}
                    className="accent-foreground mt-1 size-4 shrink-0"
                    id="org-business"
                    onChange={(event) => setBusiness(event.target.checked)}
                    required
                    type="checkbox"
                />
                <span>
                    <Trans>
                        Ich lege diese Organisation für mein Unternehmen oder meine selbstständige berufliche Tätigkeit an und handle dabei als Unternehmer im Sinne des § 14 BGB, nicht als Verbraucher.
                    </Trans>
                </span>
            </label>
            {error ? (
                <p className="text-body-sm text-destructive font-semibold" id="org-error" role="alert">
                    {error}
                </p>
            ) : undefined}
            <p className="text-body-sm text-muted-foreground" data-create-notice="">
                <Trans>
                    Mit dem Anlegen gelten die{" "}
                    <Link className="text-link underline underline-offset-[0.2em]" to="/terms">
                        Nutzungsbedingungen
                    </Link>{" "}
                    (mit den{" "}
                    <Link className="text-link underline underline-offset-[0.2em]" to="/scanning-terms">
                        Prüfbedingungen
                    </Link>
                    ) und der{" "}
                    <Link className="text-link underline underline-offset-[0.2em]" to="/dpa">
                        Vertrag über die Auftragsverarbeitung
                    </Link>
                    .
                </Trans>
            </p>
            <Button className="w-fit" disabled={busy || !ready} type="submit">
                <Trans>Organisation anlegen</Trans>
            </Button>
        </form>
    );
};

/** What the organisation screens share: the list of the visitor's organisations, if there are any, and the form for another. */
export const OrganizationPicker = ({
    activeId,
    organizations,
}: {
    activeId?: string;
    organizations: ReadonlyArray<{ id: string; name: string }>;
}): ReactNode => (
    <>
        {organizations.length > 0 ? <OrganizationList activeId={activeId} organizations={organizations} /> : undefined}
        <CreateOrganization heading={organizations.length > 0 ? <Trans>Neue Organisation anlegen</Trans> : <Trans>Organisation anlegen</Trans>} />
    </>
);
