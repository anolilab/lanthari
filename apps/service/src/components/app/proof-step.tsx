import { Trans, useLingui } from "@lingui/react/macro";
import { useAction, useMutation } from "@lunora/react";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import type { Shard } from "~/components/app/me-context";
import { usePostHog } from "~/hooks/use-posthog";
import { useCopied } from "~/lib/clipboard";
import { errorMessage } from "~/lib/errors";
import { api } from "../../../lunora/_generated/api";
import { DNS_LABEL, FILE_PATH, META_NAME } from "../../../lunora/lib/verify";
import { copyLabel } from "~/lib/intl/messages";
import { asSiteId } from "~/lib/ids";

/*
 * Step 2 of adding a website: show that it is yours. One of three ways is enough; the file is the easiest for most, so it
 * comes first. Every value is copied with a button, not typed. While the page is open the proof is looked for once a
 * minute (a few times), so the person does not have to come back and press a button after a DNS change.
 */

type Method = "dns" | "file" | "meta";

const RECHECK_MS = 60_000;
const RECHECKS = 15;

interface ProofSite {
    _id: string;
    host: string;
    verification: { state: "lost" | "pending" | "verified"; token: string };
}

const Copy = ({ label, value }: { label: string; value: string }): ReactNode => {
    const { i18n } = useLingui();
    const [copied, copy] = useCopied();

    return (
        <div className="grid gap-1">
            <span className="text-caption text-muted-foreground">{label}</span>
            <div className="flex min-w-0 items-stretch gap-2">
                <code className="min-w-0 flex-1 rounded-sm border bg-tint px-3 py-2 font-mono text-body-sm [overflow-wrap:anywhere]" translate="no">
                    {value}
                </code>
                <Button
                    aria-label={copyLabel(i18n, label, copied)}
                    className="h-auto min-h-11 shrink-0 px-3"
                    onClick={() => void copy(value)}
                    size="sm"
                    variant="outline"
                >
                    {copied ? <Trans>Kopiert</Trans> : <Trans>Kopieren</Trans>}
                </Button>
            </div>
        </div>
    );
};

export const ProofStep = ({ canManage, shard, site }: { canManage: boolean; shard: Shard; site: ProofSite }): ReactNode => {
    const { i18n, t } = useLingui();
    const { call: check, pending } = useAction(api.verification.check);
    const { capture } = usePostHog();
    const { mutate: skip, pending: skipping } = useMutation(api.dev.skipVerification);
    const [method, setMethod] = useState<Method>("file");
    const [failure, setFailure] = useState<string>();
    const [lastLook, setLastLook] = useState<{ at: number; found: boolean }>();
    const looks = useRef(0);
    const name = useId();
    const token = site.verification.token;

    const look = async (quiet: boolean): Promise<void> => {
        if (!quiet) {
            setFailure(undefined);
        }

        try {
            const result = await check({ siteId: asSiteId(site._id) }, shard);

            setLastLook({ at: Date.now(), found: result.state === "verified" });

            if (!quiet) {
                capture("proof_checked");
            }
        } catch (error) {
            // A look in the background that is refused (too soon after the last one) says nothing; a pressed button does.
            if (!quiet) {
                setFailure(errorMessage(error, i18n));
            }
        }
    };

    // Looks again once a minute while the page is open and visible, a bounded number of times.
    useEffect(() => {
        if (!canManage) {
            return undefined;
        }

        const timer = globalThis.setInterval(() => {
            if (document.visibilityState === "visible" && looks.current < RECHECKS) {
                looks.current += 1;
                void look(true);
            }
        }, RECHECK_MS);

        return () => globalThis.clearInterval(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- one timer per website; `look` reads the latest props
    }, [canManage, site._id]);

    const options: [Method, string][] = [
        ["file", t`Datei hochladen`],
        ["meta", t`Meta-Tag einfügen`],
        ["dns", t`DNS-Eintrag anlegen`],
    ];

    return (
        <section aria-labelledby="proof-h" className="grid gap-5 rounded-md border p-5">
            <div className="grid gap-1">
                <h2 className="font-title text-title font-semibold" id="proof-h">
                    <Trans>Zeig uns, dass {site.host} dir gehört</Trans>
                </h2>
                <p className="max-w-[65ch] text-body-sm text-muted-foreground">
                    {site.verification.state === "lost" ? (
                        <Trans>Der Nachweis war zweimal hintereinander nicht mehr da. Lege ihn wieder an; danach laufen die Prüfungen weiter.</Trans>
                    ) : (
                        <Trans>Wir prüfen nur Websites, die ihren Besitzern gehören. Ein Weg genügt; die erste Prüfung startet danach von selbst.</Trans>
                    )}
                </p>
            </div>
            <fieldset className="grid gap-2">
                <legend className="mb-2 text-body-sm font-semibold">
                    <Trans>Wie möchtest du es nachweisen?</Trans>
                </legend>
                <div className="flex flex-wrap gap-2">
                    {options.map(([value, label]) => (
                        <label
                            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-sm border px-3 text-body-sm has-[:checked]:border-foreground has-[:checked]:font-semibold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring"
                            key={value}
                        >
                            <input checked={method === value} className="accent-foreground" name={name} onChange={() => setMethod(value)} type="radio" value={value} />
                            {label}
                        </label>
                    ))}
                </div>
            </fieldset>
            <div className="grid max-w-[65ch] gap-3 text-body-sm">
                {method === "file" ? (
                    <>
                        <p>
                            <Trans>Lege eine Textdatei an dieser Adresse ab. Sie enthält nur den Code, sonst nichts.</Trans>
                        </p>
                        <Copy label={t`Adresse der Datei`} value={`https://${site.host}${FILE_PATH}`} />
                        <Copy label={t`Inhalt der Datei`} value={token} />
                    </>
                ) : undefined}
                {method === "meta" ? (
                    <>
                        <p>
                            <Trans>Füge diese Zeile in den Kopfbereich (head) der Startseite ein. In vielen Baukästen heißt das Feld „eigener Code im Header“.</Trans>
                        </p>
                        <Copy label={t`Zeile für den Kopfbereich`} value={`<meta name="${META_NAME}" content="${token}">`} />
                    </>
                ) : undefined}
                {method === "dns" ? (
                    <>
                        <p>
                            <Trans>Lege bei deinem Domain-Anbieter einen TXT-Eintrag an. Bis er überall sichtbar ist, können einige Minuten vergehen.</Trans>
                        </p>
                        <Copy label={t`Name des Eintrags`} value={`${DNS_LABEL}.${site.host}`} />
                        <Copy label={t`Wert des Eintrags`} value={token} />
                    </>
                ) : undefined}
            </div>
            {canManage ? (
                <div className="grid gap-2">
                    <div className="flex flex-wrap items-center gap-3">
                        <Button disabled={pending} onClick={() => void look(false)}>
                            {pending ? <Trans>Sehe nach …</Trans> : <Trans>Jetzt nachsehen</Trans>}
                        </Button>
                        {/* Development only: a demo domain cannot carry a proof. The server refuses it outside development too. */}
                        {import.meta.env.DEV ? (
                            <Button
                                className="w-full sm:w-auto"
                                disabled={skipping}
                                onClick={() =>
                                    void skip({ siteId: asSiteId(site._id) }, shard).catch((error: unknown) => {
                                        setFailure(errorMessage(error, i18n));
                                    })
                                }
                                variant="outline"
                            >
                                <Trans>Überspringen (Entwicklung)</Trans>
                            </Button>
                        ) : undefined}
                    </div>
                    <p aria-live="polite" className="text-body-sm text-muted-foreground">
                        {failure ??
                            (lastLook && !lastLook.found ? (
                                <Trans>
                                    Um {i18n.date(new Date(lastLook.at), { timeStyle: "short" })} noch nicht gefunden. Wir sehen jede Minute wieder nach, solange diese Seite offen ist.
                                </Trans>
                            ) : (
                                <Trans>Wir sehen jede Minute von selbst nach, solange diese Seite offen ist.</Trans>
                            ))}
                    </p>
                </div>
            ) : (
                <p className="text-body-sm text-muted-foreground">
                    <Trans>Den Nachweis legt ein Admin oder Inhaber der Organisation an.</Trans>
                </p>
            )}
        </section>
    );
};
