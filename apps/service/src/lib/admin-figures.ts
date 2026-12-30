/** The words and sums of the platform admin's page of figures. */
import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";

import type { AssistantFamily } from "../../lunora/lib/assistant-family";
import type { Metric } from "../../lunora/lib/metrics";
import { METRICS, utcDay } from "../../lunora/lib/metrics";

const DAY_MS = 24 * 60 * 60 * 1000;

export const METRIC_LABEL: Readonly<Record<Metric, MessageDescriptor>> = {
    assistant_approved: msg`Assistent: Zugriff erlaubt`,
    assistant_call_failed: msg`Assistent: Aufruf fehlgeschlagen`,
    assistant_call_get_check: msg`Assistent: Prüfung gelesen`,
    assistant_call_get_finding: msg`Assistent: Beobachtung gelesen`,
    assistant_call_get_fix_plan: msg`Assistent: Arbeitsauftrag gelesen`,
    assistant_call_list_sites: msg`Assistent: Websites aufgelistet`,
    assistant_call_set_finding_status: msg`Assistent: Status einer Beobachtung gesetzt`,
    assistant_call_start_check: msg`Assistent: Prüfung gestartet`,
    assistant_call_whoami: msg`Assistent: eigenen Zugang abgefragt`,
    assistant_disconnected: msg`Assistent: Zugriff beendet`,
    assistant_rate_limited: msg`Assistent: Anfrage über dem Limit`,
    check_failed: msg`Prüfung fehlgeschlagen`,
    check_finished: msg`Prüfung abgeschlossen`,
    free_check_blocked: msg`Kostenlose Prüfung: gesperrte Website`,
    free_check_failed: msg`Kostenlose Prüfung: fehlgeschlagen`,
    free_check_finished: msg`Kostenlose Prüfung: abgeschlossen`,
    free_check_from_blog: msg`Kostenlose Prüfung: aus dem Blog`,
    free_check_from_check: msg`Kostenlose Prüfung: auf der Prüfseite selbst`,
    free_check_from_comparison: msg`Kostenlose Prüfung: aus einem Vergleich`,
    free_check_from_home: msg`Kostenlose Prüfung: von der Startseite`,
    free_check_from_other: msg`Kostenlose Prüfung: von einer anderen Seite`,
    free_check_from_topic: msg`Kostenlose Prüfung: von einer Themenseite`,
    free_check_reused: msg`Kostenlose Prüfung: gespeichertes Ergebnis gezeigt`,
    free_check_robots_blocked: msg`Kostenlose Prüfung: durch robots.txt abgelehnt`,
    free_check_started: msg`Kostenlose Prüfung: gestartet`,
    organization_created: msg`Organisation angelegt`,
    plan_changed: msg`Plan gewechselt`,
    sign_up_completed: msg`Konto angelegt`,
    trial_ended: msg`Testphase beendet`,
    trial_started: msg`Testphase begonnen`,
};

/** A product's name stays as it is; the rest is translated. */
export const FAMILY_LABEL: Readonly<Record<AssistantFamily, MessageDescriptor | string>> = {
    chatgpt: "ChatGPT",
    claude: "Claude",
    cursor: "Cursor",
    grok: "Grok",
    local: msg`Programm auf dem eigenen Rechner`,
    other: msg`Andere`,
};

export interface MetricSums {
    last7: number;
    last30: number;
    metric: Metric;
    previous30: number;
}

/** The days the page reads: today and the 59 before it, in UTC like the counters. */
export const figureRange = (now: number): { from: string; to: string } => ({ from: utcDay(now - 59 * DAY_MS), to: utcDay(now) });

/** Each counter summed over the last 7 days, the last 30 and the 30 before those; today counts as the first day. */
export const sumMetrics = (rows: readonly { count: number; day: string; metric: Metric }[], now: number): MetricSums[] => {
    const from7 = utcDay(now - 6 * DAY_MS);
    const from30 = utcDay(now - 29 * DAY_MS);
    const sum = (metric: Metric, counts: (day: string) => boolean): number =>
        rows.reduce((total, row) => (row.metric === metric && counts(row.day) ? total + row.count : total), 0);

    return METRICS.map((metric) => ({
        last30: sum(metric, (day) => day >= from30),
        last7: sum(metric, (day) => day >= from7),
        metric,
        previous30: sum(metric, (day) => day < from30),
    }));
};
