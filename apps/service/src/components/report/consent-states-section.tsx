import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import type { ReportConsentState, ReportServices } from "../../../lunora/lib/report";
import { ROLE_LABEL } from "./services-section";

const STATE_LABEL: Record<ReportConsentState["state"], MessageDescriptor> = {
    accept: msg`Akzeptieren`,
    gpc: msg`GPC`,
    none: msg`Ohne Wahl`,
    reject: msg`Ablehnen`,
};

const HOSTS = "font-mono text-caption text-muted-foreground [overflow-wrap:anywhere]";

const ServiceColumn = ({ heading, services }: { heading: MessageDescriptor; services: ReportServices }): ReactNode => {
    const { i18n } = useLingui();
    const nothing = services.known.length === 0 && services.unknown.length === 0;

    return (
        <div className="grid content-start gap-1">
            <h5 className="text-caption text-muted-foreground font-semibold uppercase">{i18n._(heading)}</h5>
            {!services.measured ? (
                <p className="text-body-sm text-muted-foreground">
                    <Trans>Nicht erfasst.</Trans>
                </p>
            ) : nothing ? (
                <p className="text-body-sm text-muted-foreground">
                    <Trans>Keine Anfrage an fremde Hosts.</Trans>
                </p>
            ) : (
                <ul className="grid gap-1 text-body-sm">
                    {services.known.map((service) => (
                        <li key={service.name}>
                            <span className="font-medium">{service.name}</span>{" "}
                            <span className="text-muted-foreground">{i18n._(ROLE_LABEL[service.role])}</span>
                            <span className={`block ${HOSTS}`}>{service.hosts.join(", ")}</span>
                        </li>
                    ))}
                    {services.unknown.length > 0 ? (
                        <li className={HOSTS}>
                            {services.unknown.join(", ")}
                            {services.moreUnknown > 0 ? ` +${String(services.moreUnknown)}` : ""}
                        </li>
                    ) : undefined}
                </ul>
            )}
        </div>
    );
};

/**
 * What the start page called before and after each consent choice the browser captured: the measured services and
 * hosts beside each other. An overview of the browser measurement, not a finding; older reports have no section.
 */
export const ConsentStatesSection = ({ states }: { states: ReportConsentState[] | undefined }): ReactNode => {
    const { i18n } = useLingui();

    if (states === undefined || states.length === 0 || !states.some((entry) => entry.before.measured || entry.after.measured)) {
        return undefined;
    }

    return (
        <section aria-labelledby="consent-states-h" className="grid gap-2 rounded-md border p-4 print:break-inside-avoid">
            <h3 className="font-semibold" id="consent-states-h">
                <Trans>Vor und nach der Wahl im Cookie-Banner</Trans>
            </h3>
            <p className="text-body-sm text-muted-foreground">
                <Trans>Was der Browser beim Laden der Startseite vor und nach jeder Wahl von fremden Hosts abgerufen hat. Das ist eine Übersicht und keine Beobachtung.</Trans>
            </p>
            <div className="grid gap-4 @min-[48rem]:grid-cols-2 print:grid-cols-2">
                {states.map((entry) => (
                    <article className="grid gap-2 border p-3" key={entry.state}>
                        <h4 className="font-semibold">{i18n._(STATE_LABEL[entry.state])}</h4>
                        <div className="grid gap-4 @min-[30rem]:grid-cols-2">
                            <ServiceColumn heading={msg`Vorher`} services={entry.before} />
                            <ServiceColumn heading={msg`Nachher`} services={entry.after} />
                        </div>
                    </article>
                ))}
            </div>
        </section>
    );
};
