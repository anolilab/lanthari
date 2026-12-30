import { msg } from "@lingui/core/macro";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { I18n } from "@lingui/core";
import type { ReactNode } from "react";

import { LEGAL_AREA_LABEL } from "~/lib/legal-area-label";
import { madeWith } from "~/lib/intl/messages";
import { ranOwnRules } from "~/lib/own-rules";
import { Badge } from "~/components/ui/badge";
import { FindingLocations } from "./finding-locations";
import { PrintableDisclosure } from "./printable-disclosure";
import type { Branding } from "../../../lunora/lib/logo";
import type { ReportFinding, ReportView as Report } from "../../../lunora/lib/report";

const GROUP_LABEL = {
    a11y: msg`Barrierefreiheit`,
    accessibility: msg`Barrierefreiheit`,
    ai: msg`KI-Assistenten`,
    consent: msg`Einwilligung und Cookies`,
    "legal-pages": msg`Rechtliche Seiten`,
    performance: msg`Ladezeit`,
    seo: msg`Suche und Vorschau`,
    shop: msg`Onlineshop`,
    technical: msg`Technik und Sicherheit`,
} as const;

/** The name of a finding group in the active language; a group the page does not know is shown as the engine names it. */
export const groupLabel = (i18n: I18n, group: string): string =>
    Object.hasOwn(GROUP_LABEL, group) ? i18n._(GROUP_LABEL[group as keyof typeof GROUP_LABEL]) : group;

/**
 * What the group on AI assistants points to and does not repeat: the sitemap, structured data and titles are judged in "Suche und Vorschau", the names of buttons and links in
 * "Barrierefreiheit". A group that has a finding in this report is linked, one that has none says so.
 */
export const AiRelated = ({ groups }: { groups: ReadonlySet<string> }): ReactNode => {
    const { i18n } = useLingui();
    const rows: ReadonlyArray<{ group: string; text: string }> = [
        { group: "seo", text: i18n._(msg`Sitemap, strukturierte Daten und Seitentitel prüft die Gruppe „Suche und Vorschau“.`) },
        { group: "accessibility", text: i18n._(msg`Namen von Schaltflächen und Links, die Assistenten und Screenreader lesen, prüft die Gruppe „Barrierefreiheit“.`) },
    ];

    return (
        <ul className="text-body-sm text-muted-foreground grid gap-1">
            {rows.map((row) => (
                <li key={row.group}>
                    {row.text}{" "}
                    {groups.has(row.group) ? (
                        <a className="underline underline-offset-[0.2em]" href={`#group-${row.group}`}>
                            {groupLabel(i18n, row.group)}
                        </a>
                    ) : (
                        i18n._(msg`In diesem Bericht hat sie keinen Befund.`)
                    )}
                </li>
            ))}
        </ul>
    );
};

/** The note when the owner named the imprint or privacy page for this report; a link or a path, shown as plain text. */
export const OwnerLegalPagesNote = ({ ownerLegalPages }: { ownerLegalPages: Report["ownerLegalPages"] | undefined }): ReactNode => {
    const { i18n } = useLingui();

    if (ownerLegalPages === undefined) {
        return undefined;
    }

    const entries: ReadonlyArray<{ kind: string; url: string }> = [
        ...(ownerLegalPages.imprint === undefined ? [] : [{ kind: i18n._(msg`Impressum`), url: ownerLegalPages.imprint }]),
        ...(ownerLegalPages.privacy === undefined ? [] : [{ kind: i18n._(msg`Datenschutzerklärung`), url: ownerLegalPages.privacy }]),
    ];

    if (entries.length === 0) {
        return undefined;
    }

    return (
        <p className="text-body-sm text-muted-foreground">
            <Trans>Für diesen Bericht wurden die Rechtsseiten auf die vom Betreiber genannten Adressen hin gelesen:</Trans>{" "}
            {entries.map((entry, index) => (
                <span key={entry.kind}>
                    {index > 0 ? "; " : ""}
                    {entry.kind} <span className="font-mono [overflow-wrap:anywhere]">{entry.url}</span>
                </span>
            ))}
            .
        </p>
    );
};

/** The reasons are paragraphs; the list shows each one's first sentence and the finding-level text stays in the JSON. */
const firstSentence = (text: string): string => {
    const end = text.search(/[.!?](\s|$)/);

    return end === -1 ? text : text.slice(0, end + 1);
};

/** An engine date (`JJJJ-MM-TT`) in the reader's format; anything else as it came. */
export const day = (value: string, format: (date: Date) => string): string =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) ? format(new Date(`${value}T12:00:00Z`)) : value;

/**
 * Observations whose text is mostly technical (the rule, a CSS selector, an HTML snippet): the title and the action lead,
 * the text itself waits under "Technische Details".
 */
const isTechnical = (finding: ReportFinding): boolean =>
    finding.ruleId.startsWith("a11y-violation") || finding.ruleId.startsWith("a11y-needs-review") || finding.ruleId.startsWith("a11y-best-practice");

/** What a finding says besides its title: the observation, what to do, the fix recipe and the legal basis. Rows of the parent's grid. */
export const FindingContent = ({ finding, shotUrl }: { finding: ReportFinding; shotUrl?: ((id: string) => string) | undefined }): ReactNode => {
    const technical = isTechnical(finding);
    const observation = (
        <p className={technical ? "text-body-sm text-muted-foreground [overflow-wrap:anywhere]" : undefined}>{finding.observation.replaceAll("`", "")}</p>
    );

    const fix = finding.fix ? (
        <div className="grid gap-2 border-l-2 pl-3">
            {finding.fix.requiresHumanReview ? (
                <p>
                    <Badge variant="default">
                        <Trans>Rechtliche Prüfung nötig</Trans>
                    </Badge>
                </p>
            ) : undefined}
            <p>{finding.fix.change.replaceAll("`", "")}</p>
            {finding.fix.examples.map((example) => (
                <figure className="grid gap-1" key={example.code}>
                    <pre className="bg-tint text-caption overflow-x-auto rounded-sm p-3 font-mono">
                        <code>{example.code}</code>
                    </pre>
                    {example.note ? <figcaption className="text-muted-foreground">{example.note.replaceAll("`", "")}</figcaption> : undefined}
                </figure>
            ))}
            <p>
                <strong>
                    <Trans>So prüfst du es:</Trans>
                </strong>{" "}
                {finding.fix.verify.replaceAll("`", "")}
            </p>
        </div>
    ) : undefined;

    return (
        <>
            {technical ? undefined : observation}
            {finding.recommendation ? (
                <p className="text-body-sm">
                    <strong>
                        <Trans>Was zu tun ist:</Trans>
                    </strong>{" "}
                    {finding.recommendation.replaceAll("`", "")}
                </p>
            ) : undefined}
            {technical ? (
                <PrintableDisclosure printHeading={<Trans>Technische Details</Trans>} summary={<Trans>Technische Details</Trans>} tone="muted">
                    {(isPrint) => (isPrint ? observation : <div className="mt-2">{observation}</div>)}
                </PrintableDisclosure>
            ) : undefined}
            <FindingLocations finding={finding} shotUrl={shotUrl} />
            {fix === undefined ? undefined : (
                // Collapsed by default: the observation leads, the work order is one click away. Text only, never markup from the report.
                <PrintableDisclosure className="group/fix" printHeading={<Trans>So beheben</Trans>} summary={<Trans>So beheben</Trans>}>
                    {() => <div className="mt-2">{fix}</div>}
                </PrintableDisclosure>
            )}
            {finding.basis?.length ? (
                <p className="text-body-sm text-muted-foreground">
                    <Trans>Grundlage:</Trans>{" "}
                    {finding.basis.map((entry, index) => (
                        <span key={`${entry.reference}|${entry.url ?? ""}`}>
                            {index > 0 ? "; " : ""}
                            {entry.url ? (
                                <a className="text-link underline underline-offset-[0.2em]" href={entry.url} rel="noreferrer noopener" target="_blank">
                                    {entry.reference}
                                </a>
                            ) : (
                                entry.reference
                            )}
                        </span>
                    ))}
                </p>
            ) : undefined}
        </>
    );
};

/** The warning that part of the check could not run: what was left out and why, so a missing observation is not read as "fine". */
export const NotTestedNote = ({ report, settingsHref }: { report: Report; settingsHref?: string | undefined }): ReactNode =>
    report.notTested.length > 0 ? (
        <section aria-labelledby="nt-h" className="border-foreground rounded-md border border-dashed p-4 print:break-inside-avoid">
            <h3 className="font-semibold" id="nt-h">
                <Trans>Teilweise geprüft</Trans>
            </h3>
            <p className="text-body-sm mt-1">
                <Plural
                    one="Eine Prüfung konnte nicht durchgeführt werden."
                    other="# Prüfungen konnten nicht durchgeführt werden."
                    value={report.notTested.length}
                />{" "}
                <Trans>
                    Die Beobachtungen unten gelten nur für das, was geprüft wurde. Eine fehlende Beobachtung heißt hier nicht, dass etwas in Ordnung ist.
                </Trans>
            </p>
            <ul className="text-body-sm text-muted-foreground mt-2 list-disc pl-5">
                {[...new Set(report.notTested.map((entry) => firstSentence(entry.reason)))].slice(0, 8).map((reason) => (
                    <li key={reason}>{reason}</li>
                ))}
            </ul>
            {settingsHref !== undefined && report.notTested.some((entry) => typeof entry.reasonCode === "string" && entry.reasonCode.startsWith("login-")) ? (
                <p className="text-body-sm mt-2 print:hidden">
                    <a className="text-link underline underline-offset-[0.2em]" href={settingsHref}>
                        <Trans>Zugangsdaten für den Bereich hinter dem Login prüfen</Trans>
                    </a>
                </p>
            ) : undefined}
        </section>
    ) : undefined;

/**
 * The rules a report of another country than Germany left out because their law does not bind it, by name and with the engine's reason.
 * A report without a legal area (a German site, or one stored before the engine wrote the area into it) shows nothing.
 */
export const LeftOutNote = ({ report }: { report: Report }): ReactNode => {
    const { i18n } = useLingui();

    if (report.legalArea === undefined || report.leftOut.length === 0) {
        return undefined;
    }

    const country = i18n._(LEGAL_AREA_LABEL[report.legalArea]);

    return (
        <section aria-labelledby="left-out-h" className="rounded-md border border-dashed p-4 print:break-inside-avoid">
            <h3 className="font-semibold" id="left-out-h">
                <Trans>Trifft im Rechtsraum {country} nicht zu</Trans>
            </h3>
            {report.leftOutReason === undefined ? undefined : <p className="text-body-sm mt-1">{report.leftOutReason}</p>}
            <ul className="text-body-sm text-muted-foreground mt-2 list-disc pl-5 @min-[40rem]:columns-2">
                {report.leftOut.map((entry) => (
                    <li key={entry.ruleId}>{entry.title}</li>
                ))}
            </ul>
        </section>
    );
};

/**
 * What a report says about the law of the country it was made for, beyond the name of the area: the notes on accessibility under the BaFG and the BehiG,
 * on cookies under the FMG, and the owner's statement that a Swiss site is offered in the EU. Each shows only when that country's own rules ran in the
 * check and the report has findings of the group it is about.
 */
export const AreaNotes = ({ report }: { report: Report }): ReactNode => {
    const has = (group: string): boolean => report.groups.some((entry) => entry.group === group);

    return (
        <>
            {ranOwnRules(report, "at") && has("accessibility") ? (
                <p className="text-body-sm text-muted-foreground">
                    <Trans>
                        Die Prüfungen zur Barrierefreiheit laufen als Beobachtungen zu den vier Grundsätzen wahrnehmbar, bedienbar, verständlich und
                        robust, die Anlage 1 des BaFG für Websites nennt. Das BaFG nennt dafür keine technische Norm wie WCAG. Nach § 5 BaFG gilt die Erfüllung der Anforderungen als vermutet, wenn harmonisierte Normen eingehalten werden. Ein Ergebnis sagt nicht,
                        ob eine Anforderung des BaFG erfüllt ist.
                    </Trans>
                </p>
            ) : undefined}
            {ranOwnRules(report, "ch") && has("accessibility") ? (
                <p className="text-body-sm text-muted-foreground">
                    <Trans>
                        Die Prüfungen zur Barrierefreiheit laufen als Beobachtungen ohne rechtliche Schwere. Art. 6 BehiG nennt Private, die
                        Dienstleistungen öffentlich anbieten, und sagt, dass sie Behinderte nicht auf Grund ihrer Behinderung diskriminieren dürfen. Der
                        Artikel nennt keine technische Norm wie WCAG. Die Schwere eines Ergebnisses ist die Einstufung dieser Prüfung und sagt nicht, ob
                        eine Anforderung des BehiG erfüllt ist.
                    </Trans>
                </p>
            ) : undefined}
            {ranOwnRules(report, "ch") && has("consent") ? (
                <p className="text-body-sm text-muted-foreground">
                    <Trans>
                        Die Beobachtungen zu Cookies und ähnlichen Technologien betreffen die Information über die Bearbeitung und das Ablehnen, wie Art.
                        45c FMG sie nennt, und nicht eine vorgängige Zustimmung. Wo der Beauftragte eine vorgängige, ausdrückliche Zustimmung erwartet,
                        stellt die Prüfung nur eine Frage an den Betreiber.
                    </Trans>
                </p>
            ) : undefined}
            {report.euTarget === true ? (
                <p className="text-body-sm text-muted-foreground">
                    <Trans>
                        Der Betreiber hat angegeben, dass die Website Personen in der EU angeboten wird oder deren Verhalten beobachtet. Deshalb laufen die
                        Prüfungen der Datenschutzerklärung nach der DSGVO zusätzlich. Das ist die Angabe des Betreibers und keine Beobachtung.
                    </Trans>
                </p>
            ) : undefined}
        </>
    );
};

/** The note that the report is a machine's observation, and the agency's "made with" line when the report carries its branding. */
export const ReportFooter = ({ branding }: { branding?: Branding | null | undefined }): ReactNode => {
    const { i18n } = useLingui();

    return (
        <footer className="text-body-sm text-muted-foreground border-t pt-4">
            <Trans>
                Das sind Beobachtungen einer automatischen Prüfung, keine Rechtsberatung. Wer sicher sein will, lässt die markierten Punkte juristisch prüfen.
            </Trans>
            {branding ? <small className="text-caption mt-2 block">{madeWith(i18n)}</small> : undefined}
        </footer>
    );
};

/** The count of checks that did not apply to this site, as the closing line of a report. */
export const NotApplicableNote = ({ count }: { count: number }): ReactNode =>
    count > 0 ? (
        <p className="text-body-sm text-muted-foreground">
            <Plural
                one="# Prüfung trifft auf diese Website nicht zu (zum Beispiel Regeln für Onlineshops)."
                other="# Prüfungen treffen auf diese Website nicht zu (zum Beispiel Regeln für Onlineshops)."
                value={count}
            />
        </p>
    ) : undefined;
