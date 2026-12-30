import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { copyLabel } from "~/lib/intl/messages";

/** The link to a shared report, ready to copy: the address in a field that selects itself, a copy button, how long it lasts. */
export const ShareLink = ({ copied, onCopy, url }: { copied: boolean; onCopy: () => void; url: string }): ReactNode => {
    const { i18n, t } = useLingui();

    return (
        <section aria-labelledby="share-h" className="bg-card mb-6 grid gap-3 border p-4 print:hidden">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h2 className="font-semibold" id="share-h">
                    <Trans>Link zum Teilen</Trans>
                </h2>
                <p aria-live="polite" className="text-body-sm text-muted-foreground">
                    {copied ? <Trans>In die Zwischenablage kopiert.</Trans> : undefined}
                </p>
            </div>
            <div className="flex flex-wrap gap-2">
                <Input
                    aria-label={t`Link zum Teilen`}
                    className="text-body-sm min-w-0 flex-1 font-mono"
                    onFocus={(event) => event.target.select()}
                    readOnly
                    value={url}
                />
                <Button aria-label={copyLabel(i18n, t`Link`, copied)} onClick={onCopy} variant="outline">
                    {copied ? <Trans>Kopiert</Trans> : <Trans>Kopieren</Trans>}
                </Button>
            </div>
            <p className="text-body-sm text-muted-foreground">
                <Trans>Der Link gilt 14 Tage und endet, wenn die Prüfung gelöscht wird.</Trans>
            </p>
        </section>
    );
};
