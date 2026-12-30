import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import type { PublicCheckCode } from "../../../lunora/lib/public-check";
import type { CheckOrigin } from "../../../lunora/lib/check-origin";
import { SNAPSHOT } from "../../../lunora/lib/public-check-limits";
import { readReport } from "../../../lunora/lib/report";
import type { ReportView as Report } from "../../../lunora/lib/report";
import { FREE_CHECK_ACTION } from "../../../lunora/lib/turnstile-action";
import { PublicFrame } from "~/components/landing/public-frame";
import { HEADLINE, PAD, PageSheet } from "~/components/landing/page-sheet";
import { MonitorOffer } from "~/components/report/monitor-offer";
import { ReportView } from "~/components/report/report-view";
import { freeCheckLimitNote } from "~/components/topics/shared";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Separator } from "~/components/ui/separator";
import { Skeleton } from "~/components/ui/skeleton";
import { Spinner } from "~/components/ui/spinner";
import { usePostHog } from "~/hooks/use-posthog";
import type { BlogLocale } from "~/lib/blog/posts";
import { toBlogLocale } from "~/lib/blog/posts";
import { originOfLocation } from "~/lib/check-origin";
import { cn } from "~/lib/utils";
import { CHECKER_NAME } from "~/lib/checker-identity";

declare module "@tanstack/react-router" {
    interface HistoryState {
        /** Set by the landing page's check form: start the check for the address in the field as soon as the page is ready. */
        autostart?: boolean;
        /** Set when a finished check leads to its result's page: this visitor ran it. `reused` says it came from an earlier check. Survives a reload, is not in the link. */
        ownCheck?: { reused: boolean };
    }
}

const SITE_KEY = import.meta.env["VITE_TURNSTILE_SITE_KEY"] as string | undefined;

/** The server answers with a code; the sentence for it is chosen here, in the visitor's language. */
const REFUSALS: Record<PublicCheckCode, MessageDescriptor> = {
    bad_address: msg`Das ist keine öffentliche Adresse. Prüfen lassen sich nur Websites, die im Internet erreichbar sind.`,
    bot_check_failed: msg`Die Sicherheitsabfrage hat nicht geklappt. Bitte lade die Seite neu und versuche es noch einmal.`,
    budget_exhausted: msg`Die kostenlosen Prüfungen sind in diesem Monat aufgebraucht. Mit einem Konto geht es weiter.`,
    engine_error: msg`Die Prüfung ist gerade nicht erreichbar. Versuche es später noch einmal.`,
    killed: msg`Die Prüfung ist im Moment ausgeschaltet.`,
    rate_limited: msg`Du hast gerade mehrere Websites geprüft. Warte etwas oder lege ein Konto an.`,
    robots_blocked: msg`Die robots.txt dieser Website sperrt sie für die Prüfung (${CHECKER_NAME}). Von der Website wurde kein Seiteninhalt gespeichert oder ausgegeben. Wenn du die Website betreibst, erlaubst du die Prüfung mit einem Abschnitt für ${CHECKER_NAME} in der robots.txt, oder du bestätigst deine Domain und prüfst mit einem Konto.`,
    robots_unreadable: msg`Die robots.txt dieser Website antwortet mit einem Serverfehler oder gar nicht, deshalb liest die Prüfung (${CHECKER_NAME}) die Website nicht. Von der Website wurde kein Seiteninhalt gespeichert oder ausgegeben. Wenn du die Website betreibst, musst du die robots.txt reparieren; ein Abschnitt für ${CHECKER_NAME} hilft dabei nicht.`,
    site_blocked: msg`Für diese Website findet auf Wunsch der betroffenen Seite keine kostenlose Prüfung statt.`,
    site_unreachable: msg`Die Website hat nicht geantwortet. Prüfe die Adresse oder versuche es später noch einmal.`,
};

/** The message for a code the server sent; a code this page does not know (an answer from another build) has none. */
const refusalOf = (code: string | undefined): MessageDescriptor | undefined => (code !== undefined && Object.hasOwn(REFUSALS, code) ? REFUSALS[code as PublicCheckCode] : undefined);

const GENERIC_FAILURE = msg`Das hat nicht geklappt. Versuche es noch einmal.`;

declare global {
    interface Window {
        turnstile?: { render: (element: HTMLElement, options: { action: string; callback: (token: string) => void; sitekey: string }) => string; reset: (id?: string) => void };
    }
}

/** What a finished check gives the page: the report, and the token of the stored result's own page (none when the server could not store it). */
interface Checked {
    host: string;
    report: Report;
    reused: boolean;
    token: string | undefined;
}

const runCheck = async (address: string, locale: BlogLocale, token: string | undefined, from: CheckOrigin): Promise<{ failure: MessageDescriptor } | Checked> => {
    try {
        const response = await fetch("/api/check", { body: JSON.stringify({ address, from, locale, token }), headers: { "content-type": "application/json" }, method: "POST" });
        if (!response.ok) {
            const error = (await response.json()) as { code?: string };

            return { failure: refusalOf(error.code) ?? GENERIC_FAILURE };
        }

        const body = (await response.json()) as { origin?: string; report?: unknown; reused?: boolean; token?: string | null };
        const report = body.report ? readReport(JSON.stringify(body.report)) : undefined;

        if (!report || !body.origin) {
            return { failure: GENERIC_FAILURE };
        }

        return { host: new URL(body.origin).hostname, report, reused: body.reused === true, token: typeof body.token === "string" ? body.token : undefined };
    } catch {
        return { failure: REFUSALS["engine_error"] ?? GENERIC_FAILURE };
    }
};

/** Whole seconds since `running` turned true, counted once a second; 0 while nothing runs. */
const useElapsedSeconds = (running: boolean): number => {
    const [seconds, setSeconds] = useState(0);

    useEffect(() => {
        if (!running) {
            return undefined;
        }

        const startedAt = Date.now();
        setSeconds(0);
        const timer = setInterval(() => setSeconds(Math.floor((Date.now() - startedAt) / 1000)), 1000);

        return () => clearInterval(timer);
    }, [running]);

    return seconds;
};

const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** Where the report will appear, while it is being made: the shape of its tiles, so the page does not jump when it arrives. Decorative. */
const ReportPlaceholder = (): ReactNode => (
    <div aria-hidden="true" className="grid gap-4 print:hidden">
        <div className="grid grid-cols-2 gap-4 min-[900px]:grid-cols-4">
            <Skeleton className="h-28 rounded-none" />
            <Skeleton className="h-28 rounded-none" />
            <Skeleton className="h-28 rounded-none" />
            <Skeleton className="h-28 rounded-none" />
        </div>
        <Skeleton className="h-44 rounded-none" />
    </div>
);

/** The free check for anyone: no account. The answer is the report, a link to it that lives a week, and the way on to monitoring. */
export function PublicCheckPage({ prefill }: { prefill: string | undefined }): ReactNode {
    const days = SNAPSHOT.keepDays;
    const { i18n, t } = useLingui();
    const [address, setAddress] = useState(prefill ?? "");
    const [token, setToken] = useState<string>();
    const autostart = useLocation({ select: (location) => location.state.autostart === true });
    const checkOrigin = useLocation({ select: originOfLocation });
    const started = useRef(false);
    const { capture } = usePostHog();
    const navigate = useNavigate();
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<MessageDescriptor>();
    const [result, setResult] = useState<Checked>();
    const widget = useRef<HTMLDivElement>(null);
    const time = clock(useElapsedSeconds(busy));

    useEffect(() => {
        if (!SITE_KEY || !widget.current) {
            return;
        }

        const element = widget.current;
        const render = (): void => {
            if (window.turnstile && element.childElementCount === 0) {
                window.turnstile.render(element, { action: FREE_CHECK_ACTION, callback: setToken, sitekey: SITE_KEY });
            }
        };

        if (window.turnstile) {
            render();

            return;
        }

        const script = Object.assign(document.createElement("script"), { async: true, onload: render, src: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" });

        document.head.appendChild(script);
    }, []);

    const execute = async (): Promise<void> => {
        capture("free_check_started");
        const outcome = await runCheck(address, toBlogLocale(i18n.locale), token, checkOrigin);

        if ("failure" in outcome) {
            setFailure(outcome.failure);
        } else if (outcome.token === undefined) {
            // The server could not store the result: it lives on this page only.
            setResult(outcome);
        } else if (widget.current) {
            // The result has a page of its own: there a reload shows it again. Not when the visitor has left this page meanwhile.
            await navigate({ params: { token: outcome.token }, state: { ownCheck: { reused: outcome.reused } }, to: "/check/$token" });
        }

        setBusy(false);
        window.turnstile?.reset();
        setToken(undefined);
    };

    const submit = (event: FormEvent): void => {
        event.preventDefault();
        setBusy(true);
        setFailure(undefined);
        setResult(undefined);
        void execute();
    };

    // The landing page's form asks for the check to start by itself, once the bot check has given its token. The request is
    // dropped from the history entry as soon as it is used, so reloading the page does not run the check again.
    /* oxlint-disable react-hooks/exhaustive-deps -- reacts to the bot-check token only; `started` makes the rest a one-off read */
    // react-doctor-disable-next-line react-doctor/no-fetch-in-effect, react-doctor/no-set-state-after-await-in-effect -- runs at most once (`started`), is the one check the visitor asked for, and the page is its only reader, so there is no stale result to guard against
    useEffect(() => {
        if (!autostart || started.current || address.trim() === "" || (SITE_KEY !== undefined && token === undefined)) {
            return;
        }

        started.current = true;
        setBusy(true);
        window.history.replaceState({ ...window.history.state, autostart: undefined }, "");
        void execute();
        // react-doctor-disable-next-line react-doctor/exhaustive-deps -- the effect reacts to the bot-check token only; `started` makes the rest a one-off read
    }, [token]);
    /* oxlint-enable react-hooks/exhaustive-deps */

    return (
        <PublicFrame>
            <PageSheet className={cn(PAD, "py-12 min-[900px]:py-14")}>
                <div className="grid gap-10">
                    <section className="@container grid gap-3">
                        <h1 className={HEADLINE}>
                            <Trans>Prüfe eine Website kostenlos</Trans>
                        </h1>
                        <p className="text-muted-foreground">
                            <Trans>Gib die Adresse ein. Lanthari liest die Website und nennt, was auffällt: Datenschutz, rechtliche Pflichtseiten, Technik. Ohne Konto. Der Bericht wird {days} Tage gespeichert, damit du ihn weitergeben kannst.</Trans>
                        </p>
                        <form className="grid gap-3 @md:grid-cols-[1fr_auto]" noValidate onSubmit={submit}>
                            <label className="col-span-full text-body-sm font-semibold" htmlFor="pc-address">
                                <Trans>Adresse der Website</Trans>
                            </label>
                            <Input aria-describedby={failure ? "pc-error" : undefined} aria-invalid={failure && (failure === REFUSALS["bad_address"] || failure === REFUSALS["site_unreachable"]) ? true : undefined} autoCapitalize="none" autoComplete="off" id="pc-address" inputMode="url" onChange={(event) => setAddress(event.target.value)} placeholder={t`beispiel-shop.de`} required spellCheck={false} value={address} />
                            <Button disabled={busy || address.trim() === "" || (SITE_KEY !== undefined && token === undefined)} type="submit">
                                {busy ? (
                                    <>
                                        <Spinner />
                                        <Trans>Wird geprüft …</Trans>
                                    </>
                                ) : (
                                    <Trans>Prüfen</Trans>
                                )}
                            </Button>
                            <p className="col-span-full text-body-sm text-muted-foreground" data-check-notice="">
                                <Trans>
                                    Es gelten die{" "}
                                    <Link className="text-link underline underline-offset-[0.2em]" to="/terms">
                                        Nutzungsbedingungen
                                    </Link>{" "}
                                    (Prüfung ohne Konto). Der Bericht wird {days} Tage gespeichert.
                                </Trans>
                            </p>
                            <p className="col-span-full text-body-sm text-muted-foreground" data-check-limits="">
                                {freeCheckLimitNote(i18n)}
                            </p>
                            {failure ? (
                                <p className="col-span-full font-semibold text-destructive" id="pc-error" role="alert">
                                    {i18n._(failure)}
                                </p>
                            ) : undefined}
                            <div className="col-span-full" ref={widget} />
                            <p className="col-span-full flex flex-wrap items-center gap-x-3 gap-y-1 text-body-sm text-muted-foreground" role="status">
                                {busy ? (
                                    <>
                                        <Spinner />
                                        <span>
                                            <Trans>Die Website wird gelesen. Das dauert meist ein bis zwei Minuten.</Trans>
                                        </span>
                                        {/* Counted for the eye only: a screen reader would read it out every second. */}
                                        <span aria-hidden="true" className="tabular-nums">
                                            <Trans>Läuft seit {time}</Trans>
                                        </span>
                                    </>
                                ) : SITE_KEY !== undefined && token === undefined ? (
                                    <Trans>Einen Moment: Die Sicherheitsabfrage läuft noch, dann lässt sich die Prüfung starten.</Trans>
                                ) : (
                                    <Trans>Die Prüfung dauert meist ein bis zwei Minuten.</Trans>
                                )}
                            </p>
                        </form>
                    </section>
                    {busy ? (
                        <>
                            <Separator className="print:hidden" />
                            <ReportPlaceholder />
                        </>
                    ) : result ? (
                        <>
                            {/* The form and the report ran into each other: a rule between them, and the grid's gap on both sides of it. */}
                            <Separator className="print:hidden" />
                            <Result checked={result} />
                        </>
                    ) : undefined}
                </div>
            </PageSheet>
        </PublicFrame>
    );
}

const Result = ({ checked: { host, report } }: { checked: Checked }): ReactNode => {
    const { t } = useLingui();
    const section = useRef<HTMLElement>(null);

    // The check takes a minute or two: when the report is there, focus (and the view) goes to it.
    useEffect(() => {
        section.current?.focus();
    }, []);

    return (
        <section aria-label={t`Ergebnis`} className="grid gap-6 focus-visible:outline-none" ref={section} tabIndex={-1}>
            <ReportView report={report} siteName={host} />
            <MonitorOffer host={host} />
        </section>
    );
};
