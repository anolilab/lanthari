import { Trans, useLingui } from "@lingui/react/macro";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { usePaidPlansOnSale } from "~/hooks/use-paid-plans";
import { formatWhen } from "~/lib/site-row";
import { cn } from "~/lib/utils";

/*
 * One line under a website's title that says what state it is in, and the one thing to do about it. It replaces the chip
 * row: a paused website says how to resume, a partial check what was missing, a running one that it runs.
 */

export interface SiteState {
    lastRun?: { at: number; notJudged?: boolean | undefined; partial: boolean; runId: string; state: "complete" | "failed" | "partial" };
    nextRunAt?: number | null;
    pauseReason?: "owner" | "plan" | "verification" | null;
    paused: boolean;
    verification: "lost" | "pending" | "verified";
}

type Tone = "attention" | "calm" | "partial";

const Banner = ({ action, children, tone }: { action?: ReactNode; children: ReactNode; tone: Tone }): ReactNode => (
    <div
        className={cn(
            "flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-md px-4 py-3",
            tone === "attention" && "border-2 border-foreground",
            tone === "partial" && "border border-dashed border-foreground",
            tone === "calm" && "bg-tint",
        )}
        role="status"
    >
        <p className="min-w-0 text-body-sm">{children}</p>
        {action}
    </div>
);

export const SiteStatus = ({ action, running, siteId, state }: { action?: ReactNode; running: boolean; siteId: string; state: SiteState }): ReactNode => {
    const { i18n } = useLingui();
    const paidPlans = usePaidPlansOnSale();

    if (state.verification === "pending") {
        return (
            <Banner tone="attention">
                <strong>
                    <Trans>Schritt 2 von 3: Inhaberschaft nachweisen.</Trans>
                </strong>{" "}
                <Trans>Erst danach prüfen wir die Website regelmäßig.</Trans>
            </Banner>
        );
    }

    if (state.verification === "lost") {
        return (
            <Banner tone="attention">
                <strong>
                    <Trans>Nachweis nicht mehr gefunden.</Trans>
                </strong>{" "}
                <Trans>Die Prüfungen sind pausiert, bis er wieder da ist.</Trans>
            </Banner>
        );
    }

    if (running) {
        return (
            <Banner tone="calm">
                <strong>
                    <Trans>Eine Prüfung läuft.</Trans>
                </strong>{" "}
                <Trans>Sie dauert meist zwei bis vier Minuten; das Ergebnis erscheint hier von selbst.</Trans>
            </Banner>
        );
    }

    if (state.paused) {
        return (
            <Banner action={action} tone="attention">
                <strong>
                    <Trans>Pausiert.</Trans>
                </strong>{" "}
                {state.pauseReason === "plan" ? (
                    paidPlans ? (
                        <Trans>Dein Tarif erlaubt nicht so viele aktive Websites. Mit einem größeren Tarif, oder wenn du eine andere Website pausierst, geht es weiter.</Trans>
                    ) : (
                        <Trans>Dein Tarif erlaubt nicht so viele aktive Websites. Wenn du eine andere Website pausierst, geht es weiter.</Trans>
                    )
                ) : (
                    <Trans>Es laufen keine geplanten Prüfungen, bis du sie fortsetzt.</Trans>
                )}
            </Banner>
        );
    }

    const last = state.lastRun;

    if (last?.state === "failed") {
        return (
            <Banner action={action} tone="attention">
                <strong>
                    <Trans>Die letzte Prüfung ist fehlgeschlagen</Trans>
                </strong>{" "}
                <Trans>({formatWhen(last.at, i18n)}). Wir versuchen es beim nächsten Termin wieder.</Trans>
            </Banner>
        );
    }

    if (last?.notJudged === true) {
        return (
            <Banner action={action} tone="partial">
                <strong>
                    <Trans>Nichts beurteilt</Trans>
                </strong>{" "}
                <Trans>
                    am {formatWhen(last.at, i18n)}: Die Adresse führt auf eine andere Website. Die Befunde stammen aus der Prüfung davor.{" "}
                    <Link className="text-link underline underline-offset-[0.2em]" params={{ runId: last.runId, siteId }} to="/sites/$siteId/runs/$runId">
                        Details
                    </Link>
                </Trans>
            </Banner>
        );
    }

    if (last?.state === "partial") {
        return (
            <Banner action={action} tone="partial">
                <strong>
                    <Trans>Teilweise geprüft</Trans>
                </strong>{" "}
                <Trans>
                    am {formatWhen(last.at, i18n)}: Nicht alles konnte geprüft werden.{" "}
                    <Link className="text-link underline underline-offset-[0.2em]" params={{ runId: last.runId, siteId }} to="/sites/$siteId/runs/$runId">
                        Was fehlte
                    </Link>
                </Trans>
            </Banner>
        );
    }

    return (
        <Banner action={action} tone="calm">
            {last ? <Trans>Zuletzt geprüft am {formatWhen(last.at, i18n)}.</Trans> : <Trans>Noch nicht geprüft.</Trans>}{" "}
            {state.nextRunAt ? <Trans>Nächste Prüfung am {formatWhen(state.nextRunAt, i18n)}.</Trans> : undefined}
        </Banner>
    );
};
