import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useMutation } from "@lunora/react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useDeferredValue, useRef, useState } from "react";
import type { ChangeEvent, FormEvent, ReactNode } from "react";

import { api } from "../../../lunora/_generated/api";
import type { RowProblem, SiteListRow } from "../../../lunora/lib/site-list";
import { decodeList, parseSiteList } from "../../../lunora/lib/site-list";
import { CADENCES, cadenceAllowed } from "../../../lunora/plans";
import type { Cadence } from "../../../lunora/plans";
import { describedBy } from "~/components/app/described-by";
import { Field } from "~/components/app/field";
import { useMe } from "~/components/app/me-context";
import { useOrgData } from "~/components/app/org-data";
import { PlanFull } from "~/components/app/plan-full";
import { Button } from "~/components/ui/button";
import { buttonVariants } from "~/components/ui/button-variants";
import { Card, CardContent } from "~/components/ui/card";
import { OptionSelect } from "~/components/ui/option-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { usePostHog } from "~/hooks/use-posthog";
import { CADENCE_WORD } from "~/lib/cadence-word";
import { addressProblem, errorMessage } from "~/lib/errors";
import { cadenceHint } from "~/lib/intl/messages";

/** A list of 25 websites is a few kilobytes; anything far beyond that is another file. */
const MAX_FILE_BYTES = 100_000;

/** The reasons that are about the list; the ones about an address are worded in `lib/errors.ts`. */
const LIST_PROBLEM: Partial<Record<RowProblem | "taken", MessageDescriptor>> = {
    "client-long": msg`Der Name des Kunden ist zu lang.`,
    columns: msg`Zu viele Spalten. Erlaubt sind Adresse, Name und Kunde.`,
    "name-long": msg`Der Name ist zu lang.`,
    taken: msg`Diese Website ist in der Organisation schon angelegt.`,
    twice: msg`Diese Website steht schon weiter oben in der Liste.`,
};

type CheckedRow = Omit<SiteListRow, "problem"> & { problem?: RowProblem | "taken" };

const cell = "@max-[40rem]:block @max-[40rem]:px-0 @max-[40rem]:py-0.5 whitespace-normal wrap-anywhere";
const label = "@max-[40rem]:before:text-muted-foreground @max-[40rem]:before:content-[attr(data-label)_':_']";

const Preview = ({ rows }: { rows: readonly CheckedRow[] }): ReactNode => {
    const { i18n, t } = useLingui();

    return (
        <Table className="@max-[40rem]:block">
            <caption className="sr-only">
                <Trans>Was aus deiner Liste wird</Trans>
            </caption>
            <TableHeader className="@max-[40rem]:sr-only">
                <TableRow>
                    <TableHead>
                        <Trans>Website</Trans>
                    </TableHead>
                    <TableHead className="w-1/4">
                        <Trans>Name</Trans>
                    </TableHead>
                    <TableHead className="w-1/4">
                        <Trans>Kunde</Trans>
                    </TableHead>
                </TableRow>
            </TableHeader>
            <TableBody className="@max-[40rem]:block">
                {rows.map((row) => {
                    const listProblem = row.problem === undefined ? undefined : LIST_PROBLEM[row.problem];

                    return (
                        <TableRow className="align-top @max-[40rem]:block @max-[40rem]:py-3" key={row.line}>
                            <TableCell className={cell}>
                                <span className="font-mono text-body-sm">{row.host ?? row.address}</span>
                                {row.problem === undefined ? undefined : (
                                    <span className="block text-body-sm font-semibold text-destructive">
                                        <Trans>Zeile {row.line}:</Trans> {listProblem === undefined ? addressProblem(row.problem, i18n) : i18n._(listProblem)}
                                    </span>
                                )}
                            </TableCell>
                            <TableCell className={`${cell} ${row.name === "" ? "@max-[40rem]:hidden" : label}`} data-label={t`Name`}>
                                {row.name === "" ? <span className="text-muted-foreground">–</span> : row.name}
                            </TableCell>
                            <TableCell className={`${cell} ${row.client === "" ? "@max-[40rem]:hidden" : label}`} data-label={t`Kunde`}>
                                {row.client === "" ? <span className="text-muted-foreground">–</span> : row.client}
                            </TableCell>
                        </TableRow>
                    );
                })}
            </TableBody>
        </Table>
    );
};

/**
 * Adds many websites from a pasted list or a file. The file is read in the browser and only fills the text field, so what is sent is what
 * the person sees. The list goes out as a whole once no row has a problem.
 */
// react-doctor-disable-next-line react-doctor/no-high-complexity-react-function -- a form whose branches are the states of one list
export const SiteImport = (): ReactNode => {
    const { organizationId } = useMe();
    const { limits, plan, ready, sites } = useOrgData();
    const { i18n, t } = useLingui();
    const navigate = useNavigate();
    const { capture } = usePostHog();
    const { mutate: createMany, pending } = useMutation(api.sites.createMany);
    const [text, setText] = useState("");
    const [language, setLanguage] = useState<"de" | "en">("de");
    const [cadence, setCadence] = useState<Cadence>("monthly");
    const [failure, setFailure] = useState<string>();
    const [fileError, setFileError] = useState<string>();
    const [showErrors, setShowErrors] = useState(false);
    const field = useRef<HTMLTextAreaElement>(null);
    const taken = new Set(sites.map((entry) => entry.site.host));
    const rows = parseSiteList(useDeferredValue(text)).map((row): CheckedRow => (row.problem === undefined && row.host !== undefined && taken.has(row.host) ? { ...row, problem: "taken" } : row));
    const wrong = rows.filter((row) => row.problem !== undefined).length;
    const room = Math.max(0, limits.sites - sites.length);
    const over = ready && rows.length > room;
    const problem = over
        ? t`Dein Plan hat noch Platz für ${room}. Kürze die Liste.`
        : wrong > 0
          ? t`Verbessere die markierten Zeilen oder lösche sie.`
          : showErrors && rows.length === 0
            ? t`Füge mindestens eine Adresse ein.`
            : undefined;

    const readFile = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
        const input = event.target;
        const file = input.files?.[0];

        setFileError(undefined);

        if (file === undefined) {
            return;
        }

        if (file.size > MAX_FILE_BYTES) {
            setFileError(t`Die Datei ist zu groß für eine Liste von Websites.`);
        } else {
            const content = decodeList(await file.arrayBuffer());

            // A spreadsheet in its own format is an archive, no text.
            if (content.includes("\0") || content.startsWith("PK")) {
                setFileError(t`Das ist keine CSV-Datei. Speichere die Tabelle als CSV.`);
            } else {
                setText(content);
                field.current?.focus();
            }
        }

        // The same file can be chosen again after it was changed.
        input.value = "";
    };

    const submit = async (event: FormEvent): Promise<void> => {
        event.preventDefault();
        setFailure(undefined);
        setShowErrors(true);

        // Read again: the rows on the screen may be a keystroke behind the text.
        const list = parseSiteList(text);

        if (list.length === 0 || problem !== undefined || list.some((row) => row.problem !== undefined)) {
            field.current?.focus();

            return;
        }

        try {
            await createMany(
                {
                    cadence,
                    language,
                    sites: list.map(({ address, client, name }) => ({ address, ...(client === "" ? {} : { client }), ...(name === "" ? {} : { name }) })),
                },
                { shardKey: organizationId },
            );
            capture("site_created");
            await navigate({ to: "/sites/proofs" });
        } catch (error) {
            setFailure(errorMessage(error, i18n));
        }
    };

    if (ready && room === 0) {
        return <PlanFull limit={limits.sites} planName={plan.name} />;
    }

    return (
        <form className="grid gap-6" noValidate onSubmit={(event) => void submit(event)}>
            <Card>
                <CardContent className="grid gap-6">
                    <Field
                        error={problem}
                        hint={<Trans>Eine Website je Zeile. Name und Kunde sind freiwillig und stehen dahinter, mit Komma getrennt. Zellen aus einer Tabelle kannst du direkt einfügen. Einen Kunden, den es noch nicht gibt, legen wir an.</Trans>}
                        id="list"
                        label={t`Liste der Websites`}
                    >
                        <textarea
                            aria-describedby={describedBy("list", { error: problem, hint: true })}
                            aria-invalid={problem === undefined ? undefined : true}
                            autoCapitalize="none"
                            autoComplete="off"
                            autoCorrect="off"
                            className="min-h-48 w-full rounded-sm border border-input bg-card px-3 py-2 font-mono text-body-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                            id="list"
                            onChange={(event) => setText(event.target.value)}
                            placeholder={"beispiel-shop.de, Beispiel-Shop, Beispiel GmbH\npraxis-beispiel.de"}
                            ref={field}
                            rows={8}
                            spellCheck={false}
                            value={text}
                            wrap="off"
                        />
                    </Field>
                    <Field error={fileError} hint={<Trans>Die Datei füllt das Feld oben, dort kannst du sie noch ändern.</Trans>} id="file" label={t`Oder eine CSV-Datei wählen`}>
                        <input
                            accept=".csv,.txt,text/csv,text/plain"
                            aria-describedby={describedBy("file", { error: fileError, hint: true })}
                            className="w-full max-w-xl text-body-sm file:mr-3 file:min-h-9 file:cursor-pointer file:rounded-sm file:border file:border-input file:bg-card file:px-3"
                            id="file"
                            onChange={(event) => void readFile(event)}
                            type="file"
                        />
                    </Field>
                    <div className="grid max-w-xl items-start gap-6 @md:grid-cols-2">
                        <Field hint={t`Die Sprache der Mails und Berichte zu diesen Websites.`} id="language" label={t`Sprache`}>
                            <OptionSelect aria-describedby="language-hint" id="language" onValueChange={setLanguage} value={language}>
                                <option value="de">{t`Deutsch`}</option>
                                <option value="en">{t`Englisch`}</option>
                            </OptionSelect>
                        </Field>
                        <Field hint={cadenceHint(i18n, plan.name, i18n._(CADENCE_WORD[limits.cadence]))} id="cadence" label={t`Wie oft prüfen`}>
                            <OptionSelect aria-describedby="cadence-hint" id="cadence" onValueChange={setCadence} value={cadence}>
                                {[...CADENCES].reverse().map((option) => (
                                    <option disabled={!cadenceAllowed(limits, option)} key={option} value={option}>
                                        {i18n._(CADENCE_WORD[option])}
                                    </option>
                                ))}
                            </OptionSelect>
                        </Field>
                    </div>
                </CardContent>
            </Card>
            {rows.length === 0 ? undefined : (
                <Card aria-labelledby="preview-h" role="region">
                    <CardContent className="grid gap-4">
                        <div>
                            <h2 className="font-title text-title font-semibold" id="preview-h">
                                <Trans>Vorschau</Trans>
                            </h2>
                            <p className="text-body-sm text-muted-foreground" role="status">
                                <Plural one="# Website in der Liste" other="# Websites in der Liste" value={rows.length} />
                                {wrong > 0 ? (
                                    <>
                                        , <Plural one="# Zeile mit Fehler" other="# Zeilen mit Fehlern" value={wrong} />
                                    </>
                                ) : undefined}
                            </p>
                        </div>
                        <Preview rows={rows} />
                    </CardContent>
                </Card>
            )}
            {failure === undefined ? undefined : (
                <p className="font-semibold text-destructive" role="alert">
                    {failure}
                </p>
            )}
            <div className="flex flex-wrap gap-3">
                <Button disabled={pending || !ready} type="submit">
                    {pending ? <Trans>Wird angelegt …</Trans> : rows.length === 0 || problem !== undefined ? <Trans>Websites anlegen</Trans> : <Plural one="# Website anlegen" other="# Websites anlegen" value={rows.length} />}
                </Button>
                <Link className={buttonVariants({ variant: "outline" })} to="/sites">
                    <Trans>Abbrechen</Trans>
                </Link>
            </div>
        </form>
    );
};
