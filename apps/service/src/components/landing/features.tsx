import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";

import { planById } from "../../../lunora/plans";
import { PageLink } from "~/components/pages/page-link";
import { SeverityMark } from "~/components/app/marks";
import { PaidPlansNote } from "~/components/paid-plans-note";
import { historyLabel, shortDay } from "~/lib/intl/messages";
import { cn } from "~/lib/utils";

import { Code } from "./code";
import { PAD, Photo, PageSheet, SheetHead, Tick, Ticks, Win, WinBar } from "./page-sheet";
import { SEVERITY_WORD } from "~/lib/severity-word";

const PRO = planById("pro");
const AGENCY = planById("agency");

const linkClass = "text-body-sm w-fit font-medium underline decoration-[max(1px,0.08em)] underline-offset-[0.2em]";

const FINDINGS: ReadonlyArray<{ basis: string; level: keyof typeof SEVERITY_WORD; observation: ReactNode }> = [
    {
        basis: "§ 25 TDDDG.",
        level: "hoch",
        observation: (
            <Trans>
                Vor der Auswahl im Banner wurde eine Anfrage an <Code>www.googletagmanager.com</Code> gesendet.
            </Trans>
        ),
    },
    {
        basis: "Art. 13 DSGVO.",
        level: "mittel",
        observation: (
            <Trans>
                Die Datenschutzerklärung nennt Matomo nicht, obwohl die Seite <Code>matomo.bergmann-raeder.example</Code> lädt.
            </Trans>
        ),
    },
];

const ReportMock = (): ReactNode => {
    const { i18n } = useLingui();

    return (
        <Win>
            <WinBar>
                <strong className="font-semibold">
                    <Trans>Auszug aus dem Bericht</Trans>
                </strong>
                <span className="text-muted-foreground ms-auto font-mono">bergmann-raeder.example</span>
            </WinBar>
            <ol>
                {FINDINGS.map((finding) => (
                    <li className="grid gap-2 border-b px-4 py-3.5 min-[720px]:grid-cols-[5.5rem_minmax(0,1fr)] min-[720px]:gap-4" key={finding.level}>
                        <div className="inline-flex items-start gap-2 font-semibold min-[720px]:pt-0.5">
                            <SeverityMark level={finding.level} />
                            <span>{i18n._(SEVERITY_WORD[finding.level])}</span>
                        </div>
                        <div className="grid min-w-0 gap-1">
                            <p className="break-words">
                                <span className="font-semibold">
                                    <Trans>Beobachtung:</Trans>
                                </span>{" "}
                                {finding.observation}
                            </p>
                            <p className="text-caption text-muted-foreground">
                                <span className="text-foreground font-semibold">
                                    <Trans>Grundlage:</Trans>
                                </span>{" "}
                                {finding.basis}
                            </p>
                        </div>
                    </li>
                ))}
            </ol>
            <p className="text-caption text-muted-foreground px-4 py-3">
                <Trans>Beobachtung, keine Rechtsberatung.</Trans>
            </p>
        </Win>
    );
};

const RUNS = [
    { behoben: 2, changedRules: false, date: "2026-12-08", gleich: 41, neu: 3 },
    { behoben: 1, changedRules: false, date: "2026-12-01", gleich: 43, neu: 0 },
    { behoben: 0, changedRules: true, date: "2026-11-24", gleich: 39, neu: 5 },
] as const;

const HistoryMock = (): ReactNode => {
    const { i18n } = useLingui();

    return (
        <Win>
            <WinBar>
                <strong className="font-semibold">
                    <Trans>Verlauf</Trans>
                </strong>
                <span className="text-muted-foreground">bergmann-raeder.example</span>
            </WinBar>
            <ol>
                {RUNS.map((run) => (
                    <li className="grid gap-x-4 gap-y-1 border-b px-4 py-3 min-[720px]:grid-cols-[6rem_1fr]" key={run.date}>
                        <time className="font-semibold" dateTime={run.date}>
                            {shortDay(i18n, run.date)}
                        </time>
                        <p className="flex flex-wrap gap-x-4 tabular-nums">
                            <span className="font-semibold">
                                <Trans>{run.neu} neu</Trans>
                            </span>
                            <span className="font-semibold">
                                <Trans>{run.behoben} behoben</Trans>
                            </span>
                            <span className="text-muted-foreground">
                                <Trans>{run.gleich} unverändert</Trans>
                            </span>
                        </p>
                        {run.changedRules ? (
                            <p className="text-caption text-muted-foreground min-[720px]:col-start-2">
                                <Trans>Das Regelwerk hat sich seit der letzten Prüfung geändert, deshalb können Unterschiede von den Regeln kommen.</Trans>
                            </p>
                        ) : undefined}
                    </li>
                ))}
            </ol>
            <p className="text-caption text-muted-foreground px-4 py-3">
                <Trans>Beispieldaten.</Trans>
            </p>
        </Win>
    );
};

const ROLES = [
    [msg`Inhaber`, msg`Abrechnung, Organisation löschen, Inhaberschaft übertragen`],
    [msg`Admin`, msg`Mitglieder, Websites, Einstellungen`],
    [msg`Mitglied`, msg`Websites, Prüfungen, Berichte`],
    [msg`Betrachter`, msg`Berichte nur lesen`],
] as const;

const RolesMock = (): ReactNode => {
    const { i18n } = useLingui();

    return (
        <Win>
            <WinBar>
                <strong className="font-semibold">
                    <Trans>Team</Trans>
                </strong>
                <span className="text-muted-foreground">Studio Nordlicht</span>
            </WinBar>
            <dl className="m-0 px-4">
                {ROLES.map(([role, scope]) => (
                    <div className="grid gap-1 border-b py-3 last:border-b-0 min-[720px]:grid-cols-[6.5rem_minmax(0,1fr)] min-[720px]:gap-4" key={role.id}>
                        <dt className="font-semibold">{i18n._(role)}</dt>
                        <dd className="text-muted-foreground m-0">{i18n._(scope)}</dd>
                    </div>
                ))}
            </dl>
        </Win>
    );
};

type StepId = "agenturen" | "beobachtungen" | "verlauf";

const STEPS: ReadonlyArray<{
    art: ReactNode;
    dim: ReactNode;
    id: StepId;
    link: ReactNode;
    text: ReactNode;
    title: ReactNode;
    tone: "default" | "mist" | "top";
}> = [
    {
        art: <ReportMock />,
        dim: <Trans>Ohne Punktzahl.</Trans>,
        id: "beobachtungen",
        link: (
            <PageLink className={linkClass} page="example-report">
                <Trans>Beispielbericht ansehen</Trans>
            </PageLink>
        ),
        text: <Trans>Jede Beobachtung sagt, was gesehen wurde, und worauf sie sich stützt.</Trans>,
        title: <Trans>Beobachtungen mit Grundlage.</Trans>,
        tone: "default",
    },
    {
        art: <HistoryMock />,
        dim: <Trans>Jeder Lauf im Vergleich.</Trans>,
        id: "verlauf",
        link: (
            <PageLink className={linkClass} hash="pricing" page="home">
                <Trans>Preise ansehen</Trans>
            </PageLink>
        ),
        text: <Trans>So siehst du, was seit der letzten Prüfung dazukam und was du schon behoben hast.</Trans>,
        title: <Trans>Der Verlauf zeigt, was neu ist.</Trans>,
        tone: "top",
    },
    {
        art: <RolesMock />,
        dim: <Trans>Mit Rollen und Kundenlabels.</Trans>,
        id: "agenturen",
        link: (
            <PageLink className={linkClass} hash="pricing" page="home">
                <Trans>Preise ansehen</Trans>
            </PageLink>
        ),
        text: <Trans>Jede Website bekommt ein Kundenlabel, nach dem du filterst. Mitglieder haben Rollen, damit nicht jede Person alles ändern kann.</Trans>,
        title: <Trans>Eine Organisation für alle deine Kunden.</Trans>,
        tone: "mist",
    },
];

/**
 * The list of the three features beside the windows. It stays in view while the windows scroll past and marks the one being read.
 * Only from 900px up: below that the headings sit above each window instead.
 */
const FeatureIndex = (): ReactNode => {
    const { t } = useLingui();
    const [active, setActive] = useState<StepId>("beobachtungen");

    useEffect(() => {
        const observer = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    const step = entry.isIntersecting ? STEPS.find(({ id }) => id === entry.target.id) : undefined;

                    if (step) {
                        setActive(step.id);
                    }
                }
            },
            { rootMargin: "-35% 0px -55% 0px" },
        );

        for (const step of STEPS) {
            const element = document.getElementById(step.id);

            if (element) {
                observer.observe(element);
            }
        }

        return () => observer.disconnect();
    }, []);

    return (
        <nav aria-label={t`Funktionen`} className="hidden border-e min-[900px]:block">
            <div className="sticky top-24 grid">
                {STEPS.map((step) => (
                    <a
                        aria-current={active === step.id ? "true" : undefined}
                        className="group/index relative grid gap-2 border-b py-7 ps-10 pe-14 last:border-b-0"
                        href={`#${step.id}`}
                        key={step.id}
                    >
                        <span
                            aria-hidden="true"
                            className="bg-foreground absolute inset-y-0 start-0 w-0.75 scale-y-0 transition-transform duration-200 ease-out group-aria-[current=true]/index:scale-y-100 motion-reduce:transition-none"
                        />
                        <span className="font-display text-muted-foreground group-aria-[current=true]/index:text-foreground [@media(hover:hover)]:group-hover/index:text-foreground text-[1.375rem] leading-[1.2] font-medium tracking-[-0.02em] text-balance transition-colors duration-150 motion-reduce:transition-none">
                            {step.title}
                        </span>
                        <span className="text-body-sm text-muted-foreground max-w-md">{step.text}</span>
                    </a>
                ))}
            </div>
        </nav>
    );
};

export const Features = (): ReactNode => {
    const { i18n } = useLingui();
    const proHistory = historyLabel(i18n, PRO.limits.historyDays);
    const agencyHistory = historyLabel(i18n, AGENCY.limits.historyDays);
    const { seats } = AGENCY;
    const { sites } = AGENCY.limits;

    const ticks: Record<StepId, ReactNode> = {
        agenturen: (
            <>
                <Tick>
                    <Trans>
                        Bis zu {sites} Websites und {seats} Plätze im Team im Plan {AGENCY.name}
                    </Trans>
                </Tick>
                <Tick>
                    <Trans>Im Plan Agency tragen Berichte Name und Logo deiner Organisation, und du gibst sie per Freigabe-Link an Kunden weiter.</Trans>
                    <PaidPlansNote />
                </Tick>
            </>
        ),
        beobachtungen: (
            <>
                <Tick>
                    <Trans>Cookie-Banner vor und nach der Auswahl, Impressum und Datenschutzerklärung</Trans>
                </Tick>
                <Tick>
                    <Trans>Barrierefreiheit, Shop-Pflichten, Sitemap und weitere Technik</Trans>
                </Tick>
                <Tick>
                    <Trans>Schweregrad hoch, mittel oder niedrig, mit der Grundlage dazu</Trans>
                </Tick>
            </>
        ),
        verlauf: (
            <>
                <Tick>
                    <Trans>Neu, behoben und unverändert je Lauf</Trans>
                </Tick>
                <Tick>
                    <Trans>Läufe, bei denen sich das Regelwerk geändert hat, sind gekennzeichnet</Trans>
                </Tick>
                <Tick>
                    <Trans>
                        Verlauf bis zu {proHistory} in {PRO.name}, bis zu {agencyHistory} in {AGENCY.name}
                    </Trans>
                    <PaidPlansNote />
                </Tick>
            </>
        ),
    };

    return (
        <PageSheet aria-labelledby="features-h" id="features">
            <SheetHead
                dim={<Trans>bis zum Bericht für den Kunden.</Trans>}
                id="features-h"
                intro={<Trans>Alles an einem Ort, mit Verlauf und Grundlage.</Trans>}
                tag={<Trans>Funktionen</Trans>}
                title={<Trans>Von der ersten Beobachtung</Trans>}
            />

            <div className="border-t min-[900px]:grid min-[900px]:grid-cols-[minmax(0,4fr)_minmax(0,7fr)]">
                <FeatureIndex />
                <div>
                    {STEPS.map((step) => (
                        <article className="scroll-mt-20 border-b last:border-b-0" id={step.id} key={step.id}>
                            <div className={cn(PAD, "grid gap-4 pt-10 min-[900px]:sr-only")}>
                                <h3 className="font-display text-[1.75rem] leading-[1.14] font-medium tracking-[-0.028em] text-balance">
                                    {step.title}
                                    <span className="text-dim block">{step.dim}</span>
                                </h3>
                                <p className="text-muted-foreground max-w-md min-[900px]:hidden">{step.text}</p>
                            </div>
                            <Photo className="mt-8 overflow-clip px-4 py-10 min-[900px]:mt-0 min-[900px]:px-14 min-[900px]:py-16" tone={step.tone}>
                                <div className="feature-drift mx-auto max-w-160">{step.art}</div>
                            </Photo>
                            <div className={cn(PAD, "grid items-start gap-5 py-8 min-[900px]:grid-cols-[1fr_auto] min-[900px]:gap-10")}>
                                <Ticks className="feature-ticks">{ticks[step.id]}</Ticks>
                                {step.link}
                            </div>
                        </article>
                    ))}
                </div>
            </div>
        </PageSheet>
    );
};
