import { Trans, useLingui } from "@lingui/react/macro";
import { useMutation, useQuery } from "@lunora/react";
import { createFileRoute } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { api } from "../../lunora/_generated/api";
import { MAX_LOGO_BYTES, MAX_REPORT_NAME } from "../../lunora/lib/logo";
import { can } from "../../lunora/lib/permissions";
import { Field } from "~/components/app/field";
import { Loading } from "~/components/app/missing";
import { PlanGate } from "~/components/app/plan-gate";
import { useMe, type Shard } from "~/components/app/me-context";
import { SettingsHead } from "~/components/app/settings-tabs";
import { ReportBrand } from "~/components/report/report-brand";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { SERVICE_NAME } from "~/brand";
import { usePostHog } from "~/hooks/use-posthog";
import { errorMessage } from "~/lib/errors";

export const Route = createFileRoute("/_app/settings/report")({
    component: ReportSettingsPage,
});

const ACCEPT = "image/png,image/jpeg,image/webp,image/svg+xml";

/** The file's bytes as base64, without going through a string of characters per byte. */
const toBase64 = async (file: File): Promise<string> => {
    const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();

        reader.addEventListener("load", () => resolve(String(reader.result)));
        reader.addEventListener("error", () => reject(reader.error));
        reader.readAsDataURL(file);
    });

    return url.slice(url.indexOf(",") + 1);
};

/** The name and logo an agency's reports carry (Agency plan): in the app, on the shared page and on the printed PDF. */
function ReportSettingsPage(): ReactNode {
    const { t } = useLingui();
    const { organizationId, orgRole } = useMe();
    const current = useQuery(api.branding.get, {}, { shardKey: organizationId });

    return (
        <>
            <SettingsHead subtitle={t`Der Name und das Logo deiner Agentur auf Berichten`} />
            <div className="mb-6 grid gap-6">
                {current === undefined ? (
                    <Loading />
                ) : current.allowed ? (
                    <Branding canEdit={can(orgRole, "report.branding")} saved={current.branding} shard={{ shardKey: organizationId }} />
                ) : (
                    <PlanGate className="max-w-[40rem]" id="plan-h" title={<Trans>Mit dem Agency-Plan</Trans>}>
                        <Trans>Berichte, geteilte Links und das PDF tragen dann den Namen und das Logo deiner Agentur statt unseres Namens im Kopf.</Trans>
                    </PlanGate>
                )}
            </div>
        </>
    );
}

const Branding = ({ canEdit, saved, shard }: { canEdit: boolean; saved: { logo: string | null; name: string | null } | null; shard: Shard }): ReactNode => {
    const { i18n, t } = useLingui();
    const { mutate: save, pending } = useMutation(api.branding.set);
    const { capture } = usePostHog();
    const [name, setName] = useState(saved?.name ?? "");
    // Read only when the form is sent, so it is not state; `inputKey` makes a new file input after a save, which empties it.
    const file = useRef<File>(undefined);
    const [inputKey, setInputKey] = useState(0);
    const [state, setState] = useState<"error" | "idle" | "saved" | "too_large">("idle");
    const [failure, setFailure] = useState<string>();
    const nameId = useId();
    const logoId = useId();

    const resetFile = (): void => {
        file.current = undefined;
        setInputKey((key) => key + 1);
    };

    const submit = async (event: FormEvent): Promise<void> => {
        event.preventDefault();
        setFailure(undefined);

        const chosen = file.current;

        if (chosen && chosen.size > MAX_LOGO_BYTES) {
            setState("too_large");

            return;
        }

        try {
            await save({ ...(chosen ? { logoBase64: await toBase64(chosen) } : {}), reportName: name.trim() === "" ? null : name.trim() }, shard);
            resetFile();
            setState("saved");
            capture("branding_saved");
        } catch (error) {
            setFailure(errorMessage(error, i18n));
            setState("error");
        }
    };

    const removeLogo = async (): Promise<void> => {
        setFailure(undefined);

        try {
            await save({ logoBase64: null }, shard);
            resetFile();
            setState("saved");
        } catch (error) {
            setFailure(errorMessage(error, i18n));
            setState("error");
        }
    };

    return (
        <div className="grid items-start gap-6 @min-[56rem]:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
            <Card aria-labelledby="brand-h" role="region">
                <CardHeader>
                    <CardTitle className="font-title text-title font-semibold" id="brand-h">
                        <Trans>Name und Logo</Trans>
                    </CardTitle>
                </CardHeader>
                <CardContent className="grid gap-6">
                    <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
                        <Field hint={<Trans>Steht im Kopf des Berichts. Leer lassen, um ihn nicht zu zeigen.</Trans>} id={nameId} label={t`Name der Agentur`}>
                            <Input aria-describedby={`${nameId}-hint`} disabled={!canEdit} id={nameId} maxLength={MAX_REPORT_NAME} onChange={(event) => setName(event.target.value)} value={name} />
                        </Field>
                        <Field
                            error={state === "too_large" ? t`Das Logo ist größer als 64 KB.` : undefined}
                            hint={<Trans>PNG, JPEG, WebP oder SVG, höchstens 64 KB. Der Bericht zeigt es bis 600 × 200 Pixel groß.</Trans>}
                            id={logoId}
                            label={t`Logo`}
                        >
                            <Input
                                accept={ACCEPT}
                                aria-describedby={`${logoId}-hint`}
                                disabled={!canEdit}
                                id={logoId}
                                key={inputKey}
                                onChange={(event) => {
                                    file.current = event.target.files?.[0];
                                    setState("idle");
                                }}
                                type="file"
                            />
                        </Field>
                        {saved?.logo ? (
                            <div className="flex flex-wrap items-center gap-3">
                                <ReportBrand branding={{ logo: saved.logo, name: null }} logoAlt={t`Das gespeicherte Logo`} />
                                {canEdit ? (
                                    <Button disabled={pending} onClick={() => void removeLogo()} size="sm" type="button" variant="outline">
                                        <Trans>Logo entfernen</Trans>
                                    </Button>
                                ) : undefined}
                            </div>
                        ) : undefined}
                        {canEdit ? (
                            <div>
                                <Button disabled={pending} type="submit">
                                    <Trans>Speichern</Trans>
                                </Button>
                            </div>
                        ) : (
                            <p className="text-body-sm">
                                <Trans>Das ändern Admins und Inhaber.</Trans>
                            </p>
                        )}
                        <p aria-live="polite" className="text-body-sm font-semibold empty:sr-only">
                            {state === "saved" ? <Trans>Gespeichert.</Trans> : undefined}
                        </p>
                        {failure ? (
                            <p className="text-body-sm font-semibold text-destructive" role="alert">
                                {failure}
                            </p>
                        ) : undefined}
                    </form>
                </CardContent>
            </Card>
            <Card aria-labelledby="preview-h" role="region">
                <CardHeader>
                    <CardTitle className="font-title text-title font-semibold" id="preview-h">
                        <Trans>Vorschau</Trans>
                    </CardTitle>
                </CardHeader>
                <CardContent className="grid gap-3">
                    <div className="border bg-card p-6">
                        {name.trim() === "" && !saved?.logo ? (
                            <p className="font-display text-xl leading-tight font-medium" translate="no">
                                {SERVICE_NAME}
                            </p>
                        ) : (
                            <ReportBrand branding={{ logo: saved?.logo ?? null, name: name.trim() === "" ? null : name.trim() }} logoAlt={t`Das gespeicherte Logo`} />
                        )}
                    </div>
                    <p className="text-body-sm text-muted-foreground">
                        <Trans>So steht es im Kopf des Berichts. Ohne Name und Logo steht dort unser Name.</Trans>
                    </p>
                </CardContent>
            </Card>
        </div>
    );
};
