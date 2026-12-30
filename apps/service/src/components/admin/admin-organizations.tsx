import type { I18n } from "@lingui/core";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useMutation, usePaginatedQuery, useQuery } from "@lunora/react";
import type { SubscriptionError } from "@lunora/react";
import { useState } from "react";
import type { FormEvent } from "react";
import type { ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import { MAX_CONTACT_CAP_PER_CLIENT, MAX_CONTACT_CAP_PER_ORGANIZATION, MAX_CONTACTS_PER_CLIENT, MAX_CONTACTS_PER_ORGANIZATION } from "../../../lunora/lib/permissions";
import { PLANS } from "../../../lunora/plans";
import type { AdminView } from "../../../lunora/saas-ui/core";
import { DEFAULT_ADMIN_VIEW, ORGANIZATION_SEARCH_MAX, toOrganizationFilter } from "../../../lunora/saas-ui/core";
import { planLabel } from "../../../lunora/saas-ui/core/format";
import type { AdminTrial } from "../../../lunora/trials";
import { Field } from "~/components/app/field";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { OptionSelect } from "~/components/ui/option-select";
import { Skeleton } from "~/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { formatAdminDate } from "~/lib/admin";
import { errorMessage } from "~/lib/errors";
import { trialEndedAt, trialExtendBy, trialRunsUntil } from "~/lib/intl/messages";
import { useDebounced, useNow } from "~/lib/use-debounced";
import { AdminPage, DetailsSection, Facts, Failure, ListLoading, ListSearch, RowButton } from "./admin-page";
import { BODY, CELL, HEAD, LABEL, PILL, ROOMY, ROW, TABLE, WIDE } from "./cards";

/** Organisations per page. */
const PAGE = 50;

/** How long the search box waits for typing to stop before it restarts the list. */
const SEARCH_DEBOUNCE_MS = 250;

/** A plan's name as the catalog spells it; a plan since removed keeps its id. */
const planName = (id: string): string => PLANS.find((plan) => plan.id === id)?.name ?? planLabel(id);

/** How often a running trial checks whether its end has passed. */
const CLOCK_TICK_MS = 60_000;

/** Days an extension adds. */
const EXTEND_DAYS = 7;

const isRunning = (trial: AdminTrial, now: number): boolean => trial.endedAt === undefined && now < trial.endsAt;

/** Until when the trial runs, or when it ended. */
const trialText = (trial: AdminTrial, now: number, i18n: I18n): string => {
    const running = isRunning(trial, now);
    const day = formatAdminDate(running ? trial.endsAt : (trial.endedAt ?? trial.endsAt), i18n);

    return running ? trialRunsUntil(i18n, day) : trialEndedAt(i18n, day);
};

/** The trials of up to 100 organisations in one read: a query for each row would use up the 32 live queries a connection may hold. */
const useTrials = (organizationIds: readonly string[]): ReadonlyMap<string, AdminTrial> | undefined => {
    const trials = useQuery(api.trials.adminTrials, { organizationIds: [...organizationIds] });

    return trials === undefined ? undefined : new Map(trials.map((trial) => [trial.organizationId, trial]));
};

/** The two things a platform admin can do about a trial: end it now, add seven days. Each is logged and shows in the organisation's activity feed. */
const TrialSection = ({ organizationId }: { organizationId: string }): ReactNode => {
    const { i18n } = useLingui();
    const trials = useTrials([organizationId]);
    const { mutate: end, pending: ending } = useMutation(api.trials.adminEnd);
    const { mutate: extend, pending: extending } = useMutation(api.trials.adminExtend);
    const [error, setError] = useState<string>();
    const now = useNow(CLOCK_TICK_MS);
    const trial = trials?.get(organizationId);
    const run = (change: () => Promise<unknown>): void => {
        setError(undefined);
        change().catch((error_: unknown) => {
            setError(errorMessage(error_, i18n));
        });
    };

    if (trials === undefined) {
        return (
            <DetailsSection title={<Trans>Pro-Test</Trans>}>
                <Skeleton className="h-10" />
            </DetailsSection>
        );
    }

    return (
        <DetailsSection hint={trial === undefined ? <Trans>Diese Organisation hatte keinen Pro-Test.</Trans> : trialText(trial, now, i18n)} title={<Trans>Pro-Test</Trans>}>
            {trial === undefined ? undefined : (
                <div className="flex flex-wrap gap-2">
                    <Button disabled={extending || ending} onClick={() => run(() => extend({ days: EXTEND_DAYS, organizationId }))} size="sm" variant="outline">
                        {trialExtendBy(i18n, EXTEND_DAYS)}
                    </Button>
                    {isRunning(trial, now) ? (
                        <Button disabled={extending || ending} onClick={() => run(() => end({ organizationId }))} size="sm" variant="outline">
                            <Trans>Beenden</Trans>
                        </Button>
                    ) : undefined}
                </div>
            )}
            <Failure>{error}</Failure>
        </DetailsSection>
    );
};

/** A cap field as the form holds it: empty is the default, which is stored as `null`. */
const capOf = (text: string): number | null => (text.trim() === "" ? null : Number(text));

/**
 * An organisation's contact caps (clients' contacts per client and in all): empty is the default, a number is at most the ceiling
 * the server enforces. Changing them is in the organisation's activity feed; an organisation cannot set its own.
 */
const ContactCapsSection = ({ organizationId }: { organizationId: string }): ReactNode => {
    const { i18n, t } = useLingui();
    const caps = useQuery(api.contact_caps.adminCaps, { organizationIds: [organizationId] });
    const { mutate: save, pending } = useMutation(api.contact_caps.adminSet);
    const [draft, setDraft] = useState<{ perClient: string; perOrganization: string }>();
    const [error, setError] = useState<string>();

    if (caps === undefined) {
        return (
            <DetailsSection title={<Trans>Ansprechpartner</Trans>}>
                <Skeleton className="h-10" />
            </DetailsSection>
        );
    }

    const stored = caps[0];
    const value = draft ?? { perClient: String(stored?.perClient ?? ""), perOrganization: String(stored?.perOrganization ?? "") };
    const submit = (event: FormEvent): void => {
        event.preventDefault();
        setError(undefined);
        save({ organizationId, perClient: capOf(value.perClient), perOrganization: capOf(value.perOrganization) })
            .then(() => setDraft(undefined))
            .catch((error_: unknown) => {
                setError(errorMessage(error_, i18n));
            });
    };

    return (
        <DetailsSection hint={<Trans>So viele Ansprechpartner kann die Organisation einladen. Leer gilt der Standard.</Trans>} title={<Trans>Ansprechpartner</Trans>}>
            <form className="grid justify-items-start gap-3" onSubmit={submit}>
                <div className="grid w-full grid-cols-2 gap-3">
                    <Field id="caps-client" label={t`Je Kunde`}>
                        <Input
                            id="caps-client"
                            inputMode="numeric"
                            max={MAX_CONTACT_CAP_PER_CLIENT}
                            min={1}
                            onChange={(event) => setDraft({ ...value, perClient: event.target.value })}
                            placeholder={String(MAX_CONTACTS_PER_CLIENT)}
                            type="number"
                            value={value.perClient}
                        />
                    </Field>
                    <Field id="caps-organization" label={t`Gesamt`}>
                        <Input
                            id="caps-organization"
                            inputMode="numeric"
                            max={MAX_CONTACT_CAP_PER_ORGANIZATION}
                            min={1}
                            onChange={(event) => setDraft({ ...value, perOrganization: event.target.value })}
                            placeholder={String(MAX_CONTACTS_PER_ORGANIZATION)}
                            type="number"
                            value={value.perOrganization}
                        />
                    </Field>
                </div>
                <Button disabled={pending || draft === undefined} size="sm" type="submit" variant="outline">
                    <Trans>Speichern</Trans>
                </Button>
                <Failure>{error}</Failure>
            </form>
        </DetailsSection>
    );
};

const useOrganizations = (filter: ReturnType<typeof toOrganizationFilter>, onFailure: (failure: SubscriptionError) => void) =>
    usePaginatedQuery(api.saas.listOrganizations, filter, { initialNumItems: PAGE, onError: onFailure });

type Organization = ReturnType<typeof useOrganizations>["results"][number];

const organizationName = (organization: Organization): string => (organization.name === "" ? organization.organizationId : organization.name);

/** One load of the list as table rows, with its own read of the trials. */
const Rows = ({ onOpen, openId, organizations }: { onOpen: (id: string) => void; openId: string | undefined; organizations: readonly Organization[] }): ReactNode => {
    const { i18n, t } = useLingui();
    const trials = useTrials(organizations.map((organization) => organization.organizationId));
    const now = useNow(CLOCK_TICK_MS);

    return organizations.map((organization) => {
        const trial = trials?.get(organization.organizationId);

        return (
            <TableRow className={ROW} key={organization._id}>
                <TableCell className={`${CELL} ${WIDE} whitespace-normal`}>
                    <RowButton id={organization.organizationId} onOpen={() => onOpen(organization.organizationId)} open={openId === organization.organizationId}>
                        {organizationName(organization)}
                    </RowButton>
                    <span className="block font-mono text-caption text-muted-foreground [overflow-wrap:anywhere]">{organization.slug}</span>
                </TableCell>
                <TableCell className={`${CELL} ${LABEL}`} data-label={t`Plan`}>
                    {planName(organization.plan)}
                </TableCell>
                <TableCell className={`${CELL} ${LABEL} tabular-nums`} data-label={t`Plätze`}>
                    {i18n.number(organization.seats)}
                </TableCell>
                <TableCell className={`${CELL} ${LABEL} ${WIDE}`} data-label={t`Pro-Test`}>
                    {trials === undefined ? (
                        <Skeleton className="h-5 w-32" />
                    ) : trial === undefined ? (
                        <span className="text-muted-foreground">–</span>
                    ) : isRunning(trial, now) ? (
                        <Badge className={PILL}>{trialText(trial, now, i18n)}</Badge>
                    ) : (
                        <span className="text-muted-foreground">{trialText(trial, now, i18n)}</span>
                    )}
                </TableCell>
                <TableCell className={`p-4 ${ROOMY}`}>{formatAdminDate(organization.updatedAt, i18n)}</TableCell>
            </TableRow>
        );
    });
};

/** The list in parts of one load each, so each part's trials are one read. */
const partsOf = (rows: readonly Organization[]): Organization[][] => Array.from({ length: Math.ceil(rows.length / PAGE) }, (_, index) => rows.slice(index * PAGE, (index + 1) * PAGE));

/** Every organisation, searched and filtered by plan on the server, 50 to a load. What an organisation can change is its own; the admin can end or extend its trial and set its contact caps. */
export const AdminOrganizations = ({ onFailure }: { onFailure: (failure: SubscriptionError) => void }): ReactNode => {
    const { i18n, t } = useLingui();
    const [view, setView] = useState<AdminView>(DEFAULT_ADMIN_VIEW);
    const [openId, setOpenId] = useState<string>();
    const search = useDebounced(view.search, SEARCH_DEBOUNCE_MS);
    const filter = toOrganizationFilter({ ...view, search });
    const organizations = useOrganizations(filter, onFailure);
    const totals = useQuery(api.saas.organizationTotals, filter, { onError: onFailure });
    const rows = organizations.status === "LoadingFirstPage" ? undefined : organizations.results;
    const chosen = rows?.find((organization) => organization.organizationId === openId);

    let body: ReactNode;

    if (rows === undefined) {
        body = <ListLoading />;
    } else if (rows.length === 0) {
        body = (
            <p className="p-6 text-muted-foreground">
                <Trans>Zu dieser Auswahl gibt es keine Organisationen.</Trans>
            </p>
        );
    } else {
        body = (
            <Table className={TABLE}>
                <caption className="sr-only">
                    <Trans>Organisationen der Plattform</Trans>
                </caption>
                {/* react-doctor-disable-next-line react-doctor/duplicate-jsx-subtree -- two different tables that happen to share their first header cells */}
                <TableHeader className={HEAD}>
                    <TableRow>
                        <TableHead>
                            <Trans>Organisation</Trans>
                        </TableHead>
                        <TableHead>
                            <Trans>Plan</Trans>
                        </TableHead>
                        <TableHead>
                            <Trans>Plätze</Trans>
                        </TableHead>
                        <TableHead>
                            <Trans>Pro-Test</Trans>
                        </TableHead>
                        <TableHead className={ROOMY}>
                            <Trans>Zuletzt geändert</Trans>
                        </TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody className={BODY}>
                    {partsOf(rows).map((part) => (
                        <Rows key={part[0]?._id} onOpen={setOpenId} openId={chosen?.organizationId} organizations={part} />
                    ))}
                </TableBody>
            </Table>
        );
    }

    return (
        <AdminPage
            details={
                chosen && {
                    body: (
                        // Keyed by the organisation: a draft or an error of one never shows on another.
                        <div key={chosen.organizationId}>
                            <Facts
                                items={[
                                    { label: <Trans>Plan</Trans>, value: planName(chosen.plan) },
                                    { label: <Trans>Plätze</Trans>, value: i18n.number(chosen.seats) },
                                    { label: <Trans>Geändert</Trans>, value: formatAdminDate(chosen.updatedAt, i18n) },
                                    { label: <Trans>Kennung</Trans>, mono: true, value: chosen.organizationId },
                                ]}
                            />
                            <TrialSection organizationId={chosen.organizationId} />
                            <ContactCapsSection organizationId={chosen.organizationId} />
                        </div>
                    ),
                    id: chosen.organizationId,
                    subtitle: chosen.slug,
                    title: organizationName(chosen),
                }
            }
            onClose={() => setOpenId(undefined)}
            subtitle={
                totals ? (
                    <span aria-live="polite" className="tabular-nums">
                        <Plural one="# Organisation" other="# Organisationen" value={totals.organizations} /> · <Plural one="# Platz" other="# Plätze" value={totals.seats} />
                    </span>
                ) : (
                    <Trans>Alle Organisationen der Plattform</Trans>
                )
            }
            title={t`Organisationen`}
        >
            <Card className="gap-0 py-0">
                <div className="grid gap-3 border-b p-4 @min-[40rem]:grid-cols-[minmax(0,1fr)_12rem]">
                    <ListSearch
                        id="admin-org-search"
                        label={t`Organisationen suchen`}
                        maxLength={ORGANIZATION_SEARCH_MAX}
                        onChange={(event) => setView({ ...view, search: event.target.value })}
                        placeholder={t`Name oder Kürzel`}
                        value={view.search}
                    />
                    <div>
                        <Label className="sr-only" htmlFor="admin-org-plan">
                            <Trans>Plan</Trans>
                        </Label>
                        <OptionSelect id="admin-org-plan" onValueChange={(next) => setView({ ...view, plan: next })} value={view.plan}>
                            <option value="all">{t`Alle Pläne`}</option>
                            {PLANS.map((plan) => (
                                <option key={plan.id} value={plan.id}>
                                    {plan.name}
                                </option>
                            ))}
                        </OptionSelect>
                    </div>
                </div>
                {body}
                {rows !== undefined && (organizations.status === "CanLoadMore" || organizations.status === "LoadingMore") ? (
                    <div className="border-t p-4">
                        <Button
                            disabled={organizations.status === "LoadingMore"}
                            onClick={() => {
                                organizations.loadMore(PAGE);
                            }}
                            variant="outline"
                        >
                            <Trans>Mehr laden</Trans>
                        </Button>
                    </div>
                ) : undefined}
            </Card>
        </AdminPage>
    );
};
