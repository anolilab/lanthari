import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { SNAPSHOT } from "../../../lunora/lib/public-check-limits";

/** The address of a result's own page, as a visitor sends it. The origin is the page's, so a preview and the live site each link to themselves. */
export const snapshotUrl = (token: string): string => `${window.location.origin}/check/${token}`;

/** A moment as the visitor reads it: date and time in the page's language. */
export const useMoment = (): ((at: number) => string) => {
    const { i18n } = useLingui();

    return (at) => new Intl.DateTimeFormat(i18n.locale, { dateStyle: "medium", timeStyle: "short" }).format(at);
};

/**
 * The link to a result, to copy and send, and what the visitor should know about it: how long it lives, who can read it, and when the result is from.
 * A result taken from an earlier check says so, and why.
 */
export const SnapshotLink = ({ checkedAt, expiresAt, reused, token }: { checkedAt: number; expiresAt: number; reused: boolean; token: string }): ReactNode => {
    const { t } = useLingui();
    const moment = useMoment();
    const when = moment(checkedAt);
    const until = moment(expiresAt);
    const hours = SNAPSHOT.reuseHours;
    const [copied, setCopied] = useState(false);
    const field = useRef<HTMLInputElement>(null);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const [url, setUrl] = useState("");

    // The page's own address is known only in the browser.
    useEffect(() => {
        setUrl(snapshotUrl(token));

        return () => clearTimeout(timer.current);
    }, [token]);

    const copy = async (): Promise<void> => {
        field.current?.select();

        try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => setCopied(false), 2500);
        } catch {
            // No clipboard (an old browser, a blocked context): the address is selected, so Ctrl+C or the share menu does it.
        }
    };

    return (
        <Card className="items-start gap-3 px-6 py-6 print:hidden" data-snapshot-link="">
            <p className="font-semibold">
                <Trans>Link zu diesem Ergebnis</Trans>
            </p>
            {reused ? (
                <p className="text-muted-foreground" data-snapshot-reused="">
                    <Trans>
                        Dieses Ergebnis ist vom {when}. Eine Website wird erst nach {hours} Stunden neu geprüft; bis dahin zeigt jede Prüfung derselben Website dieses Ergebnis und diesen Link.
                    </Trans>
                </p>
            ) : undefined}
            <div className="grid w-full gap-3 min-[600px]:grid-cols-[1fr_auto]">
                <Input aria-label={t`Link zu diesem Ergebnis`} onFocus={(event) => event.target.select()} readOnly ref={field} value={url} />
                <Button onClick={() => void copy()} type="button" variant="outline">
                    {copied ? <Trans>Kopiert</Trans> : <Trans>Link kopieren</Trans>}
                </Button>
                <span aria-live="polite" className="sr-only">
                    {copied ? t`Link kopiert` : ""}
                </span>
            </div>
            <p className="text-body-sm text-muted-foreground">
                <Trans>
                    Der Link gilt bis {until}. Er ist ein zufälliger Code und nicht zu erraten. Wer ihn kennt, kann diesen Bericht lesen; wer dieselbe Website innerhalb von {hours} Stunden nach dieser Prüfung prüft, bekommt denselben Link. Die Seite ist für Suchmaschinen mit „noindex“ markiert.
                </Trans>
            </p>
        </Card>
    );
};
