/**
 * Expired sign-in sessions. better-auth keeps a session row after it ran out (it drops one only when its owner presents the dead cookie),
 * and each row holds the address and the browser of the sign-in. A session that expired more than `SESSION_GRACE_DAYS` ago is deleted
 * every night (`lunora/crons.ts`), a batch at a time.
 *
 * The rows are better-auth's, in D1, so they are reached through its adapter like the other auth tables are (`lunora/assignees.ts`).
 * `auth/index.ts` and the Worker bindings are imported when the job runs, so a module that only names the job (the generated references)
 * does not load better-auth.
 */
import { internal } from "#lunora/_generated/internal.js";
import { internalAction } from "#lunora/_generated/server.js";

import { ROOT_SHARD } from "./lib/platform-admin.js";

/** How long after its end a session row is kept. The session itself is dead at its end; the days only leave room for a support question. */
export const SESSION_GRACE_DAYS = 7;
/** Rows deleted by one round (the adapter binds one parameter per id, and D1 allows 100), and rounds one run makes before it hands on. */
const SESSION_BATCH = 50;
const ROUNDS = 20;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Deletes the sessions that expired more than a week ago. A run that filled every round schedules the next one. */
export const purge = internalAction.action(async ({ ctx }): Promise<{ deleted: number }> => {
    const [{ env }, { getAuth }] = await Promise.all([import("cloudflare:workers"), import("./auth/index.js")]);
    const { adapter } = await getAuth(env as never).$context;
    const cutoff = new Date(Date.now() - SESSION_GRACE_DAYS * DAY_MS);
    let deleted = 0;

    for (let round = 0; round < ROUNDS; round += 1) {
        // eslint-disable-next-line no-await-in-loop -- a round reads what the one before left
        const stale = await adapter.findMany<{ id: string }>({ limit: SESSION_BATCH, model: "session", where: [{ field: "expiresAt", operator: "lt", value: cutoff }] });

        if (stale.length === 0) {
            return { deleted };
        }

        // eslint-disable-next-line no-await-in-loop -- the next round must not read these rows again
        await adapter.deleteMany({ model: "session", where: [{ field: "id", operator: "in", value: stale.map((row) => row.id) }] });
        deleted += stale.length;

        if (stale.length < SESSION_BATCH) {
            return { deleted };
        }
    }

    await ctx.scheduler.runAfter(0, internal.session_cleanup.purge, {}, { shardKey: ROOT_SHARD });

    return { deleted };
});
