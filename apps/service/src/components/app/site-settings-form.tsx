import type { I18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useMutation } from "@lunora/react";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import { CADENCES, cadenceAllowed } from "../../../lunora/plans";
import { scopeOf } from "../../../lunora/lib/bfsg-scope";
import type { BfsgScope } from "../../../lunora/lib/bfsg-scope";
import { isIssueTarget, showIssueTarget } from "../../../lunora/lib/issue";
import { areaOf, euTargetOf } from "../../../lunora/lib/legal-area";
import type { LegalArea } from "../../../lunora/lib/legal-area";
import { can } from "../../../lunora/lib/permissions";
import { ClientSelect, useClientList } from "~/components/app/client-select";
import { Field } from "~/components/app/field";
import { useMe } from "~/components/app/me-context";
import type { Shard } from "~/components/app/me-context";
import { SettingsGroup, SettingsPanel } from "~/components/app/settings-group";
import { AccessibilityScopeField, LegalAreaField } from "~/components/app/site-settings-fields";
import { PAID_PLANS_LATER } from "~/components/paid-plans-text";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { OptionSelect } from "~/components/ui/option-select";
import { usePaidPlansOnSale } from "~/hooks/use-paid-plans";
import { accessibilityLaw } from "~/lib/accessibility-law";
import type { AccessibilityLaw } from "~/lib/accessibility-law";
import { BFSG_SCOPE_LABEL } from "~/lib/bfsg-scope-label";
import { CADENCE_WORD } from "~/lib/cadence-word";
import { errorMessage } from "~/lib/errors";
import { asClientId } from "~/lib/ids";
import type { Site, SiteDetail } from "~/lib/site-detail";

/**
 * The parts of the settings page, in order: the anchors above the page and the groups of the form read their ids and titles from here, so
 * they cannot drift apart. A person who may not change the settings sees one part (`READ_ONLY_SECTION`) under the first id.
 */
const SECTION = {
    alerts: { id: "set-alerts", title: msg`Meldungen` },
    check: { id: "set-check", title: msg`Prüfung` },
    issues: { id: "set-issues", title: msg`Aufgaben` },
    site: { id: "set-site", title: msg`Website` },
} as const;

export const SITE_SETTINGS_SECTIONS = [SECTION.site, SECTION.check, SECTION.alerts, SECTION.issues] as const;
export const READ_ONLY_SECTION = { id: SECTION.site.id, title: msg`Einstellungen` } as const;

/** What the group of the check says about itself, by the law its question is about. */
const CHECK_DESCRIPTION = {
    bafg: msg`Wie oft und in welcher Sprache die Website geprüft wird, und ob das BaFG für sie gilt.`,
    bfsg: msg`Wie oft und in welcher Sprache die Website geprüft wird, und ob das BFSG für sie gilt.`,
    none: msg`Wie oft und in welcher Sprache die Website geprüft wird.`,
} as const satisfies Record<AccessibilityLaw, ReturnType<typeof msg>>;

const SEVERITY_LABEL = { high: msg`hoch`, low: msg`niedrig`, medium: msg`mittel` } as const;
const LANGUAGE_LABEL = { de: msg`Deutsch`, en: msg`Englisch` } as const;

/** What the form can say about a failed save, and the field it belongs to when it is about one. */
interface SaveFailure {
    field?: "issue";
    message: string;
}

const failureOf = (error: unknown, i18n: I18n): SaveFailure => {
    if (error instanceof Error && /not an email/.test(error.message)) {
        return { message: i18n._(msg`Mindestens eine E-Mail-Adresse ist ungültig.`) };
    }

    if (error instanceof Error && /issueTarget/.test(error.message)) {
        return { field: "issue", message: i18n._(msg`Das Ziel für Aufgaben ist weder ein GitHub-Repository noch ein GitLab-Projekt.`) };
    }

    return { message: errorMessage(error, i18n) };
};

const addresses = (text: string): string[] => text.split(/[,\s;]+/).filter((entry) => entry !== "");

/** The scope question as the read-only settings put it, for each law it can be about. */
const SCOPE_ASK = { bafg: msg`Gilt das BaFG?`, bfsg: msg`Gilt das BFSG?` } as const;

/** The settings of a website for a person who may not change them: what is set, in words. */
export const ReadOnlySettings = ({ legalAreaEnabled, legalAreaRules, site }: { legalAreaEnabled: boolean; legalAreaRules: SiteDetail["legalAreaRules"]; site: Site }): ReactNode => {
    const { i18n, t } = useLingui();
    const law = accessibilityLaw(areaOf(site), legalAreaEnabled, legalAreaRules);
    const isSwiss = legalAreaEnabled && areaOf(site) === "ch";

    return (
        <SettingsGroup description={t`Wie diese Website geprüft wird. Ändern können das Admins und Inhaber.`} id={READ_ONLY_SECTION.id} title={i18n._(READ_ONLY_SECTION.title)}>
            <SettingsPanel>
                <dl className="text-body-sm grid gap-3 @md:grid-cols-[12rem_1fr]">
                    <dt className="text-muted-foreground">
                        <Trans>Kunde</Trans>
                    </dt>
                    <dd>{site.clientName ?? "–"}</dd>
                    <dt className="text-muted-foreground">
                        <Trans>Prüfrhythmus</Trans>
                    </dt>
                    <dd>{i18n._(CADENCE_WORD[site.cadence])}</dd>
                    <dt className="text-muted-foreground">
                        <Trans>Sprache</Trans>
                    </dt>
                    <dd>{i18n._(LANGUAGE_LABEL[site.language])}</dd>
                    <dt className="text-muted-foreground">
                        <Trans>Meldung ab Schweregrad</Trans>
                    </dt>
                    <dd>{i18n._(SEVERITY_LABEL[site.minAlertSeverity])}</dd>
                    {law === "none" ? undefined : (
                        <>
                            <dt className="text-muted-foreground">{i18n._(SCOPE_ASK[law])}</dt>
                            <dd>{i18n._(BFSG_SCOPE_LABEL[scopeOf(site)])}</dd>
                        </>
                    )}
                    {isSwiss ? (
                        <>
                            <dt className="text-muted-foreground">
                                <Trans>Angeboten in der EU oder Verhalten beobachtet?</Trans>
                            </dt>
                            <dd>{euTargetOf(site) ? <Trans>ja</Trans> : <Trans>nein</Trans>}</dd>
                        </>
                    ) : undefined}
                    {site.legalPageUrls?.imprint === undefined ? undefined : (
                        <>
                            <dt className="text-muted-foreground">
                                <Trans>Link zum Impressum</Trans>
                            </dt>
                            <dd className="font-mono">{site.legalPageUrls.imprint}</dd>
                        </>
                    )}
                    {site.legalPageUrls?.privacy === undefined ? undefined : (
                        <>
                            <dt className="text-muted-foreground">
                                <Trans>Link zur Datenschutzerklärung</Trans>
                            </dt>
                            <dd className="font-mono">{site.legalPageUrls.privacy}</dd>
                        </>
                    )}
                    <dt className="text-muted-foreground">
                        <Trans>Empfänger</Trans>
                    </dt>
                    <dd>{site.recipients.length === 0 ? t`keine` : site.recipients.join(", ")}</dd>
                </dl>
            </SettingsPanel>
        </SettingsGroup>
    );
};

interface SettingsDraft {
    bfsgScope?: BfsgScope;
    cadence?: Site["cadence"];
    /** The client's id, or empty for none. */
    clientId?: string;
    /** The owner's statement for a Swiss site that it is offered to people in the EU or observes them. */
    euTarget?: boolean;
    issueTarget?: string;
    legalArea?: LegalArea;
    legalImprint?: string;
    legalPrivacy?: string;
    reportOn?: boolean;
    reportRecipients?: string;
    language?: Site["language"];
    recipients?: string;
    /** The mail after each scheduled check, on a plan without alerts. */
    resultMail?: boolean;
    severity?: Site["minAlertSeverity"];
    name?: string;
}

/**
 * The settings of a website as one form in four parts (the website, the check, the alerts, the issue target) with one save
 * button that stays in view. Only what the person touched is sent for the monthly report, so a plan without it keeps saving
 * the other fields while it stays off and empty.
 */
export const SiteSettingsForm = ({ legalAreaEnabled, legalAreaRules, limits, shard, site }: { legalAreaEnabled: boolean; legalAreaRules: SiteDetail["legalAreaRules"]; limits: SiteDetail["planLimits"]; shard: Shard; site: Site }): ReactNode => {
    const { i18n, t } = useLingui();
    const paidPlans = usePaidPlansOnSale();
    const { mutate: update, pending } = useMutation(api.sites.update);
    const [draft, setDraft] = useState<SettingsDraft>({});
    // What the form held when it was last saved: the form is unsaved while it differs from that.
    const [saved, setSaved] = useState("{}");
    const name = draft.name ?? site.name;
    const clientId = draft.clientId ?? (site.clientId === undefined || site.clientId === null ? "" : String(site.clientId));
    // Putting a website under a client hands the client's contacts the website: owners and admins only; the others see the name.
    const { orgRole } = useMe();
    const picks = can(orgRole, "clients.manage");
    // Only an owner or admin can read the clients; for anyone else the report line stays without a count.
    const listed = useClientList(picks);
    const reportClient = clientId === "" ? undefined : listed?.clients.find((entry) => entry.id === clientId);
    const reportClientName = reportClient?.name ?? (clientId === String(site.clientId) ? (site.clientName ?? undefined) : undefined);
    const reportContacts = reportClient?.contacts;
    const cadence = draft.cadence ?? site.cadence;
    const issueTarget = draft.issueTarget ?? (isIssueTarget(site.issueTarget) ? showIssueTarget(site.issueTarget) : "");
    const reportOn = draft.reportOn ?? site.clientReport?.enabled ?? false;
    const reportRecipients = draft.reportRecipients ?? site.clientReport?.recipients.join(", ") ?? "";
    const language = draft.language ?? site.language;
    const severity = draft.severity ?? site.minAlertSeverity;
    const bfsgScope = draft.bfsgScope ?? scopeOf(site);
    const legalArea = draft.legalArea ?? areaOf(site);
    const legalImprint = draft.legalImprint ?? site.legalPageUrls?.imprint ?? "";
    const legalPrivacy = draft.legalPrivacy ?? site.legalPageUrls?.privacy ?? "";
    const euTarget = draft.euTarget ?? euTargetOf(site);
    // One answer for Germany and Austria: the BFSG scope, which for an Austrian site is the BaFG. A Swiss site with rules of its own is not asked it.
    const law = accessibilityLaw(legalArea, legalAreaEnabled, legalAreaRules);
    const recipients = draft.recipients ?? site.recipients.join(", ");
    const resultMail = draft.resultMail ?? site.resultMail !== false;
    const edit = <K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]): void => {
        setFailure(undefined);
        setDraft((previous) => ({ ...previous, [key]: value }));
    };
    const [failure, setFailure] = useState<SaveFailure>();
    const [justSaved, setJustSaved] = useState(false);
    const unsaved = JSON.stringify(draft) !== saved;

    useEffect(() => {
        if (!justSaved) {
            return;
        }

        const timer = setTimeout(() => setJustSaved(false), 4000);

        return () => clearTimeout(timer);
    }, [justSaved]);

    const submit = async (event: FormEvent): Promise<void> => {
        event.preventDefault();
        setFailure(undefined);
        setJustSaved(false);

        const sent = JSON.stringify(draft);

        try {
            await update(
                {
                    bfsgScope,
                    cadence,
                    // Only a person who may choose sends the client: the server asks the same of them.
                    ...(picks ? { clientId: clientId === "" ? null : asClientId(clientId) } : {}),
                    // Only what the person touched: a Free plan keeps saving the other fields while this one stays off and empty.
                    ...(draft.reportOn === undefined && draft.reportRecipients === undefined
                        ? {}
                        : { clientReport: { enabled: reportOn, recipients: addresses(reportRecipients) } }),
                    issueTarget: issueTarget.trim() === "" ? null : issueTarget,
                    language,
                    // Only while the setting is shown: the server refuses it otherwise.
                    ...(legalAreaEnabled ? { legalArea } : {}),
                    // Only what the person touched, and only for a Swiss site: the server refuses it otherwise.
                    ...(legalAreaEnabled && legalArea === "ch" && draft.euTarget !== undefined ? { euTarget } : {}),
                    ...(draft.legalImprint === undefined && draft.legalPrivacy === undefined ? {} : { legalPageUrls: { imprint: legalImprint, privacy: legalPrivacy } }),
                    minAlertSeverity: severity,
                    name,
                    recipients: addresses(recipients),
                    ...(draft.resultMail === undefined ? {} : { resultMail }),
                    siteId: site._id,
                },
                shard,
            );
            setSaved(sent);
            setJustSaved(true);
        } catch (error) {
            setFailure(failureOf(error, i18n));
        }
    };

    return (
        <form className="grid gap-12" noValidate onSubmit={(event) => void submit(event)}>
            <SettingsGroup description={t`Wie die Website bei dir heißt und zu welchem Kunden sie gehört.`} id={SECTION.site.id} title={i18n._(SECTION.site.title)}>
                <SettingsPanel>
                    <div className="grid gap-6 @md:grid-cols-2">
                        <Field id="s-name" label={t`Name`}>
                            <Input id="s-name" maxLength={120} onChange={(event) => edit("name", event.target.value)} value={name} />
                        </Field>
                        <Field id="s-client" label={t`Kunde`}>
                            {picks ? (
                                <ClientSelect clients={listed?.clients} currentName={site.clientName ?? undefined} id="s-client" onChange={(next) => edit("clientId", next)} value={clientId} />
                            ) : (
                                <Input id="s-client" readOnly value={site.clientName ?? ""} />
                            )}
                        </Field>
                    </div>
                </SettingsPanel>
            </SettingsGroup>
            <SettingsGroup description={i18n._(CHECK_DESCRIPTION[law])} id={SECTION.check.id} title={i18n._(SECTION.check.title)}>
                <SettingsPanel>
                    <div className="grid gap-6 @md:grid-cols-2">
                        <Field id="s-cadence" label={t`Wie oft prüfen`}>
                            <OptionSelect id="s-cadence" onValueChange={(next) => edit("cadence", next)} value={cadence}>
                                {[...CADENCES].reverse().map((option) => (
                                    <option disabled={!cadenceAllowed(limits, option)} key={option} value={option}>
                                        {i18n._(CADENCE_WORD[option])}
                                    </option>
                                ))}
                            </OptionSelect>
                        </Field>
                        <Field id="s-language" label={t`Sprache`}>
                            <OptionSelect id="s-language" onValueChange={(next) => edit("language", next)} value={language}>
                                <option value="de">{i18n._(LANGUAGE_LABEL.de)}</option>
                                <option value="en">{i18n._(LANGUAGE_LABEL.en)}</option>
                            </OptionSelect>
                        </Field>
                    </div>
                </SettingsPanel>
                <AccessibilityScopeField law={law} onChange={(next) => edit("bfsgScope", next)} value={bfsgScope} />
                {legalAreaEnabled ? (
                    <LegalAreaField
                        area={legalArea}
                        euTarget={euTarget}
                        host={site.host}
                        onAreaChange={(next) => edit("legalArea", next)}
                        onEuTargetChange={(next) => edit("euTarget", next)}
                        ownRules={legalAreaRules}
                    />
                ) : undefined}
                <SettingsPanel>
                    <div className="grid gap-6 @md:grid-cols-2">
                        <Field
                            hint={t`Optional. Ein Pfad auf der Website, wenn die Prüfung das Impressum nicht über einen Link findet.`}
                            id="s-legal-imprint"
                            label={t`Link zum Impressum`}
                        >
                            <Input
                                aria-describedby="s-legal-imprint-hint"
                                id="s-legal-imprint"
                                maxLength={1024}
                                onChange={(event) => edit("legalImprint", event.target.value)}
                                placeholder="/impressum"
                                value={legalImprint}
                            />
                        </Field>
                        <Field
                            hint={t`Optional. Ein Pfad auf der Website, wenn die Prüfung die Datenschutzerklärung nicht über einen Link findet.`}
                            id="s-legal-privacy"
                            label={t`Link zur Datenschutzerklärung`}
                        >
                            <Input
                                aria-describedby="s-legal-privacy-hint"
                                id="s-legal-privacy"
                                maxLength={1024}
                                onChange={(event) => edit("legalPrivacy", event.target.value)}
                                placeholder="/datenschutz"
                                value={legalPrivacy}
                            />
                        </Field>
                    </div>
                </SettingsPanel>
            </SettingsGroup>
            <SettingsGroup
                description={
                    limits.alerts
                        ? t`Wer eine Mail bekommt, wenn eine Prüfung Neues findet, und was der Kunde monatlich erhält.`
                        : `${t`Nach jeder regelmäßigen Prüfung kommt das Ergebnis per Mail. Mails, die neue Beobachtungen einzeln nennen, und den Monatsbericht gibt es ab dem Plan Pro.`}${paidPlans ? "" : ` ${i18n._(PAID_PLANS_LATER)}`}`
                }
                id={SECTION.alerts.id}
                title={i18n._(SECTION.alerts.title)}
            >
                {limits.alerts ? undefined : (
                    <SettingsPanel>
                        <label className="text-body-sm flex min-h-9 items-center gap-3" htmlFor="s-result-mail">
                            <input
                                checked={resultMail}
                                className="accent-foreground size-4"
                                id="s-result-mail"
                                onChange={(event) => edit("resultMail", event.target.checked)}
                                type="checkbox"
                            />
                            <Trans>Ergebnis nach jeder regelmäßigen Prüfung per Mail an Inhaber und Admins</Trans>
                        </label>
                    </SettingsPanel>
                )}
                <SettingsPanel>
                    <Field hint={t`Mails gehen erst ab diesem Schweregrad raus.`} id="s-severity" label={t`Meldung ab Schweregrad`}>
                        <OptionSelect
                            aria-describedby="s-severity-hint"
                            disabled={!limits.alerts}
                            id="s-severity"
                            onValueChange={(next) => edit("severity", next)}
                            value={severity}
                        >
                            <option value="high">{i18n._(SEVERITY_LABEL.high)}</option>
                            <option value="medium">{i18n._(SEVERITY_LABEL.medium)}</option>
                            <option value="low">{i18n._(SEVERITY_LABEL.low)}</option>
                        </OptionSelect>
                    </Field>
                    <Field hint={t`Mehrere Adressen mit Komma trennen.`} id="s-recipients" label={t`Empfänger der Meldungen`}>
                        <Input
                            aria-describedby="s-recipients-hint"
                            disabled={!limits.alerts}
                            id="s-recipients"
                            onChange={(event) => edit("recipients", event.target.value)}
                            value={recipients}
                        />
                    </Field>
                </SettingsPanel>
                <SettingsPanel>
                    <fieldset className="grid gap-4">
                        <legend className="font-semibold">
                            <Trans>Monatsbericht an den Kunden</Trans>
                        </legend>
                        {limits.alerts ? (
                            <p className="text-body-sm text-muted-foreground">
                                <Trans>
                                    Am 1. jedes Monats um 7 Uhr geht eine Mail an die Empfänger: die Zahlen der letzten Prüfung des Vormonats, was sich seit
                                    dem letzten Bericht geändert hat und die fünf wichtigsten offenen Beobachtungen. Gab es im Monat keine abgeschlossene
                                    Prüfung, geht keine Mail raus.
                                </Trans>
                            </p>
                        ) : undefined}
                        <label className="text-body-sm flex min-h-9 items-center gap-3" htmlFor="s-report-on">
                            <input
                                checked={reportOn}
                                className="accent-foreground size-4"
                                disabled={!limits.alerts}
                                id="s-report-on"
                                onChange={(event) => edit("reportOn", event.target.checked)}
                                type="checkbox"
                            />
                            <Trans>Monatsbericht verschicken</Trans>
                        </label>
                        <Field
                            hint={t`Bis zu 10 Adressen, mit Komma getrennt. Jede Mail hat einen Link zum Abbestellen.`}
                            id="s-report-recipients"
                            label={t`Empfänger des Monatsberichts`}
                        >
                            <Input
                                aria-describedby="s-report-recipients-hint"
                                disabled={!limits.alerts}
                                id="s-report-recipients"
                                onChange={(event) => edit("reportRecipients", event.target.value)}
                                value={reportRecipients}
                            />
                        </Field>
                        {limits.whiteLabel && clientId !== "" && addresses(reportRecipients).length === 0 ? (
                            <p className="text-body-sm text-muted-foreground">
                                {reportContacts === 0 ? (
                                    <Trans>Ohne eigene Adressen geht der Bericht an niemanden: Der Kunde hat noch keine Ansprechpartner.</Trans>
                                ) : (
                                    <>
                                        {reportClientName === undefined ? (
                                            <Trans>Ohne eigene Adressen geht der Bericht an die Ansprechpartner des gewählten Kunden</Trans>
                                        ) : (
                                            <Trans>Ohne eigene Adressen geht der Bericht an die Ansprechpartner von {reportClientName}</Trans>
                                        )}
                                        {reportContacts === undefined ? undefined : (
                                            <>
                                                {" ("}
                                                <Plural one="# Person" other="# Personen" value={reportContacts} />
                                                {")"}
                                            </>
                                        )}
                                        {"."}
                                    </>
                                )}{" "}
                                <Link className="underline underline-offset-[0.2em]" params={{ clientId }} to="/clients/$clientId">
                                    <Trans>Ansprechpartner ansehen</Trans>
                                </Link>
                            </p>
                        ) : undefined}
                        {site.reportNextAt && reportOn && site.clientReport?.enabled ? (
                            <p className="text-body-sm text-muted-foreground">
                                <Trans>
                                    Nächster Versand:{" "}
                                    {i18n.date(new Date(site.reportNextAt), { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Berlin" })}
                                </Trans>
                            </p>
                        ) : undefined}
                    </fieldset>
                </SettingsPanel>
            </SettingsGroup>
            <SettingsGroup description={t`Wohin „Als Aufgabe“ eine Beobachtung schickt.`} id={SECTION.issues.id} title={i18n._(SECTION.issues.title)}>
                <SettingsPanel>
                    <Field
                        error={failure?.field === "issue" ? failure.message : undefined}
                        hint={t`GitHub: owner/repository. GitLab: die Adresse des Projekts. Damit öffnet „Als Aufgabe“ die Seite für eine neue Aufgabe, schon ausgefüllt.`}
                        id="s-issue"
                        label={t`Ziel für Aufgaben`}
                    >
                        <Input
                            aria-describedby="s-issue-hint"
                            id="s-issue"
                            maxLength={300}
                            onChange={(event) => edit("issueTarget", event.target.value)}
                            placeholder="owner/repository"
                            value={issueTarget}
                        />
                    </Field>
                </SettingsPanel>
            </SettingsGroup>
            {/* Stays at the foot of the screen while the form is in view, so saving does not wait for a scroll to the end. */}
            <div className="bg-card sticky bottom-3 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 border p-4">
                <Button disabled={pending} type="submit">
                    <Trans>Speichern</Trans>
                </Button>
                <p aria-live="polite" className="text-body-sm text-muted-foreground">
                    {justSaved ? t`Gespeichert.` : unsaved ? t`Ungespeicherte Änderungen.` : ""}
                </p>
                {failure !== undefined && failure.field === undefined ? (
                    <p className="text-body-sm text-destructive font-semibold" role="alert">
                        {failure.message}
                    </p>
                ) : undefined}
            </div>
        </form>
    );
};
