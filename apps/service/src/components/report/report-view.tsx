import { msg } from "@lingui/core/macro";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { flushSync } from "react-dom";

import { StepNumber } from "~/components/app/marks";
import { ScrollRow } from "~/components/app/scroll-row";
import { Button } from "~/components/ui/button";
import { findingElementId } from "~/lib/finding-id";
import { LEGAL_AREA_LABEL } from "~/lib/legal-area-label";
import { lastSeenOn, loggedInPagesRead, reportLabel } from "~/lib/intl/messages";
import { SEVERITY, severityWord } from "~/lib/severity-word";
import { formatWhen } from "~/lib/site-row";
import { cn } from "~/lib/utils";
import { isBehindLogin, anchorOf } from "../../../lunora/lib/findings";
import type { ManualSummary } from "../../../lunora/lib/manual-checks";
import type { Branding } from "../../../lunora/lib/logo";
import type { ReportFinding, ReportView as Report } from "../../../lunora/lib/report";
import { carriedAtOf } from "../../../lunora/lib/report";
import { ReportBrand } from "./report-brand";
import { AiRelated, AreaNotes, day, FindingContent, groupLabel, LeftOutNote, NotApplicableNote, NotTestedNote, OwnerLegalPagesNote, ReportFooter } from "./report-parts";
import { ConsentStatesSection } from "./consent-states-section";
import { ManualSection } from "./manual-section";
import { PolicyGapsSection } from "./policy-gaps-section";
import { ServicesSection } from "./services-section";

type Level = keyof typeof SEVERITY;

const LEVELS = ["high", "medium", "low"] as const;

const CHIP = "inline-flex items-center gap-1.5 px-2 py-1.5 font-mono text-[0.65rem] leading-none font-semibold tracking-[0.1em] whitespace-nowrap uppercase";
const CHIP_TONE: Record<Level, string> = {
    high: "bg-foreground text-background",
    low: "bg-tint text-muted-foreground",
    medium: "border border-foreground",
};
/** A link of the contents: a boxed link while the rail sits above the report, a ruled row once it sits beside it. */
const NAV_LINK =
    "text-body-sm flex min-h-11 items-center justify-between gap-3 border px-3 whitespace-nowrap underline-offset-[0.2em] hover:underline @min-[56rem]:border-0 @min-[56rem]:border-t @min-[56rem]:px-0 @min-[56rem]:whitespace-normal";
/** A count of the board. The label and the figure share a line until the board is wide, so the findings start on the first screen. */
const FIGURE =
    "flex h-full w-full flex-wrap items-center justify-between gap-2 border p-3 text-left @min-[56rem]:flex-col @min-[56rem]:items-start @min-[56rem]:gap-6 @min-[56rem]:p-5 print:break-inside-avoid";
const FIGURE_NUMBER = "text-[1.5rem] leading-none font-medium tracking-[-0.04em] tabular-nums @min-[56rem]:text-[2.5rem]";
const LABEL = "font-mono text-[0.65rem] font-semibold tracking-[0.1em] text-muted-foreground uppercase";
/** The edge of a finding card says how serious it is before the chip is read. */
const EDGE: Record<Level, string> = {
    high: "border-l-foreground",
    low: "border-l-[var(--color-rule)]",
    medium: "border-l-[var(--color-edge)]",
};

const isLevel = (value: string): value is Level => Object.hasOwn(SEVERITY, value);

/** How many rows of a section are findings: an observation that is fine is shown and not counted. */
const toFix = (findings: ReadonlyArray<{ severity: string }>): number => findings.filter((finding) => isLevel(finding.severity)).length;

/**
 * One stored run as a board: a rail with the contents, then the figures (each severity is also the filter for it), the engine's
 * action list and the findings as cards. Observation, basis and recommendation per finding; what could not be tested is stated, never left
 * out. The labels follow the active language; the finding texts (title, observation, recommendation, reasons) are the engine's own
 * German and are shown as stored. The rail sits beside the content when the space the board is given is wide enough, and above it
 * otherwise. While a filter is on, a line that stays in view says so. Printed, the rail keeps the site's name and date and drops the
 * controls, and a filter never takes a finding out of the printout (the PDF is the browser's "save as PDF").
 */
export const ReportView = ({
    branding,
    heading: Heading = "h2",
    manual,
    report,
    settingsHref,
    shotUrl,
    siteName,
    triage,
}: {
    /** The agency's name and logo (Agency plan); without it the report keeps its plain header and footer. */
    branding?: Branding | null;
    /** The level of the site's name: `h1` on a page that has no heading of its own (a share link). */
    heading?: "h1" | "h2";
    /** What was tested by hand (the guided manual tests), shown apart from the findings and never counted with them. */
    manual?: ManualSummary;
    report: Report;
    /** Where the site's login details are changed; with it, a login that could not be made links there. Left out on a page the reader has no settings for (a share link). */
    settingsHref?: string;
    /**
     * Where the picture of an element is read, from its id: only a page that may read them passes it (the run's page for a member, the share link's page for
     * its run). Without it no picture is shown, whatever the report names: the client's view, the free check and the example report pass none.
     */
    shotUrl?: ((id: string) => string) | undefined;
    siteName: string;
    triage?: (finding: ReportFinding, anchor: string) => ReactNode;
}): ReactNode => {
    const { i18n } = useLingui();
    const [only, setOnly] = useState<Level>();
    const figures = useRef<HTMLUListElement>(null);
    const date = (value: string): string => day(value, (when) => i18n.date(when, { dateStyle: "medium", timeZone: "Europe/Berlin" }));
    const scannedOn = date(report.scannedOn);
    const rulesAsOf = report.rulesAsOf ? date(report.rulesAsOf) : undefined;
    const legalAreaName = report.legalArea === undefined ? undefined : i18n._(LEGAL_AREA_LABEL[report.legalArea]);
    const { counts } = report;
    const byId = new Map(report.findings.map((finding) => [finding.id, finding]));
    // A step names findings by id; one whose findings this report does not hold is left out rather than shown with dead links.
    const steps = report.steps.map((step) => ({ ...step, found: step.findingIds.flatMap((id) => byId.get(id) ?? []) })).filter((step) => step.found.length > 0);
    const shown = (finding: ReportFinding): boolean => only === undefined || finding.severity === only;
    const label = (group: string): string => groupLabel(i18n, group);
    // The group on AI assistants shows what it looked at even when nothing needs a fix: its "fine" rows join its findings, and the section exists for them alone.
    const sections = (report.fineAi.length === 0 ? report.groups : report.groups.some((entry) => entry.group === "ai") ? report.groups.map((entry) => (entry.group === "ai" ? { ...entry, findings: [...entry.findings, ...report.fineAi] } : entry)) : [...report.groups, { findings: report.fineAi, group: "ai" }]);
    const chip = (level: Level, extra?: string): ReactNode => <span className={cn(CHIP, CHIP_TONE[level], extra)}>{severityWord(i18n, level)}</span>;
    // A link to something the filter hides shows everything again, before the browser looks for the target.
    const showTarget = (event: MouseEvent<HTMLElement>): void => {
        const link = event.target instanceof Element ? event.target.closest('a[href^="#"]') : null;

        if (only !== undefined && link && document.getElementById(link.getAttribute("href")?.slice(1) ?? "")?.checkVisibility() === false) {
            flushSync(() => setOnly(undefined));
        }
    };
    // Where a linked section or finding comes to rest: below the line about the filter while that is there.
    const landing = only === undefined ? "scroll-mt-3" : "scroll-mt-24";
    const showAll = (): void => {
        // The button leaves with the line it is in; the figure that was pressed takes the focus.
        figures.current?.querySelector<HTMLElement>("[aria-pressed=true]")?.focus({ preventScroll: true });
        setOnly(undefined);
    };

    return (
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- it only listens to the links inside, which a key press clicks too
        <div className="@container" onClickCapture={showTarget}>
            <div className="grid items-start gap-3 @min-[56rem]:grid-cols-[17.5rem_minmax(0,1fr)] print:block">
                <aside className="bg-card grid gap-x-5 gap-y-4 border p-5 @min-[40rem]:grid-cols-[minmax(0,1fr)_auto] @min-[56rem]:sticky @min-[56rem]:top-20 @min-[56rem]:grid-cols-1 print:mb-6 print:block print:border-0 print:p-0">
                    <div className="grid min-w-0 content-start gap-3">
                        <ReportBrand branding={branding} logoAlt={i18n._(msg`Logo`)} />
                        <span className={LABEL}>
                            <Trans>Prüfbericht</Trans>
                        </span>
                        <Heading className="font-display text-[1.5rem] leading-tight font-medium tracking-[-0.02em] [overflow-wrap:anywhere]">
                            {siteName}
                        </Heading>
                        <p className="text-body-sm text-muted-foreground">
                            {rulesAsOf ? (
                                <Trans>
                                    Geprüft am {scannedOn}. <Plural one="# Seite gelesen" other="# Seiten gelesen" value={report.pagesChecked} />. Regelwerk
                                    Version {report.rulesVersion}, Stand {rulesAsOf}.
                                </Trans>
                            ) : (
                                <Trans>
                                    Geprüft am {scannedOn}. <Plural one="# Seite gelesen" other="# Seiten gelesen" value={report.pagesChecked} />. Regelwerk
                                    Version {report.rulesVersion}.
                                </Trans>
                            )}
                        </p>
                        {legalAreaName === undefined ? undefined : (
                            <p className="text-body-sm text-muted-foreground">
                                <Trans>Rechtsraum: {legalAreaName}</Trans>
                            </p>
                        )}
                        <AreaNotes report={report} />
                        {report.loggedInPages.length > 0 ? (
                            <p className="text-body-sm text-muted-foreground [overflow-wrap:anywhere]">
                                {loggedInPagesRead(i18n, report.loggedInPages.join(", "))}
                            </p>
                        ) : undefined}
                    </div>
                    {/* The label is long in German and the rail is narrow: the button grows to a second line instead of leaving the card. */}
                    <Button
                        className="h-auto min-h-12 place-self-start py-3 text-center leading-snug whitespace-normal @min-[56rem]:w-full print:hidden"
                        onClick={() => globalThis.print()}
                        variant="outline"
                    >
                        <Trans>Drucken oder als PDF speichern</Trans>
                    </Button>
                    <nav aria-label={i18n._(msg`Inhalt des Berichts`)} className="col-span-full min-w-0 print:hidden">
                        <ScrollRow current={undefined}>
                            <ul className="flex gap-2 @min-[40rem]:flex-wrap @min-[56rem]:grid @min-[56rem]:w-full @min-[56rem]:gap-0">
                                {sections.map(({ findings, group }) => (
                                    <li key={group}>
                                        <a className={NAV_LINK} href={`#group-${group}`}>
                                            {label(group)}
                                            <span className="text-muted-foreground tabular-nums">{toFix(findings)}</span>
                                        </a>
                                    </li>
                                ))}
                                {report.notTested.length > 0 ? (
                                    <li>
                                        <a className={NAV_LINK} href="#nt-h">
                                            <Trans>Teilweise geprüft</Trans>
                                            <span className="text-muted-foreground tabular-nums">{report.notTested.length}</span>
                                        </a>
                                    </li>
                                ) : undefined}
                                {report.services === undefined ? undefined : (
                                    <li>
                                        <a className={NAV_LINK} href="#services">
                                            <Trans>Aufgerufene Dienste</Trans>
                                        </a>
                                    </li>
                                )}
                            </ul>
                        </ScrollRow>
                    </nav>
                </aside>
                <article aria-label={reportLabel(i18n, siteName)} className="flex min-w-0 flex-col gap-3 print:grid print:gap-4 [&_p]:max-w-[75ch]">
                    <div className="grid gap-2">
                        <span className={cn(LABEL, "print:hidden")} id="filter-h">
                            <Trans>Nach Schweregrad filtern</Trans>
                        </span>
                        <ul aria-labelledby="filter-h" className="grid grid-cols-2 gap-2 @min-[40rem]:grid-cols-4 @min-[56rem]:gap-3 print:grid-cols-4" ref={figures}>
                            {LEVELS.map((level) => {
                                const lead = level === "high" && counts.high > 0;

                                return (
                                    <li key={level}>
                                        <button
                                            aria-pressed={only === level}
                                            className={cn(
                                                FIGURE,
                                                "enabled:cursor-pointer",
                                                lead
                                                    ? "border-foreground bg-foreground text-background enabled:hover:bg-foreground/85"
                                                    : "bg-card enabled:hover:border-foreground",
                                                only === level && "ring-foreground ring-2 ring-offset-2 print:ring-0",
                                            )}
                                            disabled={counts[level] === 0}
                                            onClick={() => setOnly(only === level ? undefined : level)}
                                            type="button"
                                        >
                                            {chip(level, lead ? "bg-background text-foreground" : undefined)}
                                            <strong className={FIGURE_NUMBER}>{counts[level]}</strong>
                                        </button>
                                    </li>
                                );
                            })}
                            {counts.ok === undefined ? undefined : (
                                <li>
                                    <div className={cn(FIGURE, "bg-card")}>
                                        <span className={cn(CHIP, "border-foreground border border-dashed")}>
                                            <Trans>In Ordnung</Trans>
                                        </span>
                                        <strong className={FIGURE_NUMBER}>{counts.ok}</strong>
                                    </div>
                                </li>
                            )}
                        </ul>
                    </div>
                    {only === undefined ? undefined : (
                        <div className="below-header bg-card border-foreground z-10 flex items-center justify-between gap-x-4 border px-5 py-3 print:hidden">
                            <p className="text-body-sm">
                                <Trans>
                                    Nur Schweregrad „{severityWord(i18n, only)}“: {report.findings.filter(shown).length} von {toFix(report.findings)}
                                </Trans>
                            </p>
                            <Button className="shrink-0" onClick={showAll} size="sm" variant="outline">
                                <Trans>Alle zeigen</Trans>
                            </Button>
                        </div>
                    )}
                    {steps.length > 0 ? (
                        <section aria-labelledby="steps-h" className="bg-card grid gap-2 border p-5 print:break-inside-avoid">
                            <h2 className={LABEL} id="steps-h">
                                <Trans>Zuerst angehen</Trans>
                            </h2>
                            <ol className="grid">
                                {steps.map((step, index) => (
                                    <li
                                        className="grid grid-cols-[1.75rem_minmax(0,1fr)] items-start gap-x-4 gap-y-1 border-t py-3 first:mt-2 @min-[40rem]:grid-cols-[1.75rem_minmax(0,1fr)_auto]"
                                        key={step.key}
                                    >
                                        <StepNumber>{index + 1}</StepNumber>
                                        <div className="grid gap-1">
                                            <h3 className="font-semibold">{step.title}</h3>
                                            <p className="text-body-sm text-muted-foreground">{step.text}</p>
                                        </div>
                                        <p className="text-caption col-start-2 flex flex-wrap gap-x-3 gap-y-1 font-mono font-bold @min-[40rem]:col-start-3 @min-[40rem]:row-start-1 @min-[40rem]:justify-end">
                                            {step.found.map((finding) => (
                                                <a
                                                    className="inline-flex min-h-8 min-w-8 items-center underline @min-[40rem]:justify-end underline-offset-[0.2em]"
                                                    href={`#${findingElementId(anchorOf(finding))}`}
                                                    key={finding.id}
                                                >
                                                    {finding.id}
                                                </a>
                                            ))}
                                        </p>
                                    </li>
                                ))}
                            </ol>
                        </section>
                    ) : undefined}
                    <NotTestedNote report={report} settingsHref={settingsHref} />
                    <OwnerLegalPagesNote ownerLegalPages={report.ownerLegalPages} />
                    <LeftOutNote report={report} />
                    {manual ? <ManualSection summary={manual} /> : undefined}
                    {report.findings.length === 0 ? (
                        <p>
                            <Trans>Keine Beobachtungen in dem, was geprüft wurde.</Trans>
                        </p>
                    ) : undefined}
                    {sections.map(({ findings, group }) => {
                        const visible = findings.filter((finding) => shown(finding));

                        return (
                            // A filtered-out group stays in the printout: the filter is for the screen.
                            <section
                                aria-label={label(group)}
                                className={cn("grid gap-3", landing, visible.length === 0 && "hidden print:grid")}
                                id={`group-${group}`}
                                key={group}
                            >
                                <h2 className="font-display mt-4 flex items-baseline gap-3 text-[1.375rem] leading-tight font-medium tracking-[-0.02em]">
                                    {label(group)}
                                    <small className="text-body-sm text-muted-foreground font-sans font-normal tracking-normal">
                                        <Plural one="# Befund" other="# Befunde" value={toFix(findings)} />
                                    </small>
                                </h2>
                                {group === "ai" ? <AiRelated groups={new Set(report.groups.map((entry) => entry.group))} /> : undefined}
                                <ol className="grid gap-3">
                                    {findings.map((finding) => {
                                        const anchor = anchorOf(finding);
                                        const level = isLevel(finding.severity) ? finding.severity : undefined;
                                        const notes = [
                                            finding.needsLegalReview ? (
                                                <>
                                                    <span aria-hidden="true" className="text-tick font-bold">
                                                        §
                                                    </span>{" "}
                                                    <Trans>rechtlich prüfen lassen</Trans>
                                                </>
                                            ) : undefined,
                                            isBehindLogin(finding.ruleId) ? <Trans>hinter dem Login</Trans> : undefined,
                                            carriedAtOf(finding) === undefined ? undefined : lastSeenOn(i18n, formatWhen(carriedAtOf(finding) ?? 0, i18n)),
                                        ].filter((note) => note !== undefined);

                                        return (
                                            <li
                                                className={cn(
                                                    "bg-card border border-l-[3px] print:break-inside-avoid",
                                                    landing,
                                                    level === undefined ? "border-l-[var(--color-rule)]" : EDGE[level],
                                                    !shown(finding) && "hidden print:block",
                                                )}
                                                id={findingElementId(anchor)}
                                                key={anchor}
                                            >
                                                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-5 py-4">
                                                    <span className="text-caption font-mono font-bold">{finding.id}</span>
                                                    <h3 className="min-w-0 flex-1 basis-60 font-semibold [overflow-wrap:anywhere]">{finding.title}</h3>
                                                    {level === undefined ? undefined : chip(level)}
                                                    {triage && level !== undefined ? <div className="basis-full print:hidden">{triage(finding, anchor)}</div> : undefined}
                                                </div>
                                                <div className="grid gap-3 px-5 py-4">
                                                    <FindingContent finding={finding} shotUrl={shotUrl} />
                                                </div>
                                                {notes.length === 0 ? undefined : (
                                                    <ul className="text-caption text-muted-foreground flex flex-wrap gap-x-5 gap-y-1 border-t px-5 py-3">
                                                        {notes.map((note, index) => (
                                                            <li key={index}>{note}</li>
                                                        ))}
                                                    </ul>
                                                )}
                                            </li>
                                        );
                                    })}
                                </ol>
                            </section>
                        );
                    })}
                    {report.services === undefined ? undefined : (
                        <div className="grid scroll-mt-3 gap-4" id="services">
                            <ServicesSection services={report.services} />
                            <PolicyGapsSection measured={report.services.measured} policyServices={report.policyServices} services={report.services} />
                        </div>
                    )}
                    <ConsentStatesSection states={report.consentStates} />
                    <NotApplicableNote count={report.notApplicable} />
                    <ReportFooter branding={branding} />
                </article>
            </div>
        </div>
    );
};
