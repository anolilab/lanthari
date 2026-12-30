import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";

import type { ReportPolicyService, ReportPolicyServices, ReportServices, ServiceRole } from "../../../lunora/lib/report";
import { ROLE_LABEL } from "./services-section";

const HOSTS = "font-mono text-caption text-muted-foreground [overflow-wrap:anywhere]";

const roleOf = (entry: ReportPolicyService, services: ReportServices | undefined): ServiceRole | undefined => {
    const hosts = entry.hosts.map((host) => host.toLowerCase());

    for (const known of services?.known ?? []) {
        if (
            known.hosts.some((host) => {
                const lower = host.toLowerCase();

                return hosts.some((candidate) => lower === candidate || lower.endsWith(`.${candidate}`) || candidate.endsWith(`.${lower}`));
            })
        ) {
            return known.role;
        }
    }

    return undefined;
};

const GapList = ({
    entries,
    heading,
    note,
    services,
}: {
    entries: ReadonlyArray<ReportPolicyService>;
    heading: MessageDescriptor;
    note?: MessageDescriptor;
    services: ReportServices | undefined;
}): ReactNode => {
    const { i18n } = useLingui();

    if (entries.length === 0) {
        return undefined;
    }

    return (
        <div className="grid gap-2">
            <h4 className="text-body-sm font-semibold">{i18n._(heading)}</h4>
            {note === undefined ? undefined : <p className="text-body-sm text-muted-foreground">{i18n._(note)}</p>}
            <ul className="grid gap-3 text-body-sm">
                {entries.map((entry) => {
                    const role = roleOf(entry, services);

                    return (
                        <li className="grid gap-1 border-l-2 pl-3" key={`${entry.name}|${entry.hosts.join(",")}`}>
                            <p>
                                <span className="font-semibold">{entry.name}</span>
                                {role === undefined ? undefined : (
                                    <>
                                        {" "}
                                        <span className="text-muted-foreground">{i18n._(ROLE_LABEL[role])}</span>
                                    </>
                                )}
                            </p>
                            <p className={HOSTS}>{entry.hosts.join(", ")}</p>
                            {entry.snippet === undefined ? (
                                <p className="text-muted-foreground">
                                    <Trans>Keine Stelle im gespeicherten Text nennt Empfänger oder Drittanbieter.</Trans>
                                </p>
                            ) : (
                                <blockquote className="border-l-2 pl-3 text-muted-foreground [overflow-wrap:anywhere]">„{entry.snippet}“</blockquote>
                            )}
                        </li>
                    );
                })}
            </ul>
        </div>
    );
};

/**
 * The privacy policy compared with the services the start page called: confirmed gaps first, the uncertain ones as a
 * question, and the policy sentence around recipients/third parties as evidence. A text search, not a finding.
 */
export const PolicyGapsSection = ({
    measured,
    policyServices,
    services,
}: {
    measured: boolean;
    policyServices: ReportPolicyServices | undefined;
    services: ReportServices | undefined;
}): ReactNode => {
    if (!measured) {
        return undefined;
    }

    const total = policyServices?.services.length ?? 0;
    const entries = policyServices?.services.filter((entry) => entry.status === "missing" && entry.confidence === "confirmed") ?? [];
    const uncertain = policyServices?.services.filter((entry) => entry.status === "missing" && entry.confidence === "unconfirmed") ?? [];
    const listed = policyServices?.services.filter((entry) => entry.status === "named") ?? [];

    return (
        <section aria-labelledby="policy-gaps-h" className="grid gap-2 rounded-md border p-4 print:break-inside-avoid">
            <h3 className="font-semibold" id="policy-gaps-h">
                <Trans>Abgleich mit der Datenschutzerklärung</Trans>
            </h3>
            {policyServices === undefined ? (
                <p className="text-body-sm text-muted-foreground">
                    <Trans>Der Text der Datenschutzerklärung lag für diesen Lauf nicht gespeichert vor.</Trans>
                </p>
            ) : policyServices.status === "no-policy" ? (
                <p className="text-body-sm text-muted-foreground">
                    <Trans>Die Datenschutzerklärung konnte für diesen Abgleich nicht gelesen werden.</Trans>
                    {policyServices.policyUrl === undefined ? undefined : (
                        <>
                            {" "}
                            <a
                                className="text-link underline underline-offset-[0.2em] [overflow-wrap:anywhere]"
                                href={policyServices.policyUrl}
                                rel="noreferrer noopener"
                                target="_blank"
                            >
                                {policyServices.policyUrl}
                            </a>
                        </>
                    )}
                </p>
            ) : total === 0 ? (
                <p className="text-body-sm text-muted-foreground">
                    <Trans>Es wurde kein Dienst gemessen, dessen Name mit der Datenschutzerklärung verglichen werden konnte.</Trans>
                </p>
            ) : (
                <>
                    <p className="text-body-sm text-muted-foreground">
                        <Trans>
                            Das ist eine Textsuche und keine Rechtsprüfung. Ob ein Dienst in die Datenschutzerklärung gehört, sagen die Beobachtungen oben.
                        </Trans>{" "}
                        {policyServices.policyUrl === undefined ? undefined : (
                            <>
                                <Trans>Gelesene Fassung:</Trans>{" "}
                                <a
                                    className="text-link underline underline-offset-[0.2em] [overflow-wrap:anywhere]"
                                    href={policyServices.policyUrl}
                                    rel="noreferrer noopener"
                                    target="_blank"
                                >
                                    {policyServices.policyUrl}
                                </a>
                            </>
                        )}
                    </p>
                    <GapList entries={entries} heading={msg`Geladene Dienste, die im Text nicht vorkommen`} services={services} />
                    <GapList
                        entries={uncertain}
                        heading={msg`Möglicherweise geladene Dienste, die im Text nicht vorkommen`}
                        note={msg`Die Zuordnung der Hosts zu diesen Diensten ist nicht bestätigt. Das ist eine Frage, kein Befund.`}
                        services={services}
                    />
                    {listed.length > 0 ? (
                        <div className="grid gap-1 text-body-sm">
                            <p className="text-muted-foreground">
                                <Trans>
                                    {listed.length} von {total} geladenen Diensten werden im Text genannt.
                                </Trans>
                            </p>
                            <p className="text-muted-foreground [overflow-wrap:anywhere]">{listed.map((entry) => entry.name).join(", ")}</p>
                        </div>
                    ) : undefined}
                </>
            )}
        </section>
    );
};
