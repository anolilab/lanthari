import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useMutation, useQuery } from "@lunora/react";
import { useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import type { ChangeRow, WatchSettings } from "../../../lunora/changes";
import type { ChangeKind, TextMode } from "../../../lunora/lib/change-watch";
import { MAX_PATTERN_LENGTH, MAX_PATTERNS } from "../../../lunora/lib/change-watch";
import { Field } from "~/components/app/field";
import { PaidPlansNote } from "~/components/paid-plans-note";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { OptionSelect } from "~/components/ui/option-select";
import type { Shard } from "~/components/app/me-context";
import { usePostHog } from "~/hooks/use-posthog";
import { errorMessage } from "~/lib/errors";
import { asRunId, asSiteId } from "~/lib/ids";
import { changedOn, ignoreHint, textChangeCounts, unchangedLines, watchedPages } from "~/lib/intl/messages";
import { formatWhen } from "~/lib/site-row";

/*
 * "Änderungen": what a check found different on a page since the check before (title, indexing, canonical address, status, tracking
 * vendors, the text of the privacy policy and the imprint), with before and after and, for a text, the lines added and removed. Owners
 * and admins also set here what the site is told, and the lines the text comparison leaves out.
 */

const KIND_LABEL: Record<ChangeKind, MessageDescriptor> = {
    canonical: msg`Canonical-Adresse`,
    imprint: msg`Impressum`,
    noindex: msg`Indexierung`,
    privacy: msg`Datenschutzerklärung`,
    status: msg`Statuscode`,
    title: msg`Seitentitel`,
    tracking: msg`Tracking`,
};

const MODE_LABEL: Record<TextMode, MessageDescriptor> = {
    additions: msg`Nur neu hinzugekommene Zeilen`,
    any: msg`Jede Änderung`,
    off: msg`Nicht melden`,
    removals: msg`Nur entfernte Zeilen`,
};

const MODES: readonly TextMode[] = ["any", "additions", "removals", "off"];

/** Patterns for the lines a text comparison leaves out, each with what it does: the field's rules are easier to see in use. */
const IGNORE_EXAMPLES = [
    { pattern: "©", text: msg`Jede Zeile mit ©, zum Beispiel die Jahreszahl im Fuß der Seite.` },
    { pattern: "^Besucher heute", text: msg`Nur Zeilen, die mit „Besucher heute“ beginnen, zum Beispiel ein Zähler.` },
    { pattern: "Warenkorb", text: msg`Jede Zeile, in der „Warenkorb“ vorkommt.` },
] as const;

/** The patterns of the field with one more on a line of its own, unless it is there already. */
const withPattern = (field: string, pattern: string): string => {
    const lines = field.split("\n").filter((line) => line.trim() !== "");

    return lines.includes(pattern) ? field : [...lines, pattern].join("\n");
};

const DiffLines = ({ changeId, shard }: { changeId: string; shard: Shard }): ReactNode => {
    const { i18n } = useLingui();
    const diff = useQuery(api.changes.textDiff, { changeId: changeId as never }, { ...shard, onError: () => undefined });

    if (diff === undefined) {
        return (
            <p aria-busy="true" className="text-body-sm text-muted-foreground">
                <Trans>Lädt …</Trans>
            </p>
        );
    }

    return (
        <div className="grid gap-2">
            {diff.isComplete ? undefined : (
                <p className="text-body-sm text-muted-foreground">
                    <Trans>Die älteren Fassungen sind nicht mehr gespeichert. Gezeigt werden die Zeilen, die die Prüfung festgehalten hat.</Trans>
                </p>
            )}
            <ul className="overflow-x-auto rounded-md border font-mono text-body-sm">
                {diff.parts.map((part, partIndex) =>
                    "skipped" in part ? (
                        // eslint-disable-next-line react/no-array-index-key -- the parts have no identity; they are shown in order and never reordered
                        <li className="bg-muted px-3 py-1 text-muted-foreground" key={`${partIndex}-skipped`}>
                            {unchangedLines(i18n, part.skipped)}
                        </li>
                    ) : (
                        part.lines.map((line, lineIndex) => (
                            // eslint-disable-next-line react/no-array-index-key -- see above
                            <li className={part.state === "removed" ? "bg-destructive/10 px-3 py-1 [overflow-wrap:anywhere]" : part.state === "added" ? "bg-tint px-3 py-1 [overflow-wrap:anywhere]" : "px-3 py-1 text-muted-foreground [overflow-wrap:anywhere]"} key={`${partIndex}-${lineIndex}`}>
                                <span aria-hidden="true" className="mr-2 inline-block w-3 select-none">
                                    {part.state === "removed" ? "−" : part.state === "added" ? "+" : " "}
                                </span>
                                {part.state === "same" ? undefined : <span className="sr-only">{part.state === "removed" ? <Trans>Entfernt:</Trans> : <Trans>Neu:</Trans>} </span>}
                                {line}
                            </li>
                        ))
                    ),
                )}
            </ul>
        </div>
    );
};

const Value = ({ empty, value }: { empty: string; value: string }): ReactNode => (value === "" ? <span className="text-muted-foreground">{empty}</span> : <span className="font-mono [overflow-wrap:anywhere]">{value}</span>);

/** A change of the privacy policy or the imprint: the counts, and the line diff on request. */
const TextChange = ({ change, shard }: { change: ChangeRow; shard: Shard }): ReactNode => {
    const { i18n } = useLingui();
    const [isOpen, setOpen] = useState(false);

    return (
        <div className="grid gap-3">
            <p>{textChangeCounts(i18n, change.addedCount, change.removedCount)}</p>
            <div>
                <Button aria-expanded={isOpen} onClick={() => setOpen(!isOpen)} size="sm" variant="outline">
                    {isOpen ? <Trans>Textvergleich verbergen</Trans> : <Trans>Textvergleich zeigen</Trans>}
                </Button>
            </div>
            {isOpen ? <DiffLines changeId={change.id} shard={shard} /> : undefined}
        </div>
    );
};

/** Before and after of one change, in the words of its kind. */
const BeforeAfter = ({ change, shard }: { change: ChangeRow; shard: Shard }): ReactNode => {
    const { i18n } = useLingui();

    if (change.kind === "privacy" || change.kind === "imprint") {
        return <TextChange change={change} shard={shard} />;
    }

    const none = change.kind === "title" ? i18n._(msg`kein Titel`) : change.kind === "noindex" ? i18n._(msg`indexierbar`) : i18n._(msg`keine`);
    const before = change.kind === "tracking" ? change.removed.join(", ") : change.before;
    const after = change.kind === "tracking" ? change.added.join(", ") : change.after;

    return (
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            <div className="grid gap-0.5">
                <dt className="text-caption text-muted-foreground">{change.kind === "tracking" ? <Trans>Entfernt</Trans> : <Trans>Vorher</Trans>}</dt>
                <dd>
                    <Value empty={none} value={before} />
                </dd>
            </div>
            <div className="grid gap-0.5">
                <dt className="text-caption text-muted-foreground">{change.kind === "tracking" ? <Trans>Neu</Trans> : <Trans>Nachher</Trans>}</dt>
                <dd>
                    <Value empty={none} value={after} />
                </dd>
            </div>
        </dl>
    );
};

const ChangeItem = ({ change, shard }: { change: ChangeRow; shard: Shard }): ReactNode => {
    const { i18n } = useLingui();

    return (
        <li className="grid gap-3 px-4 py-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Badge variant="new">{i18n._(KIND_LABEL[change.kind])}</Badge>
                <span className="font-mono text-body-sm [overflow-wrap:anywhere]">{change.url}</span>
                <span className="text-caption text-muted-foreground">{changedOn(i18n, formatWhen(change.at, i18n))}</span>
            </div>
            <BeforeAfter change={change} shard={shard} />
        </li>
    );
};

/** The changes of a site, newest first; of one check when `runId` is given. */
export const ChangeList = ({ runId, shard, siteId }: { runId?: string; shard: Shard; siteId: string }): ReactNode => {
    const { i18n } = useLingui();
    const data = useQuery(api.changes.list, { ...(runId === undefined ? {} : { runId: asRunId(runId) }), siteId: asSiteId(siteId) }, { ...shard, onError: () => undefined });

    if (data === undefined) {
        return (
            <p aria-busy="true" className="text-body-sm text-muted-foreground">
                <Trans>Lädt …</Trans>
            </p>
        );
    }

    if (!data.allowed) {
        return (
            <p className="max-w-[75ch] text-body-sm text-muted-foreground">
                <Trans>Meldungen über Änderungen an Seiten gibt es ab dem Plan Pro.</Trans>
                <PaidPlansNote audience="app" />
            </p>
        );
    }

    if (data.changes.length === 0) {
        return (
            <div className="grid max-w-[75ch] gap-1 text-body-sm text-muted-foreground">
                {runId === undefined && data.watched.pages > 0 ? <p>{watchedPages(i18n, data.watched.pages, data.watched.texts)}</p> : undefined}
                <p>
                    {runId === undefined ? <Trans>Bisher hat keine Prüfung eine Änderung an einer Seite gefunden. Die erste Prüfung legt nur den Ausgangszustand fest.</Trans> : <Trans>Diese Prüfung hat keine Änderung an einer Seite gefunden.</Trans>}
                </p>
            </div>
        );
    }

    return (
        <div className="grid gap-3">
            {runId === undefined && data.watched.pages > 0 ? <p className="text-body-sm text-muted-foreground">{watchedPages(i18n, data.watched.pages, data.watched.texts)}</p> : undefined}
            <ul className="divide-y rounded-md border">
                {data.changes.map((change) => (
                    <ChangeItem change={change} key={change.id} shard={shard} />
                ))}
            </ul>
        </div>
    );
};

interface Draft {
    canonical: boolean;
    ignore: string;
    imprint: TextMode;
    noindex: boolean;
    privacy: TextMode;
    status: boolean;
    title: boolean;
    tracking: boolean;
}

const draftOf = (settings: WatchSettings): Draft => {
    return { ...settings, ignore: settings.ignore.join("\n") };
};

const KINDS = [
    { key: "title", label: msg`Titel entfernt oder geändert` },
    { key: "noindex", label: msg`noindex neu gesetzt` },
    { key: "canonical", label: msg`Canonical-Adresse geändert oder entfernt` },
    { key: "status", label: msg`Seite antwortet mit einem Fehler (4xx oder 5xx)` },
    { key: "tracking", label: msg`Tracking-Dienst hinzugekommen oder entfernt` },
] as const;

const Settings = ({ settings, shard, siteId }: { settings: WatchSettings; shard: Shard; siteId: string }): ReactNode => {
    const { i18n, t } = useLingui();
    const { mutate: save, pending } = useMutation(api.changes.setSettings);
    const { capture } = usePostHog();
    const [edits, setEdits] = useState<Partial<Draft>>({});
    const [failure, setFailure] = useState<string>();
    const [saved, setSaved] = useState(false);
    const draft = { ...draftOf(settings), ...edits };
    const edit = <K extends keyof Draft>(key: K, value: Draft[K]): void => {
        setEdits((current) => ({ ...current, [key]: value }));
        setSaved(false);
    };

    const submit = async (event: FormEvent): Promise<void> => {
        event.preventDefault();
        setFailure(undefined);

        try {
            await save({ ...draft, ignore: draft.ignore.split("\n").map((line) => line.trim()).filter((line) => line !== ""), siteId: asSiteId(siteId) }, shard);
            setEdits({});
            setSaved(true);
            capture("change_settings_saved");
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    return (
        <form aria-labelledby="changes-settings-h" className="grid gap-6" noValidate onSubmit={(event) => void submit(event)}>
            <h2 className="font-title text-title font-semibold" id="changes-settings-h">
                <Trans>Was gemeldet wird</Trans>
            </h2>
            {settings.allowed ? undefined : (
                <p className="text-body-sm text-muted-foreground">
                    <Trans>Meldungen über Änderungen an Seiten gibt es ab dem Plan Pro.</Trans>
                    <PaidPlansNote audience="app" />
                </p>
            )}
            <fieldset className="grid gap-3" disabled={!settings.allowed}>
                <legend className="mb-1 font-semibold">
                    <Trans>Änderungen an einer Seite</Trans>
                </legend>
                {KINDS.map((kind) => (
                    <label className="flex items-center gap-2 text-body-sm" htmlFor={`c-${kind.key}`} key={kind.key}>
                        <input checked={draft[kind.key]} id={`c-${kind.key}`} onChange={(event) => edit(kind.key, event.target.checked)} type="checkbox" />
                        {i18n._(kind.label)}
                    </label>
                ))}
            </fieldset>
            {(["privacy", "imprint"] as const).map((kind) => (
                <Field hint={t`Welche Änderungen am Text gemeldet werden.`} id={`c-${kind}`} key={kind} label={kind === "privacy" ? t`Text der Datenschutzerklärung` : t`Text des Impressums`}>
                    <OptionSelect aria-describedby={`c-${kind}-hint`} disabled={!settings.allowed} id={`c-${kind}`} onValueChange={(next) => edit(kind, next)} value={draft[kind]}>
                        {MODES.map((mode) => (
                            <option key={mode} value={mode}>
                                {i18n._(MODE_LABEL[mode])}
                            </option>
                        ))}
                    </OptionSelect>
                </Field>
            ))}
            <Field
                error={failure}
                hint={ignoreHint(i18n, MAX_PATTERNS, MAX_PATTERN_LENGTH)}
                id="c-ignore"
                label={t`Zeilen, die nicht zählen`}
            >
                <textarea
                    aria-describedby="c-ignore-hint"
                    className="min-h-28 w-full rounded-md border border-input bg-card px-4 py-3 font-mono text-base transition-colors"
                    disabled={!settings.allowed}
                    id="c-ignore"
                    onChange={(event) => edit("ignore", event.target.value)}
                    value={draft.ignore}
                />
            </Field>
            <div className="grid gap-2">
                <p className="font-semibold">
                    <Trans>Beispiele</Trans>
                </p>
                <ul className="grid gap-2">
                    {IGNORE_EXAMPLES.map((example) => (
                        <li className="grid items-center gap-x-3 gap-y-1 text-body-sm @min-[32rem]:grid-cols-[11rem_minmax(0,1fr)]" key={example.pattern}>
                            <button
                                aria-label={`${t`Muster einfügen`}: ${example.pattern}`}
                                className="justify-self-start border bg-tint px-2 py-1 font-mono text-caption hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                                disabled={!settings.allowed}
                                onClick={() => edit("ignore", withPattern(draft.ignore, example.pattern))}
                                type="button"
                            >
                                {example.pattern}
                            </button>
                            <span className="min-w-0 text-muted-foreground">{i18n._(example.text)}</span>
                        </li>
                    ))}
                </ul>
            </div>
            <div className="flex items-center gap-4">
                <Button disabled={pending || !settings.allowed} type="submit">
                    <Trans>Speichern</Trans>
                </Button>
                <span aria-live="polite" className="text-body-sm text-muted-foreground">
                    {saved ? t`Gespeichert.` : ""}
                </span>
            </div>
        </form>
    );
};

/** The "Änderungen" tab: the list of what changed, and for owners and admins what the site is told. */
export const PageChanges = ({ canManage, shard, siteId }: { canManage: boolean; shard: Shard; siteId: string }): ReactNode => {
    const settings = useQuery(api.changes.settings, { siteId: asSiteId(siteId) }, { ...shard, onError: () => undefined });

    return (
        // The changes take the width; what is reported sits beside them, in a narrow column below.
        <div className="grid items-start gap-8 @min-[56rem]:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
            <section aria-labelledby="changes-h" className="grid gap-3 @min-[56rem]:col-start-1 @min-[56rem]:row-start-1">
                <h2 className="font-title text-title font-semibold" id="changes-h">
                    <Trans>Geänderte Seiten</Trans>
                </h2>
                <p className="max-w-[75ch]">
                    <Trans>
                        Jede Prüfung vergleicht, was sie von einer Seite gelesen hat, mit den Prüfungen davor: Titel, Indexierung, Canonical-Adresse, Statuscode, Tracking-Dienste und die Texte von Datenschutzerklärung und Impressum. Eine Seite, die eine Prüfung nicht gelesen hat, behält ihren
                        letzten Stand. Eine Änderung zählt erst, wenn der neue Wert von den letzten beiden abweicht.
                    </Trans>
                </p>
                <ChangeList shard={shard} siteId={siteId} />
            </section>
            {canManage && settings !== undefined ? (
                <div className="border bg-card p-6 @min-[56rem]:sticky @min-[56rem]:top-4 @min-[56rem]:col-start-2 @min-[56rem]:row-start-1">
                    <Settings key={JSON.stringify(settings)} settings={settings} shard={shard} siteId={siteId} />
                </div>
            ) : undefined}
        </div>
    );
};
