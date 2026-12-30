/**
 * Operator checks that do not belong to one request. Today: whether the nightly backup in `BACKUP_BUCKET` is still fresh.
 * The check runs on the same 03:00 UTC trigger as the backup, before the runtime writes that night's snapshot, so it compares
 * against the previous night: a snapshot older than 26 hours means the last nightly backup did not land (or never ran).
 */
import { internalAction } from "#lunora/_generated/server.js";

import { readBinding } from "./lib/env.js";
import { errorCodeOf, logFailure } from "./lib/failure.js";
import type { BucketListing } from "./lib/shots.js";

const BACKUP_PREFIX = "backups/";
const BACKUP_FRESH_MS = 26 * 3_600_000;
const BACKUP_KEY = /lunora-backup-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z\.ndjson$/u;

const backupBucketOf = async (): Promise<BucketListing | undefined> => {
    const bound = await readBinding<BucketListing>({}, "BACKUP_BUCKET");

    return bound !== undefined && typeof bound.list === "function" ? bound : undefined;
};

/** The time in a backup object's name (`lunora-backup-2026-12-26T03-00-34-000Z.ndjson`), or undefined for another object. */
const backupTime = (key: string): number | undefined => {
    const match = BACKUP_KEY.exec(key);

    if (match === null) {
        return undefined;
    }

    const [, date = "", hour = "", minute = "", second = "", millis = ""] = match;
    const at = Date.parse(`${date}T${hour}:${minute}:${second}.${millis}Z`);

    return Number.isFinite(at) ? at : undefined;
};

export const checkBackupFreshness = internalAction.action(async (): Promise<{ ageMs: number | null; newestAt: number | null }> => {
    const bucket = await backupBucketOf();

    if (bucket === undefined) {
        logFailure("backup.not_configured", { reason: "missing_bucket" });

        return { ageMs: null, newestAt: null };
    }

    try {
        let cursor: string | undefined;
        let newestAt: number | undefined;
        let objects = 0;

        do {
            // eslint-disable-next-line no-await-in-loop -- pages of one bucket listing, the next only after the one before
            const page = await bucket.list({ ...(cursor === undefined ? {} : { cursor }), limit: 1000, prefix: BACKUP_PREFIX });

            for (const object of page.objects) {
                if (!object.key.endsWith(".ndjson")) {
                    continue;
                }

                objects += 1;

                const at = backupTime(object.key);

                if (at !== undefined && (newestAt === undefined || at > newestAt)) {
                    newestAt = at;
                }
            }

            const next = page.truncated === true ? page.cursor : undefined;

            cursor = next !== undefined && next !== cursor ? next : undefined;
        } while (cursor !== undefined);

        if (newestAt === undefined) {
            logFailure("backup.missing", { objects });

            return { ageMs: null, newestAt: null };
        }

        const ageMs = Date.now() - newestAt;

        if (Math.abs(ageMs) > BACKUP_FRESH_MS) {
            logFailure("backup.stale", { ageMs, newestAt });
        }

        return { ageMs, newestAt };
    } catch (error) {
        logFailure("backup.freshness_check_failed", { error: errorCodeOf(error) });

        return { ageMs: null, newestAt: null };
    }
});
