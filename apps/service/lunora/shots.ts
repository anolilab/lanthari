/**
 * Deletion of the pictures of runs (plan 035, part B). A mutation that deletes a run, a site's runs or an organisation cannot reach the R2
 * bucket, so it schedules `erase` on the organisation's shard with the prefixes to empty (`lib/shots.ts`). Without a bucket bound there is
 * nothing to delete. A job that could not finish schedules itself again with what is left. Only a job that failed (the bucket erred, or it
 * deleted nothing) uses up one of `MAX_ATTEMPTS` tries, after a growing wait; a job that deleted something and only ran out of rounds (an
 * organisation holds more than one job deletes) continues at once and starts the count again, so the size of an erasure has no limit while
 * the bucket answers. When `MAX_ATTEMPTS` tries in a row failed it logs what is left and stops.
 */
import { LunoraError } from "@lunora/errors";

import { internal } from "#lunora/_generated/internal.js";
import { internalAction, v } from "#lunora/_generated/server.js";

import { erasePrefix, shotsBucketOf } from "./lib/shots.js";

/** How many times a job is run for the same prefixes, and how long before the next try: a minute, then twice as long each time. */
export const MAX_ATTEMPTS = 6;
const RETRY_MS = 60_000;

/** Every prefix must start with the organisation's own id, so a job can never empty another organisation's pictures. */
export const erase = internalAction
    .input({ attempt: v.optional(v.number()), organizationId: v.string(), prefixes: v.array(v.string()) })
    .action(async ({ args: { attempt = 0, organizationId, prefixes }, ctx }): Promise<{ deleted: number; retrying: boolean }> => {
        if (ctx.shardKey !== organizationId) {
            throw new LunoraError("FORBIDDEN", "wrong shard for this organization");
        }

        const bucket = await shotsBucketOf(ctx);

        if (bucket === undefined) {
            return { deleted: 0, retrying: false };
        }

        let deleted = 0;
        let failed = false;
        const left: string[] = [];

        for (const prefix of prefixes.filter((entry) => entry.startsWith(`${organizationId}/`))) {
            // eslint-disable-next-line no-await-in-loop -- a few prefixes, one after the other
            const done = await erasePrefix(bucket, prefix);

            deleted += done.deleted;
            failed ||= done.failed;

            if (done.more) {
                left.push(prefix);
            }
        }

        if (left.length === 0) {
            return { deleted, retrying: false };
        }

        // A job that deleted something and only ran out of rounds is progress: the next one starts at once and the count of failed tries starts again.
        const isProgress = deleted > 0 && !failed;
        const next = isProgress ? 0 : attempt + 1;
        const retrying = next < MAX_ATTEMPTS;

        if (retrying) {
            await ctx.scheduler.runAfter(
                isProgress ? 0 : RETRY_MS * 2 ** attempt,
                internal.shots.erase,
                { attempt: next, organizationId, prefixes: left },
                { shardKey: organizationId },
            );
        } else {
            console.error("[shots] gave up deleting the pictures under these prefixes; they stay until the bucket's own rule removes them", {
                attempts: MAX_ATTEMPTS,
                event: "shots.erase_gave_up",
                organizationId,
                prefixes: left,
            });
        }

        return { deleted, retrying };
    });
