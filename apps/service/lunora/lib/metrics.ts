/**
 * The daily counters of product events (`lunora/metrics.ts`): what the names are, and which day a moment belongs to. Free of the
 * Worker and of `_generated`, so the schema and the tests can read it.
 *
 * A counter holds a name, a day and a number, and nothing else: no organisation, site, address or person.
 */
import { v } from "lunorash/server";

/** The one list of metric names. An unknown name is impossible: the schema, the increment and the read all take their names from here. */
export const METRICS = [
    "assistant_approved",
    "assistant_call_failed",
    "assistant_call_get_check",
    "assistant_call_get_finding",
    "assistant_call_get_fix_plan",
    "assistant_call_list_sites",
    "assistant_call_set_finding_status",
    "assistant_call_start_check",
    "assistant_call_whoami",
    "assistant_disconnected",
    "assistant_rate_limited",
    "check_failed",
    "check_finished",
    "free_check_blocked",
    "free_check_failed",
    "free_check_finished",
    "free_check_from_blog",
    "free_check_from_check",
    "free_check_from_comparison",
    "free_check_from_home",
    "free_check_from_other",
    "free_check_from_topic",
    "free_check_reused",
    "free_check_robots_blocked",
    "free_check_started",
    "organization_created",
    "plan_changed",
    "sign_up_completed",
    "trial_ended",
    "trial_started",
] as const;

export type Metric = (typeof METRICS)[number];

/** Whether a value is one of the names; the guard for anything that did not come through the validator. */
export const isMetric = (value: unknown): value is Metric => typeof value === "string" && (METRICS as readonly string[]).includes(value);

/**
 * The one counter a finished tool call of an assistant belongs to: its tool's when it was answered, else the one for failed calls. So the
 * calls of `start_check` are the checks that were really started, and all of these counters together are all calls. A name the server does
 * not have is a failed call.
 */
export const metricOfToolCall = ({ ok, tool }: { ok: boolean; tool: string }): Metric => {
    const metric = `assistant_call_${tool}`;

    return ok && isMetric(metric) ? metric : "assistant_call_failed";
};

/** The validator of a metric name: a union of the literals of {@link METRICS}. */
export const metricValidator = v.union(
    v.literal("assistant_approved"),
    v.literal("assistant_call_failed"),
    v.literal("assistant_call_get_check"),
    v.literal("assistant_call_get_finding"),
    v.literal("assistant_call_get_fix_plan"),
    v.literal("assistant_call_list_sites"),
    v.literal("assistant_call_set_finding_status"),
    v.literal("assistant_call_start_check"),
    v.literal("assistant_call_whoami"),
    v.literal("assistant_disconnected"),
    v.literal("assistant_rate_limited"),
    v.literal("check_failed"),
    v.literal("check_finished"),
    v.literal("free_check_blocked"),
    v.literal("free_check_failed"),
    v.literal("free_check_finished"),
    v.literal("free_check_from_blog"),
    v.literal("free_check_from_check"),
    v.literal("free_check_from_comparison"),
    v.literal("free_check_from_home"),
    v.literal("free_check_from_other"),
    v.literal("free_check_from_topic"),
    v.literal("free_check_reused"),
    v.literal("free_check_robots_blocked"),
    v.literal("free_check_started"),
    v.literal("organization_created"),
    v.literal("plan_changed"),
    v.literal("sign_up_completed"),
    v.literal("trial_ended"),
    v.literal("trial_started"),
);

/** How many days a counter is kept (`metrics.prune`, nightly). */
export const METRIC_RETENTION_DAYS = 400;

const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_FORMAT = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The day a moment belongs to: the UTC calendar day, `YYYY-MM-DD`. A day runs from 00:00:00.000 UTC to 23:59:59.999 UTC, whatever
 * the visitor's or the owner's zone is, so a count never moves between days when a clock changes.
 */
export const utcDay = (at: number): string => new Date(at).toISOString().slice(0, 10);

/** Whether a value is a real calendar day in the form `YYYY-MM-DD` (`2026-02-30` is not). */
export const isDay = (value: string): boolean => {
    const at = Date.parse(`${value}T00:00:00.000Z`);

    return DAY_FORMAT.test(value) && Number.isFinite(at) && utcDay(at) === value;
};

/** The oldest day that is still kept at `now`: the counters of an earlier day are deleted. */
export const oldestKeptDay = (now: number): string => utcDay(now - METRIC_RETENTION_DAYS * DAY_MS);
