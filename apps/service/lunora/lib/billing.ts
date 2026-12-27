/**
 * Billing rules the plan sets (Part 10), as pure functions.
 *
 * A failed payment keeps the plan for a grace period; cancellation keeps access until the paid period ends
 * (the provider reports a cancelled-at-period-end subscription as active until then); a downgrade pauses sites,
 * it never deletes data (`sites.applyPlan`).
 */

/**
 * How many days after an organisation fell to a plan with a shorter history the runs older than that plan keeps are still kept, so that
 * the customer can export them first. Counted from the change (`HistoryHold.at`); the failed-payment grace above is a separate one.
 */
export const DOWNGRADE_HISTORY_GRACE_DAYS = 30;

/**
 * The first instant the nightly job (`runs.pruneOrganization`) may delete history. The grace above was recorded from 2026-12-18 on, so
 * an organisation that fell to a smaller plan earlier has no hold, and its paused or idle sites kept every run until now (only a
 * finishing check pruned). The nightly job waits until that grace could have run out for every one of them: 30 days after it went live.
 * A check that finishes still prunes its own site as before.
 */
export const NIGHTLY_HISTORY_PRUNE_FROM_MS = Date.UTC(2027, 0, 18);

const DAY_MS = 24 * 60 * 60 * 1000;

/** One lowering of the plan's history: when it happened and how many days the plan before it kept (`org_settings.historyHolds`). */
export interface HistoryHold {
    at: number;
    days: number;
}

/** The holds still running at `now`. */
const running = (holds: readonly HistoryHold[], now: number): HistoryHold[] => holds.filter((hold) => now < hold.at + DOWNGRADE_HISTORY_GRACE_DAYS * DAY_MS);

/**
 * The days of history to keep: the plan's own, or more while a downgrade is still inside its grace. Two downgrades in a row each have
 * their own deadline, so the longer history of the first ends when its grace does, whatever the second one did.
 */
export const keptHistoryDays = (ownDays: number, holds: readonly HistoryHold[] | undefined, now: number): number => Math.max(ownDays, ...running(holds ?? [], now).map((hold) => hold.days));

/**
 * The holds after the plan changed from one that kept `fromDays` to one that keeps `toDays`, at `now`. A change that does not lower the history
 * (an upgrade, the same plan again) adds nothing; holds that ran out are dropped, so the list stays as short as the grace is long.
 */
export const holdsAfterChange = (holds: readonly HistoryHold[] | undefined, fromDays: number, toDays: number, now: number): HistoryHold[] => [
    ...running(holds ?? [], now),
    ...(fromDays > toDays ? [{ at: now, days: fromDays }] : []),
];

/** How long after the paid period ended a past-due subscription keeps its plan before the organisation falls back to Free. */
export const GRACE_MS = 7 * 24 * 60 * 60 * 1000;

interface Subscription {
    /** End of the period the customer paid for, from the provider (epoch ms). */
    currentPeriodEnd?: number;
    state: string;
}

/**
 * When a past-due subscription's grace ends: the end of the period it paid for plus the grace. Not counted from the
 * last write to the subscription, because every provider retry writes it again and would extend the grace for ever.
 * With no period end from the provider there is no grace.
 */
const graceEnd = (subscription: Subscription): number | undefined => (subscription.currentPeriodEnd === undefined ? undefined : subscription.currentPeriodEnd + GRACE_MS);

/** The subscriptions as the plan derivation should see them: a `past_due` one counts as active until its grace ends. */
export const withGrace = <T extends Subscription>(subscriptions: readonly T[], now: number): T[] =>
    subscriptions.map((subscription) => {
        const ends = subscription.state === "past_due" ? graceEnd(subscription) : undefined;

        return ends !== undefined && now < ends ? { ...subscription, state: "active" } : subscription;
    });

/** When the soonest-expiring grace period ends, or undefined when no past-due subscription is in grace. */
export const graceEndsAt = (subscriptions: readonly Subscription[], now: number): number | undefined => {
    const ends = subscriptions.flatMap((subscription) => {
        const end = subscription.state === "past_due" ? graceEnd(subscription) : undefined;

        return end !== undefined && now < end ? [end] : [];
    });

    return ends.length === 0 ? undefined : Math.min(...ends);
};

/**
 * One organisation, one subscription. A provider that cannot expire a checkout session lets a second purchase through;
 * the oldest subscription stays and every later one is cancelled at once (the refund is the owner's, in the provider's
 * dashboard). A change of plan goes through the portal, which changes the subscription rather than adding one.
 */
export const dropDuplicateSubscriptions = async (
    ctx: { payments: { cancelSubscription: (id: string, options: { atPeriodEnd: boolean }) => Promise<unknown>; listSubscriptions: (referenceId: string) => Promise<{ createdAt: number; id: string; state: string }[]> } },
    organizationId: string,
): Promise<void> => {
    const live = (await ctx.payments.listSubscriptions(organizationId)).filter((subscription) => subscription.state !== "canceled").sort((a, b) => a.createdAt - b.createdAt);

    await Promise.all(live.slice(1).map((extra) => ctx.payments.cancelSubscription(extra.id, { atPeriodEnd: false })));
};
