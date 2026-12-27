import { Trans, useLingui } from "@lingui/react/macro";
import { useMutation, useQuery } from "@lunora/react";
import { Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import type { Segment, StatementAnswers, StatementDraft } from "../../../lunora/lib/statement-draft";
import { toHtml, toHtmlDocument, toText } from "../../../lunora/lib/statement-draft";
import { Field } from "~/components/app/field";
import { StepNumber } from "~/components/app/marks";
import type { Shard } from "~/components/app/me-context";
import { PlansLink } from "~/components/app/plan-gate";
import { Button } from "~/components/ui/button";
import { buttonVariants } from "~/components/ui/button-variants";
import { Input } from "~/components/ui/input";
import { usePostHog } from "~/hooks/use-posthog";
import { downloadText } from "~/lib/download";
import { errorMessage } from "~/lib/errors";
import { asSiteId } from "~/lib/ids";
import { useCopied } from "~/lib/clipboard";
import { copyLabel } from "~/lib/intl/messages";


const EMPTY: StatementAnswers = { contact: "", date: "", description: "", serviceName: "" };
const FILENAME = "barrierefreiheits-informationen-entwurf.html";

/**
 * The draft of the accessibility information (BFSG § 14 with Anlage 3) for one website: a short form, and under it the text
 * built from the latest check, the manual results and the answers. The text is shown, copied as text or as HTML and downloaded as
 * a file; it is not hosted and not stored. The draft label is at the top of the text and in every export.
 */
export const StatementDraftPanel = ({ shard, siteId }: { shard: Shard; siteId: string }): ReactNode => {
    const { t } = useLingui();
    const [denied, setDenied] = useState(false);
    const data = useQuery(api.statement.get, { siteId: asSiteId(siteId) }, { ...shard, onError: () => setDenied(true) });

    if (data === undefined) {
        if (denied) {
            return (
                <EmptyState title={t`Kein Zugriff`}>
                    <p role="alert">
                        <Trans>Diesen Bereich gibt es für deine Rolle oder für diese Website nicht.</Trans>
                    </p>
                </EmptyState>
            );
        }

        return (
            <p aria-busy="true" className="text-body-sm text-muted-foreground">
                <Trans>Lädt …</Trans>
            </p>
        );
    }

    if (data.state === "area") {
        return (
            <EmptyState title={t`Nicht für diesen Rechtsraum`}>
                <p>
                    <Trans>Der Entwurf der Barrierefreiheits-Informationen (§ 14 BFSG mit Anlage 3) gilt für Websites nach deutschem Recht. Für den Rechtsraum dieser Website gibt es ihn nicht.</Trans>
                </p>
            </EmptyState>
        );
    }

    if (data.state === "plan") {
        return (
            <EmptyState title={t`Mit Pro oder Agency`}>
                <p>
                    <Trans>Der Entwurf der Barrierefreiheits-Informationen gehört zu den Plänen Pro und Agency.</Trans>
                </p>
                <PlansLink />
            </EmptyState>
        );
    }

    if (data.state === "no-run") {
        return (
            <EmptyState title={t`Noch keine Prüfung`}>
                <p role="status">
                    <Trans>Für diese Website gibt es noch keine abgeschlossene Prüfung. Der Entwurf entsteht aus ihren Ergebnissen: starte zuerst eine Prüfung.</Trans>
                </p>
                <p>
                    <Link className={buttonVariants({ variant: "outline" })} params={{ siteId }} to="/sites/$siteId">
                        <Trans>Zur Übersicht der Website</Trans>
                    </Link>
                </p>
            </EmptyState>
        );
    }

    return (
        <div className="grid gap-10">
            <section aria-labelledby="statement-intro-h" className="grid gap-4">
                <h2 className="font-title text-title font-semibold" id="statement-intro-h">
                    <Trans>Entwurf der Barrierefreiheits-Informationen</Trans>
                </h2>
                {/* The one paragraph, cut at its sentence ends into what this is, what is the reader's to clarify, and what happens next. */}
                <div className="grid gap-3 @min-[48rem]:grid-cols-3">
                    <IntroNote label={t`Worum es geht`}>
                        <Trans>
                            Dienstleistungserbringer, die unter das BFSG fallen, müssen Informationen zur Barrierefreiheit veröffentlichen (§ 14 Abs. 1 Nr. 2 BFSG mit Anlage 3). Dieser Entwurf entsteht aus der letzten Prüfung, den Ergebnissen der manuellen Prüfung und deinen Angaben.
                        </Trans>
                    </IntroNote>
                    <IntroNote label={t`Das klärst du selbst`}>
                        <Trans>
                            Ob das für dich gilt, musst du selbst klären. § 3 Abs. 3 BFSG nimmt Kleinstunternehmen, die Dienstleistungen anbieten, von § 3 Abs. 1 aus; was das für diese Informationen bedeutet, klärst du ebenfalls selbst.
                        </Trans>
                    </IntroNote>
                    <IntroNote label={t`Danach`}>
                        <Trans>Du prüfst und ergänzt ihn und veröffentlichst ihn selbst. Wir speichern nur deine Angaben, nicht den Text.</Trans>
                    </IntroNote>
                </div>
            </section>
            {/* What is answered stays in view beside the text it makes; in a narrow column the text follows the form. */}
            <div className="grid items-start gap-10 @min-[56rem]:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
                <div className="border bg-card p-6 @min-[56rem]:sticky @min-[56rem]:top-4">
                    <AnswersForm answers={data.answers ?? EMPTY} created={data.answers !== null} shard={shard} siteId={siteId} />
                </div>
                {data.draft ? (
                    <DraftView draft={data.draft} />
                ) : (
                    <section aria-labelledby="statement-draft-h" className="grid content-start gap-4">
                        <StepTitle id="statement-draft-h" step={2}>
                            <Trans>Der Entwurf</Trans>
                        </StepTitle>
                        <p className="border border-dashed border-foreground p-6 text-body-sm text-muted-foreground">
                            <Trans>Der Entwurf erscheint hier, sobald du deine Angaben gespeichert hast.</Trans>
                        </p>
                    </section>
                )}
            </div>
        </div>
    );
};

/** A numbered step's title: the form is step 1, the text it makes is step 2. */
const StepTitle = ({ children, id, step }: { children: ReactNode; id: string; step: number }): ReactNode => (
    <h3 className="flex items-center gap-3 font-title text-title font-semibold" id={id}>
        <StepNumber className="shrink-0">{step}</StepNumber>
        {children}
    </h3>
);

const IntroNote = ({ children, label }: { children: ReactNode; label: string }): ReactNode => (
    <div className="grid content-start gap-2 border bg-card p-4">
        <span className="font-mono text-[0.65rem] font-semibold tracking-[0.1em] text-muted-foreground uppercase">{label}</span>
        <p className="text-body-sm">{children}</p>
    </div>
);

/** What the page says when there is no draft to make: why, and the one thing to do about it. */
const EmptyState = ({ children, title }: { children: ReactNode; title: string }): ReactNode => (
    <section className="grid max-w-[40rem] gap-3 border bg-card p-6 text-body-sm" aria-label={title}>
        <h2 className="font-title text-title font-semibold">{title}</h2>
        {children}
    </section>
);

/** What an empty field shows in grey, so the person sees what kind of answer is meant. */
const EXAMPLE_NAME = "Onlineshop Mustermann";
const EXAMPLE_DESCRIPTION = "Wir verkaufen Haushaltswaren über unseren Onlineshop. Man sucht Produkte aus, legt sie in den Warenkorb und bezahlt online.";
const EXAMPLE_CONTACT = "barriere@mustermann.example oder Telefon 030 1234567";

const AnswersForm = ({ answers, created, shard, siteId }: { answers: StatementAnswers; created: boolean; shard: Shard; siteId: string }): ReactNode => {
    const { i18n, t } = useLingui();
    const { mutate: draft, pending } = useMutation(api.statement.draft);
    const { capture } = usePostHog();
    // What the person has changed; a field not in it shows the stored answer, so a change by another member shows in an untouched form.
    const [edits, setEdits] = useState<Partial<StatementAnswers>>({});
    const [failure, setFailure] = useState<string>();
    const [saved, setSaved] = useState(false);
    const status = useRef<HTMLParagraphElement>(null);
    const { contact, date, description, serviceName } = { ...answers, ...edits };
    const edit = <K extends keyof StatementAnswers>(key: K, value: StatementAnswers[K]): void => setEdits((previous) => ({ ...previous, [key]: value }));

    const submit = async (event: FormEvent): Promise<void> => {
        event.preventDefault();
        setFailure(undefined);
        setSaved(false);

        try {
            await draft({ contact, date, description, serviceName, siteId: asSiteId(siteId) }, shard);
            setEdits({});
            setSaved(true);
            capture("statement_drafted");
            // The draft appears further down: the focus goes to the status line, which says so, instead of staying on a button that moved.
            status.current?.focus();
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    return (
        <form aria-labelledby="statement-form-h" className="grid gap-6" noValidate onSubmit={(event) => void submit(event)}>
            <StepTitle id="statement-form-h" step={1}>
                <Trans>Deine Angaben</Trans>
            </StepTitle>
            <Field id="st-name" label={t`Name der Dienstleistung`}>
                <Input id="st-name" maxLength={120} onChange={(event) => edit("serviceName", event.target.value)} placeholder={EXAMPLE_NAME} value={serviceName} />
            </Field>
            <Field hint={t`In allgemeinen Worten: was du anbietest und wie man es online nutzt.`} id="st-description" label={t`Beschreibung der Dienstleistung`}>
                <textarea
                    aria-describedby="st-description-hint"
                    className="min-h-28 w-full rounded-md border border-input bg-card px-4 py-3 text-base transition-colors placeholder:text-muted-foreground"
                    id="st-description"
                    maxLength={1000}
                    onChange={(event) => edit("description", event.target.value)}
                    placeholder={EXAMPLE_DESCRIPTION}
                    value={description}
                />
            </Field>
            <Field hint={t`Eine Adresse, E-Mail, Telefonnummer oder ein Formular, über das jemand Barrieren melden kann.`} id="st-contact" label={t`Kontakt bei Barrieren`}>
                <Input aria-describedby="st-contact-hint" id="st-contact" maxLength={300} onChange={(event) => edit("contact", event.target.value)} placeholder={EXAMPLE_CONTACT} value={contact} />
            </Field>
            <Field error={failure} hint={t`Der Tag, an dem du den Text veröffentlichst oder prüfst.`} id="st-date" label={t`Datum`}>
                <Input aria-describedby="st-date-hint" id="st-date" onChange={(event) => edit("date", event.target.value)} type="date" value={date} />
            </Field>
            <div className="flex flex-wrap items-center gap-4">
                <Button disabled={pending} type="submit">
                    {created ? <Trans>Entwurf aktualisieren</Trans> : <Trans>Entwurf erstellen</Trans>}
                </Button>
                <p className="text-body-sm text-muted-foreground outline-none" ref={status} role="status" tabIndex={-1}>
                    {saved ? <Trans>Gespeichert. Der Entwurf ist aktualisiert.</Trans> : undefined}
                </p>
            </div>
        </form>
    );
};

const SegmentView = ({ segment }: { segment: Segment }): ReactNode =>
    segment.placeholder === true ? <mark className="rounded-sm bg-tint px-0.5 text-foreground">{segment.text}</mark> : segment.text;

const Segments = ({ segments }: { segments: readonly Segment[] }): ReactNode => (
    <>
        {segments.map((segment, index) => (
            // The segments never change order, and a text can repeat.
            // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- a static list that is rebuilt whole, never reordered
            <SegmentView key={index} segment={segment} />
        ))}
    </>
);

/** Whether the text has a gap for the reader to fill (a highlighted placeholder) anywhere in it. */
const hasPlaceholder = (draft: StatementDraft): boolean =>
    [draft.title, ...draft.sections.flatMap((section) => section.blocks.map((block) => (block.kind === "paragraph" ? block.segments : block.items.flat())))].some((segments) => segments.some((segment) => segment.placeholder === true));

const DraftView = ({ draft }: { draft: StatementDraft }): ReactNode => {
    const { i18n, t } = useLingui();
    const [copied, copy] = useCopied<"html" | "text">(2000);

    return (
        <section aria-labelledby="statement-draft-h" className="grid gap-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
                <StepTitle id="statement-draft-h" step={2}>
                    <Trans>Der Entwurf</Trans>
                </StepTitle>
                <div className="flex flex-wrap gap-2">
                    <Button onClick={() => void copy(toText(draft), "text")} size="sm" variant="outline">
                        {copyLabel(i18n, t`Text`, copied === "text")}
                    </Button>
                    <Button onClick={() => void copy(toHtml(draft), "html")} size="sm" variant="outline">
                        {copyLabel(i18n, "HTML", copied === "html")}
                    </Button>
                    <Button onClick={() => downloadText(FILENAME, toHtmlDocument(draft), "text/html;charset=utf-8")} size="sm" variant="outline">
                        <Trans>Als .html herunterladen</Trans>
                    </Button>
                </div>
            </div>
            <article className="grid max-w-[75ch] gap-4 rounded-md border bg-card p-6 [&_p]:max-w-[75ch]" lang="de">
                <p className="rounded-md border border-dashed border-foreground p-3 font-semibold" role="note">
                    {draft.label}
                </p>
                <h4 className="font-display text-[1.5rem] leading-tight font-medium">
                    <Segments segments={draft.title} />
                </h4>
                {draft.sections.map((section) => (
                    <section className="grid gap-2" key={section.id}>
                        <h5 className="font-semibold">{section.title}</h5>
                        {section.basis ? <p className="text-caption text-muted-foreground">{section.basis}</p> : undefined}
                        {section.blocks.map((block, index) =>
                            block.kind === "paragraph" ? (
                                // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- a static list that is rebuilt whole, never reordered
                                <p key={index}>
                                    <Segments segments={block.segments} />
                                </p>
                            ) : (
                                // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- a static list that is rebuilt whole, never reordered
                                <ul className="grid list-disc gap-1 pl-5" key={index}>
                                    {block.items.map((item, position) => (
                                        // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- a static list that is rebuilt whole, never reordered
                                        <li key={position}>
                                            <Segments segments={item} />
                                        </li>
                                    ))}
                                </ul>
                            ),
                        )}
                    </section>
                ))}
            </article>
            <p className="text-body-sm text-muted-foreground">
                <Trans>Die graue Zeile unter einer Überschrift nennt den Punkt der Anlage 3, den der Abschnitt beantwortet. Sie steht nicht im Export.</Trans>
                {hasPlaceholder(draft) ? (
                    <>
                        {" "}
                        <Trans>Hervorgehobene Stellen sind Platzhalter, die du vor dem Veröffentlichen ergänzt.</Trans>
                    </>
                ) : undefined}
            </p>
        </section>
    );
};
