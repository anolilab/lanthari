import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import type { ReportServices, ServiceRole } from "../../../lunora/lib/report";

export const ROLE_LABEL: Record<ServiceRole, MessageDescriptor> = {
    advertising: msg`Werbung`,
    analytics: msg`Reichweitenmessung`,
    cdn: msg`Auslieferung von Dateien`,
    chatbot: msg`Chat`,
    consent: msg`Einwilligung`,
    fonts: msg`Schriften`,
    maps: msg`Karten`,
    other: msg`Sonstiges`,
    payment: msg`Zahlung`,
    security: msg`Sicherheit`,
    social: msg`Soziale Netzwerke`,
    video: msg`Video und Audio`,
};

const HOSTS = "font-mono text-caption text-muted-foreground [overflow-wrap:anywhere]";

/**
 * The services the start page called from other hosts before anything was chosen in the cookie banner. It is an overview of what
 * the browser measured, not a finding: a host the engine's list does not know is shown as it is, and the list says it is short.
 * The check loads no embedded frame, so the frames the page asked for are listed apart, and a page whose only outside content is a
 * frame is not reported as having called no one. A report made before the engine sent this has no section; a check that could not
 * measure says so.
 */
export const ServicesSection = ({ services }: { services: ReportServices }): ReactNode => {
    const { i18n } = useLingui();
    const nothing = services.known.length === 0 && services.unknown.length === 0 && services.framed.length === 0;

    return (
        <section aria-labelledby="services-h" className="grid gap-2 rounded-md border p-4 print:break-inside-avoid">
            <h3 className="font-semibold" id="services-h">
                <Trans>Dienste beim Laden der Startseite</Trans>
            </h3>
            {!services.measured ? (
                <p className="text-body-sm">
                    <Trans>Nicht geprüft: Es ließ sich nicht messen, welche Dienste die Startseite lädt, weil der Browser-Schritt nicht lief oder die Startseite nicht erfasst wurde.</Trans>
                </p>
            ) : nothing ? (
                <p className="text-body-sm">
                    <Trans>Der Browser hat beim Laden der Startseite keine Anfrage an fremde Hosts gesendet.</Trans>
                </p>
            ) : (
                <>
                    <p className="text-body-sm text-muted-foreground">
                        <Trans>
                            Das hat der Browser beim Laden der Startseite von fremden Hosts abgerufen, bevor im Cookie-Banner etwas gewählt wurde. Das ist eine Übersicht und keine Beobachtung. Ob ein
                            Dienst in die Datenschutzerklärung gehört, zeigen die Beobachtungen oben.
                        </Trans>
                    </p>
                    {services.known.length > 0 && (
                        <ul className="grid gap-1 text-body-sm">
                            {services.known.map((service) => (
                                <li className="flex flex-wrap gap-x-2" key={service.name}>
                                    <span className="font-medium">{service.name}</span>
                                    <span className="text-muted-foreground">{i18n._(ROLE_LABEL[service.role])}</span>
                                    <span className={HOSTS}>{service.hosts.join(", ")}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                    {services.unknown.length > 0 && (
                        <>
                            <h4 className="mt-2 text-body-sm font-semibold">
                                <Trans>Nicht in unserer Liste</Trans>
                            </h4>
                            <p className={HOSTS}>
                                {services.unknown.join(", ")}
                                {services.moreUnknown > 0 && (
                                    <>
                                        {" "}
                                        <Plural one="und # weiterer Host" other="und # weitere Hosts" value={services.moreUnknown} />
                                    </>
                                )}
                            </p>
                            <p className="text-body-sm text-muted-foreground">
                                <Trans>Unsere Liste bekannter Dienste ist kurz. Ein Host hier heißt nicht, dass etwas falsch ist.</Trans>
                            </p>
                        </>
                    )}
                    {services.framed.length > 0 && (
                        <>
                            <h4 className="mt-2 text-body-sm font-semibold">
                                <Trans>Eingebettete Rahmen, nicht geladen</Trans>
                            </h4>
                            <p className={HOSTS}>{services.framed.join(", ")}</p>
                            <p className="text-body-sm text-muted-foreground">
                                <Trans>Die Prüfung lädt keine eingebetteten Rahmen wie Videos, Karten oder Formulare von Dritten. Diese Hosts hat die Seite angefragt, und was sie danach geladen hätten, ist nicht gemessen.</Trans>
                            </p>
                        </>
                    )}
                </>
            )}
        </section>
    );
};
