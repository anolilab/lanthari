/**
 * The 14-day Pro trial every new organisation gets, as pure functions. No imports, so the browser bundle can take it.
 *
 * The stored plan of an organisation (`org_settings.plan`, `saas_organizations.plan`) is always the paid one: Free when
 * nothing is paid. The trial is a second fact, the time it ends. The plan an organisation is held to is derived from both,
 * at every read, so a job that never ran cannot extend a trial.
 */

export const TRIAL_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

export const TRIAL_MS = TRIAL_DAYS * DAY_MS;

/**
 * How long a trial's data (its end, the organisation id and the confirmed hosts) is kept after the trial ended: 24 months, taken
 * as 730 days so it never runs past 24 calendar months. Within this time a person and a site get no second trial.
 */
export const TRIAL_RETENTION_DAYS = 730;

export const TRIAL_RETENTION_MS = TRIAL_RETENTION_DAYS * DAY_MS;

/** The plan a running trial grants. */
export const TRIAL_PLAN = "pro";

/** The plan of an organisation that pays for nothing and is on no trial. */
const FREE = "free";

/** The mails before the end: three days before it is day 11 of 14, one day before it is the last day. */
export const REMINDERS = [
    { beforeMs: 3 * DAY_MS, kind: "day11" },
    { beforeMs: DAY_MS, kind: "last-day" },
] as const;

export type ReminderKind = (typeof REMINDERS)[number]["kind"];

/** Whether a trial that ends at `trialEndsAt` still runs at `now`. */
export const isTrialRunning = (trialEndsAt: number | null | undefined, now: number): boolean => typeof trialEndsAt === "number" && now < trialEndsAt;

/**
 * The plan an organisation is held to: what it pays for, and while it pays for nothing, Pro for as long as the trial runs.
 * A paid plan always wins. An unknown stored id is left alone: the catalog treats it as Free.
 */
export const effectivePlanId = (paidPlanId: string | undefined, trialEndsAt: number | null | undefined, now: number): string => {
    const paid = paidPlanId ?? FREE;

    return paid === FREE && isTrialRunning(trialEndsAt, now) ? TRIAL_PLAN : paid;
};

/** The end of the trial when it is what gives the organisation its plan, else undefined (paid, or over). */
export const trialGrantEndsAt = (paidPlanId: string | undefined, trialEndsAt: number | null | undefined, now: number): number | undefined =>
    (paidPlanId ?? FREE) === FREE && isTrialRunning(trialEndsAt, now) ? (trialEndsAt as number) : undefined;
