import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useAction, useQuery } from "@lunora/react";
import { Link } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import { toCsv } from "../../../lunora/lib/csv";
import { DNS_LABEL, FILE_PATH, META_NAME } from "../../../lunora/lib/verify";
import { useMe } from "~/components/app/me-context";
import { Button } from "~/components/ui/button";
import { buttonVariants } from "~/components/ui/button-variants";
import { Card, CardContent } from "~/components/ui/card";
import { useCopied } from "~/lib/clipboard";
import { downloadText } from "~/lib/download";
import { errorMessage } from "~/lib/errors";
import { copyLabel } from "~/lib/intl/messages";

type Method = "dns" | "file" | "meta";

/** The server looks at five websites a time and twice a minute, so a round over 25 takes under three minutes. */
const LOOK_MS = 35_000;
const LOOKS = 60;

/** Where the proof goes and what it says, for one website and one way. */
const proofOf = (method: Method, host: string, token: string): { place: string; value: string } => {
    switch (method) {
        case "dns": {
            return { place: `${DNS_LABEL}.${host}`, value: token };
        }
        case "file": {
            return { place: `https://${host}${FILE_PATH}`, value: token };
        }
        case "meta": {
            return { place: `https://${host}/`, value: `<meta name="${META_NAME}" content="${token}">` };
        }
    }
};

/** The websites without a proof, with the code for each, one way for all of them, and one button that looks for all. */
export const OpenProofs = (): ReactNode => {
    const { organizationId } = useMe();
    const { i18n, t } = useLingui();
    const shard = { shardKey: organizationId };
    const open = useQuery(api.sites.openProofs, {}, shard);
    const { call: checkOpen, pending } = useAction(api.verification.checkOpen);
    const [method, setMethod] = useState<Method>("file");
    const [copied, copy] = useCopied<string>(3000);
    const [failure, setFailure] = useState<string>();
    const [proven, setProven] = useState(0);
    const [lookedAt, setLookedAt] = useState<number>();
    const looks = useRef(0);
    const name = useId();
    const count = open?.length ?? 0;

    const look = async (quiet: boolean): Promise<void> => {
        if (!quiet) {
            setFailure(undefined);
        }

        try {
            const result = await checkOpen({}, shard);

            setProven((before) => before + result.proven);
            setLookedAt(Date.now());
        } catch (error) {
            // A look in the background that is refused (too soon after the last one) says nothing; a pressed button does.
            if (!quiet) {
                setFailure(errorMessage(error, i18n));
            }
        }
    };

    // Goes on looking while the page is open and visible, a bounded number of times.
    useEffect(() => {
        if (count === 0) {
            return undefined;
        }

        const timer = globalThis.setInterval(() => {
            if (document.visibilityState === "visible" && looks.current < LOOKS) {
                looks.current += 1;
                void look(true);
            }
        }, LOOK_MS);

        return () => globalThis.clearInterval(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- one timer while any proof is open; `look` reads the latest props
    }, [count === 0, organizationId]);

    if (open === undefined) {
        return (
            <p aria-busy="true" className="text-muted-foreground">
                <Trans>Websites werden geladen …</Trans>
            </p>
        );
    }

    if (count === 0) {
        return (
            <Card className="items-start gap-3 px-6 py-8">
                <p className="font-semibold">
                    <Trans>Alle Websites sind nachgewiesen.</Trans>
                </p>
                <p className="text-muted-foreground">
                    <Trans>Die ersten Prüfungen laufen nacheinander, etwa alle drei Minuten beginnt eine.</Trans>
                </p>
                <Link className={buttonVariants()} to="/sites">
                    <Trans>Zu den Websites</Trans>
                </Link>
            </Card>
        );
    }

    const download = (): void => {
        const rows = open.map(({ host, token }) => {
            const [file, meta, dns] = (["file", "meta", "dns"] as const).map((way) => proofOf(way, host, token)) as [ReturnType<typeof proofOf>, ReturnType<typeof proofOf>, ReturnType<typeof proofOf>];

            return [host, file.place, file.value, meta.value, dns.place, dns.value];
        });

        downloadText("lanthari-nachweise.csv", toCsv([t`Website`, t`Adresse der Datei`, t`Inhalt der Datei`, t`Zeile für den Kopfbereich`, t`Name des Eintrags`, t`Wert des Eintrags`], rows), "text/csv;charset=utf-8");
    };

    const options: [Method, string][] = [
        ["file", t`Datei hochladen`],
        ["meta", t`Meta-Tag einfügen`],
        ["dns", t`DNS-Eintrag anlegen`],
    ];

    return (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
            <Card>
                <CardContent className="grid gap-5">
                    <fieldset>
                        <legend className="mb-2 text-body-sm font-semibold">
                            <Trans>Wie möchtest du es nachweisen?</Trans>
                        </legend>
                        <div className="flex flex-wrap gap-2">
                            {options.map(([value, text]) => (
                                <label
                                    className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-sm border px-3 text-body-sm has-[:checked]:border-foreground has-[:checked]:font-semibold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring"
                                    key={value}
                                >
                                    <input checked={method === value} className="accent-foreground" name={name} onChange={() => setMethod(value)} type="radio" value={value} />
                                    {text}
                                </label>
                            ))}
                        </div>
                    </fieldset>
                    <p className="max-w-[65ch] text-body-sm text-muted-foreground">
                        {method === "file" ? <Trans>Lege auf jeder Website eine Textdatei an der genannten Adresse ab. Sie enthält nur den Code, sonst nichts.</Trans> : undefined}
                        {method === "meta" ? <Trans>Füge auf jeder Website die genannte Zeile in den Kopfbereich (head) der Startseite ein.</Trans> : undefined}
                        {method === "dns" ? <Trans>Lege für jede Domain einen TXT-Eintrag mit dem genannten Namen und Wert an. Bis er überall sichtbar ist, können einige Minuten vergehen.</Trans> : undefined}{" "}
                        <Trans>Jede Website hat ihren eigenen Code.</Trans>
                    </p>
                    <div className="flex flex-wrap items-center gap-3">
                        <Button disabled={pending} onClick={() => void look(false)}>
                            {pending ? <Trans>Sehe nach …</Trans> : <Trans>Jetzt nachsehen</Trans>}
                        </Button>
                        <Button onClick={download} variant="outline">
                            <Trans>Alle Codes als CSV</Trans>
                        </Button>
                    </div>
                    <div className="grid gap-1 text-body-sm text-muted-foreground">
                        <p role="status">
                            {proven > 0 ? (
                                <>
                                    <Plural one="# Website ist nachgewiesen." other="# Websites sind nachgewiesen." value={proven} />{" "}
                                </>
                            ) : undefined}
                            {lookedAt === undefined ? undefined : <Trans>Zuletzt nachgesehen um {i18n.date(new Date(lookedAt), { timeStyle: "short" })}.</Trans>}
                        </p>
                        <p>
                            <Trans>
                                Wir sehen je Durchgang bei bis zu fünf Websites nach und machen von selbst weiter, solange diese Seite offen ist. Die ersten Prüfungen laufen danach nacheinander, etwa alle drei Minuten beginnt eine.
                            </Trans>
                        </p>
                        {failure === undefined ? undefined : (
                            <p className="font-semibold text-destructive" role="alert">
                                {failure}
                            </p>
                        )}
                    </div>
                </CardContent>
            </Card>
            <ul aria-label={t`Websites ohne Nachweis`} className="grid gap-px border bg-border">
                {open.map(({ host, siteId, state, token }) => {
                    const { place, value } = proofOf(method, host, token);
                    const isCopied = copied === String(siteId);

                    return (
                        <li className="grid gap-3 bg-card p-4 @min-[56rem]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] @min-[56rem]:items-center" key={String(siteId)}>
                            <div className="min-w-0">
                                <Link className="font-semibold wrap-anywhere [@media(hover:hover)]:hover:underline" params={{ siteId: String(siteId) }} to="/sites/$siteId">
                                    {host}
                                </Link>
                                {state === "lost" ? (
                                    <span className="block text-caption text-muted-foreground">
                                        <Trans>Der Nachweis ist nicht mehr da.</Trans>
                                    </span>
                                ) : undefined}
                            </div>
                            <div className="grid min-w-0 gap-1 font-mono text-caption wrap-anywhere" translate="no">
                                <span className="text-muted-foreground">{place}</span>
                                <span>{value}</span>
                            </div>
                            <Button aria-label={copyLabel(i18n, t`Code für ${host}`, isCopied)} className="justify-self-start" onClick={() => void copy(value, String(siteId))} size="sm" variant="outline">
                                {isCopied ? <Trans>Kopiert</Trans> : <Trans>Kopieren</Trans>}
                            </Button>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
};
