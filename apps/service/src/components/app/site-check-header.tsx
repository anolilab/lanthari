import { Trans, useLingui } from "@lingui/react/macro";
import { useAction } from "@lunora/react";
import { useRef, useState } from "react";
import type { ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import { CHECK_HEADER_NAME } from "../../../lunora/lib/check-header";
import type { Shard } from "~/components/app/me-context";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { useCopied } from "~/lib/clipboard";
import { errorMessage } from "~/lib/errors";
import { asSiteId } from "~/lib/ids";

/*
 * "Prüfung in der Bot-Abwehr zulassen": the secret value of the header `X-Lanthari-Check`, which the checks of a verified site send to the site's own
 * host so its owner can write a rule in their firewall or bot protection. The value is not in the page until "Wert anzeigen" asks the server for it,
 * and is dropped from the screen again with "Wert verbergen". Only owners and admins of a site whose domain is confirmed get this section at all.
 */

const SECTION_ID = "check-header-h";

interface Props {
    canManage: boolean;
    shard: Shard;
    siteId: string;
    /** The site's domain is confirmed: without it there is no value, and the section is not shown. */
    verified: boolean;
}

/** The section of the site's settings. Hidden for a role that may not manage it and for a site whose domain is not confirmed. */
export const SiteCheckHeader = ({ canManage, shard, siteId, verified }: Props): ReactNode => {
    const { i18n, t } = useLingui();
    const { call: reveal, pending: revealing } = useAction(api.check_header.get);
    const { call: rotate, pending: rotating } = useAction(api.check_header.rotate);
    const [value, setValue] = useState<string>();
    const [failure, setFailure] = useState<string>();
    const [copied, copy] = useCopied(2000);
    // The site this screen shows now: an answer for another site, which arrives after the person moved on, is dropped.
    const shown = useRef(siteId);

    shown.current = siteId;

    if (!canManage || !verified) {
        return undefined;
    }

    const ask = (call: typeof reveal): void => {
        const asked = siteId;

        setFailure(undefined);
        void call({ siteId: asSiteId(asked) }, shard)
            .then((header) => {
                if (shown.current === asked) {
                    setValue(header.value);
                }
            })
            .catch((error: unknown) => {
                if (shown.current === asked) {
                    setFailure(errorMessage(error, i18n));
                }
            });
    };
    const show = (): void => ask(reveal);
    const renew = (): void => ask(rotate);

    return (
        <Card aria-labelledby={SECTION_ID} role="region">
            <CardHeader>
                <CardTitle className="font-title text-title font-semibold" id={SECTION_ID}>
                    <Trans>Prüfung in der Bot-Abwehr zulassen</Trans>
                </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
                <p className="max-w-[65ch] text-body-sm">
                    <Trans>
                        Steht deine Website hinter einer Bot-Abwehr, weist sie die Prüfung manchmal ab, und der Bericht sagt „nicht geprüft“. Damit die Prüfung durchkommt, senden die Prüfungen dieser bestätigten Website den Header <span className="font-mono">X-Lanthari-Check</span> mit dem Wert unten, und zwar nur an deine Website, an keine andere Adresse. Nicht jede Anfrage trägt ihn: Der Nachweis der Domain sendet ihn nicht.
                    </Trans>
                </p>
                <p className="max-w-[65ch] text-body-sm">
                    <Trans>
                        Lege in deiner Firewall oder Bot-Abwehr eine Regel an: Wenn der Header <span className="font-mono">X-Lanthari-Check</span> diesen Wert hat, überspringe die Bot-Prüfungen oder lass die Anfrage durch, wenn deine Bot-Abwehr solche Regeln erlaubt.
                    </Trans>
                </p>
                <ul className="grid max-w-[65ch] list-disc gap-1 pl-5 text-body-sm">
                    <li>
                        <Trans>
                            Cloudflare, kostenpflichtige Tarife, laut der Dokumentation von Cloudflare, Stand 21. Dezember 2026: Lege eine eigene Regel (Custom rule) an mit der Bedingung „Header <span className="font-mono">X-Lanthari-Check</span> ist gleich dem Wert“ und der Aktion „Skip“ mit der Option „All Super Bot Fight Mode rules“.
                        </Trans>
                    </li>
                    <li>
                        <Trans>
                            Cloudflare, kostenloser Tarif, laut der Dokumentation von Cloudflare, Stand 21. Dezember 2026: Den Bot Fight Mode kann keine Regel überspringen. Du kannst ihn nur ausschalten, etwa für die Zeit der Prüfung. Die Prüfung hat keine festen IP-Adressen, eine Regel auf IP-Adressen hilft deshalb nicht.
                        </Trans>
                    </li>
                    <li>
                        <Trans>Andere Firewalls: eine Regel auf den Request-Header, wenn deine Firewall auf einen Header prüfen kann.</Trans>
                    </li>
                </ul>
                <dl className="grid gap-2 text-body-sm sm:grid-cols-[max-content_1fr] sm:gap-x-6">
                    <dt className="font-semibold">
                        <Trans>Header</Trans>
                    </dt>
                    <dd className="font-mono">{CHECK_HEADER_NAME}</dd>
                    <dt className="font-semibold">
                        <Trans>Wert</Trans>
                    </dt>
                    <dd className="font-mono break-all ph-no-capture" data-testid="check-header-value">
                        {value ?? (
                            <>
                                <span aria-hidden="true">••••••••••••••••••••••••••••••••</span>
                                <span className="sr-only">
                                    <Trans>verborgen</Trans>
                                </span>
                            </>
                        )}
                    </dd>
                </dl>
                <p className="max-w-[65ch] text-body-sm text-muted-foreground">
                    <Trans>Den Wert gibt es, sobald du ihn zum ersten Mal anzeigst. Bis dahin schickt die Prüfung nichts.</Trans>
                </p>
                <div className="flex flex-wrap gap-3">
                    {value === undefined ? (
                        <Button disabled={revealing} onClick={show} variant="outline">
                            <Trans>Wert anzeigen</Trans>
                        </Button>
                    ) : (
                        <>
                            <Button
                                onClick={() => {
                                    void copy(value).then((done) => {
                                        if (!done) {
                                            setFailure(t`Kopieren hat nicht geklappt. Markiere den Wert und kopiere ihn von Hand.`);
                                        }
                                    });
                                }}
                                variant="outline"
                            >
                                {copied ? <Trans>Kopiert</Trans> : <Trans>Kopieren</Trans>}
                            </Button>
                            <Button
                                onClick={() => {
                                    setValue(undefined);
                                }}
                                variant="outline"
                            >
                                <Trans>Wert verbergen</Trans>
                            </Button>
                        </>
                    )}
                    <AlertDialog>
                        <AlertDialogTrigger render={<Button disabled={rotating} variant="outline" />}>
                            <Trans>Neu erzeugen</Trans>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                            <AlertDialogHeader>
                                <AlertDialogTitle>
                                    <Trans>Neuen Wert erzeugen?</Trans>
                                </AlertDialogTitle>
                                <AlertDialogDescription>
                                    <Trans>Die Prüfung sendet ab jetzt nur den neuen Wert. Der alte lässt Anfragen weiter durch, bis du ihn in deiner Regel ersetzt.</Trans>
                                </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                                <AlertDialogCancel>
                                    <Trans>Abbrechen</Trans>
                                </AlertDialogCancel>
                                <AlertDialogAction onClick={renew}>
                                    <Trans>Neu erzeugen</Trans>
                                </AlertDialogAction>
                            </AlertDialogFooter>
                        </AlertDialogContent>
                    </AlertDialog>
                </div>
                {failure ? (
                    <p className="font-semibold text-destructive" role="alert">
                        {failure}
                    </p>
                ) : undefined}
                <p className="max-w-[65ch] rounded-md border border-dashed border-foreground p-3 text-body-sm font-semibold">
                    <Trans>Wer den Wert kennt, kann die Bot-Abwehr dieser Website umgehen. Behandle ihn wie ein Passwort und erzeuge ihn neu, wenn er bekannt geworden sein könnte.</Trans>
                </p>
                <p className="max-w-[65ch] text-body-sm text-muted-foreground">
                    <Trans>Die kostenlose Prüfung einer beliebigen Website schickt den Header nicht und lässt sich auf diesem Weg nicht zulassen.</Trans>
                </p>
            </CardContent>
        </Card>
    );
};
