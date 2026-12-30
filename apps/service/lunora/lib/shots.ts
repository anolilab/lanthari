/**
 * The pictures of a run (plan 035, part B): a clipped, highlighted picture of the element a finding names, taken by the engine, kept in the
 * private R2 bucket `SHOTS_BUCKET` (EU jurisdiction) and shown in the report. A picture can show personal data of the customer's own page, so:
 *
 * - The engine takes them only for a verified site's own check, never for the free one-off check, never behind a login, never on a filled form.
 * - A picture is stored under `<organisation>/<run>/<id>`: the organisation and the run come from the verified caller, only `id` comes from
 *   the request, and it is a fixed-length hash of the finding's anchor, the page and the selector (`shotId`), so no key can be guessed or
 *   walked into another organisation's or another run's picture. There is no public URL.
 * - What comes in is checked here again: at most `MAX_SHOTS_PER_RUN` pictures of at most `MAX_SHOT_BYTES`, JPEG only, whatever the engine says.
 * - They are deleted with the run, the site and the organisation (`shots.erase`, scheduled by the mutations that delete them).
 */
import type { MutationCtx } from "#lunora/_generated/server.js";

import { internal } from "#lunora/_generated/internal.js";

import type { EngineFinding, EngineReport } from "./findings.js";
import { anchorOf, isBehindLogin } from "./findings.js";
import { readBinding } from "./env.js";
import { errorCodeOf, logFailure } from "./failure.js";
import type { EngineShot, ShotImage } from "./shot-image.js";
import { isRecord, MAX_SHOT_BYTES, MAX_SHOTS_PER_RUN, withoutImages } from "./shot-image.js";

/** The part of an R2 bucket the pictures use; the Worker's `R2Bucket` fits, and a test hands in a map. */
export interface ShotsBucket {
    delete: (keys: string | string[]) => Promise<void>;
    get: (key: string) => Promise<{ body: ReadableStream | null } | null>;
    list: (options?: { cursor?: string; limit?: number; prefix?: string }) => Promise<{ cursor?: string; objects: { key: string }[]; truncated: boolean }>;
    put: (key: string, value: Uint8Array, options?: { httpMetadata?: { contentType?: string } }) => Promise<unknown>;
}

/** The id of the picture of one place of one finding: 32 hex characters of the SHA-256 of the anchor, the page and the selector. */
export const shotId = async (anchor: string, page: string, selector: string): Promise<string> => {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${anchor}\n${page}\n${selector}`));

    return [...new Uint8Array(digest)]
        .slice(0, 16)
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
};

/** The prefix of an organisation's pictures, and of one run's. */
export const orgPrefix = (organizationId: string): string => `${organizationId}/`;
export const runPrefix = (organizationId: string, runId: string): string => `${organizationId}/${runId}/`;

/** The key of a picture: the organisation, the run and the picture's id. Never built from a request's organisation. */
export const shotKey = (organizationId: string, runId: string, id: string): string => `${runPrefix(organizationId, runId)}${id}`;

/** The pictures bucket: from the context's environment (a test hands in a fake) or the Worker's. Undefined when none is bound, and then no picture is asked for. */
export const shotsBucketOf = async (ctx: { env?: Record<string, unknown> | undefined }): Promise<ShotsBucket | undefined> => {
    const bound = await readBinding<ShotsBucket>(ctx, "SHOTS_BUCKET");

    return isRecord(bound) && typeof bound.list === "function" && typeof bound.get === "function" ? bound : undefined;
};

/** The listing part of a bucket shared by the backup freshness check. */
export type BucketListing = Pick<ShotsBucket, "list">;

/** The place a picture shows: its page and selector, which is also how a place of a report is matched to it. */
const placeOf = (shot: Pick<EngineShot, "page" | "selector">): string => `${shot.page}\n${shot.selector}`;

interface Planned {
    bytes: Uint8Array;
    finding: number;
    id: string;
    image: ShotImage;
    place: number;
}

/**
 * Stores the pictures of a run and puts a reference on each place of the report that has one. A place is matched by its page and selector; at
 * most `MAX_SHOTS_PER_RUN` pictures of at most `MAX_SHOT_BYTES` are stored, in the order of the report, whatever is handed in. A picture that
 * does not go into the bucket is left out and its place keeps no reference. Returns the report, how many pictures it stored, and how many of the planned
 * writes failed. `limit` is how many this call may store (the run's `MAX_SHOTS_PER_RUN` less what an earlier call stored for the same run); it is never more than that.
 */
export const storeShots = async (
    bucket: ShotsBucket,
    scope: { organizationId: string; runId: string },
    report: EngineReport,
    shots: ReadonlyArray<EngineShot>,
    limit = MAX_SHOTS_PER_RUN,
): Promise<{ failed: number; planned: number; report: EngineReport; stored: number }> => {
    const room = Math.max(0, Math.min(limit, MAX_SHOTS_PER_RUN));
    const byPlace = new Map(shots.filter((shot) => shot.bytes.length <= MAX_SHOT_BYTES).map((shot) => [placeOf(shot), shot] as const));
    const planned: Planned[] = [];
    const ids = new Set<string>();

    for (const [finding, entry] of report.findings.entries()) {
        const { locations } = entry;

        // A finding of the logged-in step names pages behind the login: its places may carry an address and a selector of a public page, whose picture it must not show.
        if (byPlace.size === 0 || room === 0 || !Array.isArray(locations) || isBehindLogin(entry.ruleId)) {
            continue;
        }

        const anchor = anchorOf(entry);

        for (const [place, location] of (locations as unknown[]).entries()) {
            const { page, selector } = isRecord(location) ? location : {};
            const shot = typeof page === "string" && typeof selector === "string" ? byPlace.get(`${page}\n${selector}`) : undefined;

            if (shot === undefined || planned.length >= room) {
                continue;
            }

            // eslint-disable-next-line no-await-in-loop -- at most 30 hashes, in the order of the report
            const id = await shotId(anchor, shot.page, shot.selector);

            if (!ids.has(id)) {
                ids.add(id);
                planned.push({ bytes: shot.bytes, finding, id, image: { height: shot.height, id, width: shot.width }, place });
            }
        }
    }

    const results = await Promise.allSettled(
        planned.map(async ({ bytes, id }) =>
            bucket.put(shotKey(scope.organizationId, scope.runId, id), bytes, { httpMetadata: { contentType: "image/jpeg" } }),
        ),
    );
    const failed = results.filter((result) => result.status === "rejected").length;
    const kept = planned.filter((_plan, index) => results[index]?.status === "fulfilled");

    if (kept.length === 0) {
        return { failed, planned: planned.length, report, stored: 0 };
    }

    const findings = report.findings.map((entry, index): EngineFinding => {
        const mine = kept.filter((plan) => plan.finding === index);

        if (mine.length === 0 || !Array.isArray(entry.locations)) {
            return entry;
        }

        return {
            ...entry,
            locations: (entry.locations as unknown[]).map((location, place) => {
                const plan = mine.find((candidate) => candidate.place === place);

                return plan === undefined || !isRecord(location) ? location : { ...location, image: plan.image };
            }),
        };
    });

    return { failed, planned: planned.length, report: { ...report, findings }, stored: kept.length };
};

/**
 * Stores the pictures of one run, the sample's first and then the batches', under one cap of `MAX_SHOTS_PER_RUN` for both, and puts a reference on each
 * place of the report that has one. The pictures the engine's report already carries on a place are dropped first, whether or not any is stored: the
 * service names the pictures itself. Without a bucket nothing is stored. A batch picture of a place the sample's pictures name is left out, whether or not
 * the sample's was stored (a page is in one of the two, and the cap must not count it twice); the batches get what the sample left of the 30.
 * Returns the report, how many pictures it stored and the failed/planned counts of both passes.
 */
export const storeRunShots = async (
    bucket: ShotsBucket | undefined,
    scope: { organizationId: string; runId: string },
    report: EngineReport,
    sampleShots: ReadonlyArray<EngineShot> | undefined,
    batchShots: ReadonlyArray<EngineShot>,
): Promise<{ failed: number; planned: number; report: EngineReport; stored: number }> => {
    const unpictured = { ...report, findings: report.findings.map((finding) => withoutImages(finding)) };

    if (bucket === undefined) {
        return { failed: 0, planned: 0, report: unpictured, stored: 0 };
    }

    const sample = sampleShots === undefined || sampleShots.length === 0 ? { failed: 0, planned: 0, report: unpictured, stored: 0 } : await storeShots(bucket, scope, unpictured, sampleShots, MAX_SHOTS_PER_RUN);
    const named = new Set((sampleShots ?? []).map((shot) => placeOf(shot)));
    const batch = batchShots.filter((shot) => !named.has(placeOf(shot)));

    if (batch.length === 0) {
        return sample;
    }

    const more = await storeShots(bucket, scope, sample.report, batch, MAX_SHOTS_PER_RUN - sample.stored);

    return { failed: sample.failed + more.failed, planned: sample.planned + more.planned, report: more.report, stored: sample.stored + more.stored };
};

/** The rounds of a thousand objects one erasure takes before it hands the rest to another job. */
export const ERASE_ROUNDS = 20;

/**
 * Deletes the objects under `prefix`, a thousand at a time, for at most `rounds` rounds. `more` says that some may be left: the rounds ran out,
 * or the bucket errs. `failed` says apart that the bucket erred (the error is not thrown, so the caller can try again later with what it has
 * deleted counted); a run of rounds that merely ran out is progress, not a failure.
 */
export const erasePrefix = async (bucket: ShotsBucket, prefix: string, rounds = ERASE_ROUNDS): Promise<{ deleted: number; failed: boolean; more: boolean }> => {
    let deleted = 0;

    try {
        for (let round = 0; round < rounds; round += 1) {
            // eslint-disable-next-line no-await-in-loop -- each round lists what the one before left
            const page = await bucket.list({ limit: 1000, prefix });

            if (page.objects.length === 0) {
                return { deleted, failed: false, more: false };
            }

            // eslint-disable-next-line no-await-in-loop -- see above
            await bucket.delete(page.objects.map((object) => object.key));
            deleted += page.objects.length;

            if (!page.truncated) {
                return { deleted, failed: false, more: false };
            }
        }
    } catch {
        return { deleted, failed: true, more: true };
    }

    return { deleted, failed: false, more: true };
};

/** Hands the deletion of the pictures under these prefixes to the job `shots.erase`: a mutation cannot reach the bucket. At most 50 prefixes a job. */
export const scheduleShotErase = async (ctx: Pick<MutationCtx, "scheduler">, organizationId: string, prefixes: ReadonlyArray<string>): Promise<void> => {
    for (let from = 0; from < prefixes.length; from += 50) {
        // eslint-disable-next-line no-await-in-loop -- a few jobs at most
        await ctx.scheduler.runAfter(0, internal.shots.erase, { organizationId, prefixes: prefixes.slice(from, from + 50) }, { shardKey: organizationId });
    }
};

/** The headers of a picture: never cached by a shared cache or kept by the browser, never sniffed as another type, never framed or scripted. */
export const SHOT_HEADERS: Readonly<Record<string, string>> = {
    "cache-control": "private, no-store",
    "content-security-policy": "default-src 'none'; sandbox",
    "content-type": "image/jpeg",
    "cross-origin-resource-policy": "same-origin",
    "x-content-type-options": "nosniff",
    "x-robots-tag": "noindex",
};

/**
 * The answer for a picture the caller was already allowed to read (`runs.shotAccess` or `runs.sharedShotAccess` named `key`): the object, or a plain 404
 * when there is none, the bucket is not bound or it errs. The same answer for all three, so none says which exists.
 */
export const shotResponse = async (bucket: ShotsBucket | undefined, key: string): Promise<Response> => {
    try {
        const object = bucket === undefined ? null : await bucket.get(key);

        if (object?.body !== undefined && object.body !== null) {
            return new Response(object.body, { headers: SHOT_HEADERS });
        }
    } catch (error) {
        logFailure("shots.read_failed", { error: errorCodeOf(error) });
    }

    return Response.json({ error: "not_found" }, { headers: { "cache-control": "no-store" }, status: 404 });
};
