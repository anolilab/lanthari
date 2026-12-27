/**
 * The way the places that know about an event hand it to the daily counters (`lunora/metrics.ts`). A count never fails or undoes the
 * action it counts: whatever goes wrong is logged under a stable event name, by its code, and swallowed.
 */
import { internal } from "#lunora/_generated/internal.js";
import type { ActionCtx, MutationCtx } from "#lunora/_generated/server.js";

import type { Metric } from "./metrics.js";
import { ROOT_SHARD } from "./platform-admin.js";

/** The one event name a failed count is logged under. */
export const COUNT_FAILED = "metrics.count_failed";

export interface CountLog {
    warn: (event: string, fields: Record<string, unknown>) => void;
}

/** For a place with no `ctx.log` (an HTTP route, an auth hook): the same event, as one JSON line in the Worker's log. */
export const consoleLog: CountLog = {
    // eslint-disable-next-line no-console -- no `ctx.log` here; a stable event name and the error's code, nothing more
    warn: (event, fields) => console.warn(JSON.stringify({ event, ...fields })),
};

/** The error's own code (a `LunoraError` has one), else its name: never its message, which could hold a value. */
const codeOf = (error: unknown): string => {
    if (typeof error === "object" && error !== null) {
        const { code, name } = error as { code?: unknown; name?: unknown };

        if (typeof code === "string") {
            return code;
        }

        if (typeof name === "string") {
            return name;
        }
    }

    return "unknown";
};

/**
 * How long a place that has someone waiting (a sign-up, the free check's answer) waits for the count to be handed on. A root shard that does
 * not answer costs the person at most this long, and the count is then dropped with a warning.
 */
export const COUNT_WAIT_MS = 1500;

/**
 * Runs `send`, which hands the count on, and swallows its failure with a warning by code. With `waitMs` it also gives up waiting after that
 * long (code `TIMEOUT`); a mutation passes none, as it holds no timer and its hand-off happens after its commit (see {@link countEvent}).
 */
export const countSafely = async (log: CountLog, metric: Metric, send: () => Promise<unknown>, waitMs?: number): Promise<void> => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
        await (waitMs === undefined
            ? send()
            : Promise.race([
                  send(),
                  new Promise<never>((_resolve, reject) => {
                      timer = setTimeout(() => reject(Object.assign(new Error("the count was not handed on in time"), { code: "TIMEOUT" })), waitMs);
                  }),
              ]));
    } catch (error) {
        try {
            log.warn(COUNT_FAILED, { code: codeOf(error), metric });
        } catch {
            // A log that cannot be written must not fail the action either.
        }
    } finally {
        clearTimeout(timer);
    }
};

/**
 * Counts one event from a MUTATION. The count is a job on the root shard, held by the runtime and handed to the scheduler AFTER the mutation
 * commits; an error of that hand-off rejects the whole mutation after its writes are in, and nothing here can catch it. So a mutation counts
 * only where it already schedules jobs of its own in the same transaction, which share that hand-off and so add no new way to fail:
 * `trials.start`, `trials.end` and the admin's end, `saas.syncOrganizationPlan`, and a run's creation (`runs.createRun`). `runs.finish` and
 * `runs.fail` do not do that on every path (`finish` schedules only through its enforcement and alert queue, `fail` only through its alert
 * queue), so a count inside them could turn a committed run end into an error and skip the action's cleanup. The ACTION that called them counts
 * instead (`countFromAction`): that count is at most once (the mutation says whether it changed anything), and it can be lost if the action is
 * cut between the commit and the hand-off. A counter of product events can miss a rare event; it must not fail a check or leave pictures behind.
 */
export const countEvent = async (ctx: Pick<MutationCtx, "log" | "now" | "scheduler">, metric: Metric): Promise<void> =>
    countSafely(ctx.log, metric, async () => ctx.scheduler.runAfter(0, internal.metrics.increment, { at: ctx.now, metric }, { shardKey: ROOT_SHARD }));

/** Counts one event from an ACTION, after the mutation it follows has committed: the hand-off is made here, so a failure is caught here. */
export const countFromAction = async (ctx: Pick<ActionCtx, "scheduler"> & { log?: CountLog }, metric: Metric): Promise<void> =>
    countSafely(
        ctx.log ?? consoleLog,
        metric,
        async () => ctx.scheduler.runAfter(0, internal.metrics.increment, { at: Date.now(), metric }, { shardKey: ROOT_SHARD }),
        COUNT_WAIT_MS,
    );
