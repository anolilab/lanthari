import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { BellIcon, HistoryIcon, SearchIcon } from "lucide-react";
import type { ReactNode } from "react";

import { PageLink } from "~/components/pages/page-link";
import { Lantern } from "~/components/app/marks";
import { useAgentAccess } from "~/hooks/use-agent-access";
import { usePaidPlansOnSale } from "~/hooks/use-paid-plans";
import { agentPath } from "~/lib/agents/entries";
import { toBlogLocale } from "~/lib/blog/posts";
import { ruleCount } from "~/lib/intl/messages";
import { TOTAL_RULES } from "~/lib/rule-counts";
import { cn } from "~/lib/utils";

import { CheckForm } from "./check-form";
import { CHECK_GROUPS } from "./check-groups";
import { PAD, Photo, PageSheet, Win, WinBar } from "./page-sheet";
import { Counts } from "./severity-counts";

const SHOT_ROWS = [
    { addr: "bergmann-raeder.example", counts: { hoch: 2, mittel: 6, niedrig: 3 }, name: "Bergmann Fahrräder (Shop)", status: "neu" },
    { addr: "weingut-reichl.example", counts: { hoch: 1, mittel: 2, niedrig: 1 }, name: "Weingut Reichl (Shop)", status: "teilweise" },
    { addr: "praxis-hartmann.example", counts: { hoch: 1, mittel: 3, niedrig: 5 }, name: "Praxis Dr. Hartmann", status: "aktiv" },
] as const;

const STATS = [
    ["9", msg`Websites`],
    ["7", msg`mit neuen Beobachtungen`],
    ["1", msg`Lauf teilweise geprüft`],
    ["1", msg`Website pausiert`],
] as const;

const chip = "inline-flex w-fit items-center border px-2 py-0.5 text-label leading-snug font-medium whitespace-nowrap";

/** An HTML excerpt of the overview, so it stays readable and translatable. The numbers are made up, as the footer says. */
const OverviewMock = (): ReactNode => {
    const { i18n, t } = useLingui();

    return (
        <Win className="mx-auto max-w-250 text-start">
            <figcaption className="sr-only">{t`Ausschnitt der Übersicht einer Organisation mit drei Websites`}</figcaption>
            <WinBar>
                <Lantern />
                <strong className="font-semibold">Studio Nordlicht</strong>
                <span className="text-muted-foreground">
                    <Trans>Übersicht</Trans>
                </span>
            </WinBar>
            <div className="grid gap-4 p-4 min-[720px]:grid-cols-[4fr_8fr]">
                <div className="bg-surface-inverse text-on-surface-inverse p-5">
                    <p className="font-figure text-[clamp(3.5rem,2.5rem+4vw,5rem)] leading-[0.95] font-medium tracking-[-0.045em]">12</p>
                    <p className="text-text-on-inverse-secondary mt-3">
                        <Trans>neue Beobachtungen diese Woche, 9 behoben</Trans>
                    </p>
                </div>
                <dl className="bg-border m-0 grid grid-cols-2 gap-px border">
                    {STATS.map(([value, label]) => (
                        <div className="bg-card flex flex-col-reverse justify-end gap-1 px-5 py-3.5" key={value + label.id}>
                            <dt className="text-caption text-muted-foreground leading-snug font-normal">{i18n._(label)}</dt>
                            <dd className="font-figure m-0 text-[1.75rem] leading-none font-medium tabular-nums">{value}</dd>
                        </div>
                    ))}
                </dl>
            </div>
            <ul>
                {SHOT_ROWS.map((row) => (
                    <li
                        className="grid items-center gap-x-4 gap-y-1 border-t px-4 py-3 min-[720px]:grid-cols-[5fr_3fr_4fr] [&>:last-child]:min-[720px]:justify-self-end"
                        key={row.name}
                    >
                        <div>
                            <div className="font-semibold">{row.name}</div>
                            <div className="text-caption text-muted-foreground font-mono break-words">{row.addr}</div>
                        </div>
                        <Counts {...row.counts} />
                        {row.status === "neu" ? (
                            <span className="border-foreground text-label inline-block w-fit border px-1.5 leading-normal font-semibold whitespace-nowrap">
                                <Trans>3 neu</Trans>
                            </span>
                        ) : undefined}
                        {row.status === "teilweise" ? (
                            <span className={cn(chip, "border-foreground border-dashed")}>
                                <Trans>teilweise geprüft</Trans>
                            </span>
                        ) : undefined}
                        {row.status === "aktiv" ? (
                            <span className={chip}>
                                <Trans>aktiv</Trans>
                            </span>
                        ) : undefined}
                    </li>
                ))}
            </ul>
        </Win>
    );
};

/** The step with `agents` links to the agent page, while the MCP server is on. */
const STEPS = [
    { body: msg`Gib eine Adresse ein und lies den Bericht. Dafür brauchst du kein Konto.`, icon: SearchIcon, title: msg`Prüfen` },
    {
        body: msg`Mit Konto und bestätigter Domain prüft Lanthari regelmäßig und vergleicht jeden Lauf mit dem davor.`,
        icon: HistoryIcon,
        title: msg`Beobachten`,
    },
    {
        agents: true,
        body: msg`Im Verlauf siehst du, was neu ist und was behoben wurde. In Free kommt nach jeder regelmäßigen Prüfung eine Mail mit den Zahlen, in Pro und Agency eine Mail, sobald etwas Neues auffällt.`,
        bodyLater: msg`Im Verlauf siehst du, was neu ist und was behoben wurde. In Free kommt nach jeder regelmäßigen Prüfung eine Mail mit den Zahlen. Alarme, die jede neue Beobachtung nennen, gehören zu Pro und Agency, die später kommen.`,
        icon: BellIcon,
        title: msg`Benachrichtigt werden`,
    },
] as const;

export const Hero = (): ReactNode => {
    const { i18n } = useLingui();
    const rules = ruleCount(i18n, TOTAL_RULES);
    // The agent page exists only while the MCP server is on: so do the links to it.
    const agents = useAgentAccess().enabled;
    const paidPlans = usePaidPlansOnSale();
    const agentHref = agentPath(toBlogLocale(i18n.locale));

    return (
        <PageSheet aria-labelledby="hero-h" id="check">
            <div className={cn(PAD, "grid justify-items-center gap-6 pt-16 pb-12 text-center min-[900px]:pt-20")}>
                <p className="text-caption text-muted-foreground bg-card border px-3 py-1.5">
                    <Trans>Für Entwickler und kleine Agenturen</Trans>
                </p>
                <h1
                    className="font-display max-w-[24ch] text-[clamp(2.25rem,1.1rem+4.6vw,4.25rem)] leading-[1.04] font-medium tracking-[-0.04em] text-balance"
                    id="hero-h"
                >
                    <Trans>
                        Der Website-Check für deine Pipeline
                        <br className="hidden min-[900px]:inline" /> und deinen Coding-Agenten.
                    </Trans>
                </h1>
                <p className="text-muted-foreground max-w-xl text-[1.0625rem] leading-[1.6]">
                    {paidPlans ? (
                        <Trans>
                            Lanthari prüft Cookie-Banner, Impressum, Datenschutzerklärung, Barrierefreiheit, Shop-Pflichten und Technik deiner Website. Deine
                            Pipeline startet den Check über die API (in Pro und Agency), dein Coding-Agent liest die Beobachtungen über MCP oder die API als Arbeitsauftrag, und der Verlauf zeigt, was sich
                            seit dem letzten Lauf geändert hat.
                        </Trans>
                    ) : (
                        <Trans>
                            Lanthari prüft Cookie-Banner, Impressum, Datenschutzerklärung, Barrierefreiheit, Shop-Pflichten und Technik deiner Website. Dein
                            Coding-Agent liest die Beobachtungen über MCP als Arbeitsauftrag, und der Verlauf zeigt, was sich seit dem letzten Lauf geändert hat.
                            Die API für deine Pipeline gehört zu Pro: Du kannst Pro 14 Tage kostenlos testen, buchen lässt es sich später.
                        </Trans>
                    )}
                </p>
                <CheckForm className="mt-4" />
                <div className="flex flex-wrap justify-center gap-x-6 gap-y-2">
                    <PageLink className="text-body-sm flex items-center underline decoration-[max(1px,0.08em)] underline-offset-[0.2em] pointer-coarse:min-h-11" hash="rules-per-law" page="home">
                        <Trans>Wie viele Regeln je Gesetz?</Trans>
                    </PageLink>
                    {agents ? (
                        <a className="text-body-sm flex items-center underline decoration-[max(1px,0.08em)] underline-offset-[0.2em] pointer-coarse:min-h-11" href={agentHref}>
                            <Trans>KI-Agenten anbinden</Trans>
                        </a>
                    ) : undefined}
                </div>
            </div>

            <Photo className="px-4 py-10 min-[900px]:px-16 min-[900px]:py-14">
                <OverviewMock />
            </Photo>

            <ol className="grid border-t min-[900px]:grid-cols-3">
                {STEPS.map((step) => (
                    <li
                        className={cn(PAD, "grid content-start gap-2 py-8 not-first:border-t min-[900px]:not-first:border-t-0 min-[900px]:not-first:border-l")}
                        key={step.title.id}
                    >
                        <step.icon aria-hidden="true" className="mb-3 size-5" />
                        <h2 className="font-title text-title font-semibold">{i18n._(step.title)}</h2>
                        <p className="text-body-sm text-muted-foreground max-w-88">{i18n._("bodyLater" in step && !paidPlans ? step.bodyLater : step.body)}</p>
                        {"agents" in step && agents ? (
                            <a className="text-body-sm flex w-fit items-center underline decoration-[max(1px,0.08em)] underline-offset-[0.2em] pointer-coarse:min-h-11" href={agentHref}>
                                <Trans>So verbindest du deinen Agenten.</Trans>
                            </a>
                        ) : undefined}
                    </li>
                ))}
            </ol>

            <div className="border-t">
                <h2 className="text-caption text-muted-foreground px-6 pt-5 text-center font-normal">
                    <Trans>Geprüft werden fünf Gruppen, zusammen {rules}</Trans>
                </h2>
                <ul className="mt-4 grid grid-cols-2 border-t min-[900px]:grid-cols-5 [&>li:last-child]:col-span-2 min-[900px]:[&>li:last-child]:col-span-1">
                    {CHECK_GROUPS.map((group) => (
                        <li className="not-first:border-s [&:nth-child(3)]:max-[899px]:border-s-0" key={group.id}>
                            <a
                                className="text-body-sm hover:bg-background flex min-h-16 items-center justify-center gap-2.5 px-4 font-medium"
                                href={`#group-${group.id}`}
                            >
                                <group.icon aria-hidden="true" className="size-4.5" />
                                <span>{i18n._(group.title)}</span>
                            </a>
                        </li>
                    ))}
                </ul>
            </div>
        </PageSheet>
    );
};
