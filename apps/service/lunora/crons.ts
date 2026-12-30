import { cronJobs } from "@lunora/scheduler";

import { internal } from "#lunora/_generated/internal.js";

/**
 * Recurring jobs of the root shard (a cron runs there unless it names a shard). At 03:00 UTC, the time of the nightly backup, so
 * `triggers.crons` in `wrangler.jsonc` keeps its one entry.
 */
const crons = cronJobs();

// The retention of the trial's data does not wait for another trial to end: it runs every night (`trials.prune`).
crons.daily("prune trials", { hourUTC: 3, minuteUTC: 0 }, internal.trials.prune, {});

// Every organisation's history is pruned to what its plan keeps, paused sites included: the root hands one job to each organisation's shard.
crons.daily("prune histories", { hourUTC: 3, minuteUTC: 0 }, internal.retention.pruneOrganizations, {});

// The names of organisations deleted before the deletion blanked them.
crons.daily("blank deleted names", { hourUTC: 3, minuteUTC: 0 }, internal.retention.blankDeletedNames, {});

// The counters of the free check and the organisation cap hold an address range: none outlives its window.
crons.daily("sweep counters", { hourUTC: 3, minuteUTC: 0 }, internal.abuse.sweep, {});

// Sign-in sessions that expired more than a week ago hold an address and a browser.
crons.daily("purge sessions", { hourUTC: 3, minuteUTC: 0 }, internal.session_cleanup.purge, {});

// The stored results of the free check live seven days (`SNAPSHOT.keepDays`); the link refuses an expired one on its own, so this only frees the rows.
crons.daily("prune check snapshots", { hourUTC: 3, minuteUTC: 0 }, internal.public_checks.prune, {});

// The daily counters of product events are kept 400 days (`METRIC_RETENTION_DAYS`); older ones go.
crons.daily("prune metrics", { hourUTC: 3, minuteUTC: 0 }, internal.metrics.prune, {});

// Checks the previous night's backup in `BACKUP_BUCKET`; the one cron trigger keeps 03:00 UTC (`wrangler.jsonc`).
crons.daily("check backup freshness", { hourUTC: 3, minuteUTC: 0 }, internal.ops.checkBackupFreshness, {});

export default crons;
