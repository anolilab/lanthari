import { Trans } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { SettingsPanel } from "~/components/app/settings-group";

/** The part "Kunde" of a website's settings: one line that names the client and leads to its page, where the contacts are managed. */
export const SiteClientLine = ({ clientId, name }: { clientId: string | undefined; name: string | undefined }): ReactNode => (
    <SettingsPanel>
        {clientId === undefined ? (
            <p className="text-body-sm">
                <Trans>Diese Website gehört zu keinem Kunden. Wähle oben einen Kunden aus, dann kannst du seine Ansprechpartner einladen.</Trans>
            </p>
        ) : (
            <p className="text-body-sm">
                <Trans>
                    Diese Website gehört zu <span className="font-semibold">{name ?? "–"}</span>.
                </Trans>{" "}
                <Link
                    className="text-link [@media(hover:hover)]:hover:text-foreground underline underline-offset-[0.2em]"
                    params={{ clientId }}
                    to="/clients/$clientId"
                >
                    <Trans>Ansprechpartner und Websites des Kunden</Trans>
                </Link>
            </p>
        )}
    </SettingsPanel>
);
