import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useMutation, useQuery } from "@lunora/react";
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import type { ManualCheckEntry } from "../../../lunora/manual-checks";
import { dueAt, summarize } from "../../../lunora/lib/manual-checks";
import type { ManualResult } from "../../../lunora/lib/manual-checks";
import type { ManualCriterion, ManualTopic } from "../../../lunora/lib/manual-criteria";
import { MANUAL_CRITERIA, MANUAL_TOPICS, understandingUrl } from "../../../lunora/lib/manual-criteria";
import { describedBy } from "~/components/app/described-by";
import { Field } from "~/components/app/field";
import { Photo } from "~/components/landing/page-sheet";
import { PaidPlansNote } from "~/components/paid-plans-note";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import type { Shard } from "~/components/app/me-context";
import { usePostHog } from "~/hooks/use-posthog";
import { formatDate } from "~/lib/dates";
import { errorMessage } from "~/lib/errors";
import { asSiteId } from "~/lib/ids";
import { manualDueSince, manualLevel, manualRecordedOn } from "~/lib/intl/messages";

const TOPIC_LABEL: Record<ManualTopic, MessageDescriptor> = {
    display: msg`Darstellung und Zoom`,
    forms: msg`Formulare und Eingaben`,
    keyboard: msg`Tastatur`,
    media: msg`Medien und Bewegtbild`,
    navigation: msg`Navigation und Hilfe`,
    pointer: msg`Zeiger, Touch und Bewegung`,
    "screen-reader": msg`Screenreader und Struktur`,
    time: msg`Zeit und Bewegung`,
};

const RESULT_LABEL: Record<ManualResult, MessageDescriptor> = {
    fail: msg`Nicht bestanden`,
    "not-applicable": msg`Trifft nicht zu`,
    pass: msg`Bestanden`,
};

const RESULTS: readonly ManualResult[] = ["pass", "fail", "not-applicable"];

const Figure = ({ children, label }: { children: ReactNode; label: string }): ReactNode => (
    <div className="grid content-start gap-1 bg-card px-6 py-5">
        <span className="font-figure text-figure leading-none font-medium tabular-nums">{children}</span>
        <span className="text-body-sm leading-snug text-muted-foreground">{label}</span>
    </div>
);

/**
 * The guided manual tests of one website: the criteria that no automated rule checks, grouped by topic. Each one has its
 * steps, what a pass looks like, a link to the W3C's explanation and, for someone who may record, the result with a note and
 * the page it was tested on. Progress is counted, never scored, and none of it is part of the automated check's numbers.
 */
export const ManualChecks = ({ canRecord, planAllows, shard, siteId }: { canRecord: boolean; planAllows: boolean; shard: Shard; siteId: string }): ReactNode => {
    const { i18n, t } = useLingui();
    const data = useQuery(api.manual_checks.list, { siteId: asSiteId(siteId) }, shard);

    if (data === undefined) {
        return (
            <p aria-busy="true" className="text-body-sm text-muted-foreground">
                <Trans>Lädt …</Trans>
            </p>
        );
    }

    const entryOf = new Map(data.entries.map((entry) => [entry.criterion, entry]));
    const summary = summarize(data.entries, data.now);
    const locale = i18n.locale === "en" ? "en" : "de";

    return (
        <div className="grid gap-8">
            {/* The progress in a window on the colour field, like the figures of the overview. */}
            <Photo className="-mx-4 -mt-8 px-4 py-8 md:-mx-8 md:px-8 md:py-10">
                <section aria-label={t`Stand`} className="relative grid grid-cols-2 gap-px border bg-border shadow-[0_24px_60px_-24px_rgb(60_30_10/0.4)] @min-[40rem]:grid-cols-[1.2fr_repeat(3,minmax(0,1fr))]" role="status">
                    <div className="col-span-2 grid content-start gap-1 bg-surface-inverse px-6 py-5 text-on-surface-inverse @min-[40rem]:col-span-1">
                        <span className="font-figure text-figure leading-none font-medium tabular-nums @min-[40rem]:text-5xl">
                            {summary.tested}
                            <small className="ml-0.5 font-sans text-body-sm text-text-on-inverse-secondary">
                                {" "}
                                <Trans>von {summary.total}</Trans>
                            </small>
                        </span>
                        <span className="text-body-sm leading-snug text-text-on-inverse-secondary">{t`Kriterien von Hand getestet`}</span>
                    </div>
                    <Figure label={t`nicht bestanden`}>{summary.failed.length}</Figure>
                    <Figure label={t`fällig`}>{summary.due}</Figure>
                    <Figure label={t`zuletzt getestet`}>{summary.lastTestedAt === undefined ? "–" : formatDate(summary.lastTestedAt, i18n)}</Figure>
                </section>
            </Photo>
            <section aria-labelledby="manual-intro-h" className="grid max-w-[75ch] gap-3">
                <h2 className="font-title text-title font-semibold" id="manual-intro-h">
                    <Trans>Was die automatische Prüfung nicht sieht</Trans>
                </h2>
                <p>
                    <Trans>
                        Eine automatische Prüfung kann nur einen Teil der Kriterien der WCAG testen. Für die Kriterien, die sie nicht oder nur zum Teil abdeckt, führt diese Seite Schritt für Schritt durch einen Test von Hand, mit der Tastatur, einem Screenreader oder dem Zoom. Das
                        Ergebnis hältst du je Kriterium fest. Es zählt nicht in die Zahlen der automatischen Prüfung.
                    </Trans>
                </p>
                {canRecord && !planAllows ? (
                    <p className="text-body-sm text-muted-foreground">
                        <Trans>Die Ergebnisse festzuhalten gibt es ab dem Plan Pro. Die Anleitungen kannst du schon jetzt nutzen.</Trans>
                        <PaidPlansNote audience="app" />
                    </p>
                ) : undefined}
            </section>
            {MANUAL_TOPICS.map((topic) => {
                const criteria = MANUAL_CRITERIA.filter((criterion) => criterion.topic === topic);

                return (
                    <section aria-labelledby={`manual-${topic}`} className="grid gap-3" key={topic}>
                        <h2 className="font-title text-title font-semibold" id={`manual-${topic}`}>
                            {i18n._(TOPIC_LABEL[topic])}
                        </h2>
                        <ul className="divide-y rounded-md border">
                            {criteria.map((criterion) => (
                                <CriterionRow canRecord={canRecord && planAllows} criterion={criterion} entry={entryOf.get(criterion.id)} key={criterion.id} locale={locale} shard={shard} siteId={siteId} />
                            ))}
                        </ul>
                    </section>
                );
            })}
        </div>
    );
};

/** The state of one criterion in a few words: open, a result with its date, or due again. */
const StateBadge = ({ entry }: { entry: ManualCheckEntry | undefined }): ReactNode => {
    const { i18n } = useLingui();

    if (entry === undefined) {
        return (
            <Badge variant="partial">
                <Trans>Offen</Trans>
            </Badge>
        );
    }

    const when = formatDate(entry.testedAt, i18n);

    return (
        <span className="flex flex-wrap items-center justify-end gap-2">
            <Badge variant={entry.result === "fail" ? "new" : "default"}>{manualRecordedOn(i18n, i18n._(RESULT_LABEL[entry.result]), when)}</Badge>
            {entry.due ? <Badge variant="partial">{manualDueSince(i18n, formatDate(dueAt(entry.testedAt), i18n))}</Badge> : undefined}
        </span>
    );
};

const CriterionRow = ({
    canRecord,
    criterion,
    entry,
    locale,
    shard,
    siteId,
}: {
    canRecord: boolean;
    criterion: ManualCriterion;
    entry: ManualCheckEntry | undefined;
    locale: "de" | "en";
    shard: Shard;
    siteId: string;
}): ReactNode => {
    const { i18n } = useLingui();
    const text = criterion[locale];

    return (
        <li>
            <details className="group">
                <summary className="flex min-h-12 cursor-pointer flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 [@media(hover:hover)]:hover:bg-muted">
                    <span className="grid min-w-0 gap-0.5">
                        <span className="font-semibold">
                            {criterion.id} {text.title}
                        </span>
                        <span className="text-caption text-muted-foreground">
                            {manualLevel(i18n, criterion.level)}
                            {criterion.automated ? (
                                <>
                                    {" · "}
                                    <Trans>teilweise automatisch geprüft</Trans>
                                </>
                            ) : undefined}
                        </span>
                    </span>
                    <StateBadge entry={entry} />
                </summary>
                <div className="grid gap-4 border-t px-4 py-4">
                    <ol className="grid list-decimal gap-2 pl-5">
                        {text.steps.map((step) => (
                            <li key={step}>{step}</li>
                        ))}
                    </ol>
                    {criterion.automated ? (
                        <p className="text-body-sm">
                            <strong>
                                <Trans>Das deckt die automatische Prüfung ab:</Trans>
                            </strong>{" "}
                            {criterion.automated[locale]}
                        </p>
                    ) : undefined}
                    <p>
                        <strong>
                            <Trans>So sieht ein Bestehen aus:</Trans>
                        </strong>{" "}
                        {text.pass}
                    </p>
                    <p className="text-body-sm">
                        <a className="text-link underline underline-offset-[0.2em]" href={understandingUrl(criterion)} hrefLang="en" rel="noreferrer noopener" target="_blank">
                            <Trans>Erläuterung des W3C zu diesem Kriterium (englisch)</Trans>
                        </a>
                    </p>
                    {canRecord ? <ResultForm criterion={criterion} entry={entry} shard={shard} siteId={siteId} /> : undefined}
                    {!canRecord && entry?.note ? (
                        <p className="text-body-sm text-muted-foreground">
                            <Trans>Notiz:</Trans> {entry.note}
                        </p>
                    ) : undefined}
                </div>
            </details>
        </li>
    );
};

/** What the person has changed in the form. A field that is not in it follows the stored result, so another member's change shows in it. */
interface FormDraft {
    note?: string;
    pagePath?: string;
    result?: ManualResult;
}

/** The result of one criterion: pass, fail or not applicable, with the page it was tested on and a note. */
const ResultForm = ({ criterion, entry, shard, siteId }: { criterion: ManualCriterion; entry: ManualCheckEntry | undefined; shard: Shard; siteId: string }): ReactNode => {
    const { i18n, t } = useLingui();
    const { mutate: record, pending } = useMutation(api.manual_checks.record);
    const { capture } = usePostHog();
    const [draft, setDraft] = useState<FormDraft>({});
    const [failure, setFailure] = useState<string>();
    const [saved, setSaved] = useState(false);
    const result = draft.result ?? entry?.result;
    const pagePath = draft.pagePath ?? entry?.pagePath ?? "";
    const note = draft.note ?? entry?.note ?? "";
    const id = `manual-${criterion.id.replaceAll(".", "-")}`;
    const edit = <K extends keyof FormDraft>(key: K, value: FormDraft[K]): void => setDraft((previous) => ({ ...previous, [key]: value }));

    const submit = async (event: FormEvent): Promise<void> => {
        event.preventDefault();

        if (result === undefined) {
            return;
        }

        setFailure(undefined);
        setSaved(false);

        try {
            await record({ criterion: criterion.id, note, pagePath, result, siteId: asSiteId(siteId) }, shard);
            // What was typed is now the stored result: the form follows it again.
            setDraft({});
            setSaved(true);
            capture("manual_check_recorded");
        } catch (error) {
            setFailure(error instanceof Error && /on this site/.test(error.message) ? t`Das ist keine Adresse auf dieser Website.` : errorMessage(error, i18n));
        }
    };

    return (
        <form className="grid max-w-xl gap-4 border-t pt-4" noValidate onSubmit={(event) => void submit(event)}>
            <fieldset className="grid gap-2">
                <legend className="font-semibold">
                    <Trans>Ergebnis</Trans>
                </legend>
                {RESULTS.map((option) => (
                    <label className="flex min-h-11 items-center gap-2" htmlFor={`${id}-${option}`} key={option}>
                        <input checked={result === option} id={`${id}-${option}`} name={id} onChange={() => edit("result", option)} type="radio" value={option} />
                        {i18n._(RESULT_LABEL[option])}
                    </label>
                ))}
            </fieldset>
            <Field error={failure} hint={t`Zum Beispiel /kontakt. Leer lassen, wenn es die ganze Website betrifft.`} id={`${id}-page`} label={t`Getestet auf Seite`}>
                <Input aria-describedby={describedBy(`${id}-page`, { error: failure, hint: true })} autoCapitalize="none" autoComplete="off" id={`${id}-page`} maxLength={1024} onChange={(event) => edit("pagePath", event.target.value)} spellCheck={false} value={pagePath} />
            </Field>
            <Field hint={t`Was du gesehen hast, in einem Satz. Die Notiz sehen alle Mitglieder.`} id={`${id}-note`} label={t`Notiz`}>
                <Input aria-describedby={`${id}-note-hint`} id={`${id}-note`} maxLength={500} onChange={(event) => edit("note", event.target.value)} value={note} />
            </Field>
            <div className="flex items-center gap-4">
                <Button disabled={pending || result === undefined} type="submit">
                    <Trans>Ergebnis speichern</Trans>
                </Button>
                <span aria-live="polite" className="text-body-sm text-muted-foreground">
                    {saved ? t`Gespeichert.` : ""}
                </span>
            </div>
        </form>
    );
};
