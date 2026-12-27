/**
 * The glue between the free check and its stored results (`lunora/public-checks.ts`), as functions over the calls, so the tests run without a Worker.
 * `reuseOf` and `saveOf` never throw and never wait long: a store that does not answer costs the visitor the link and the reuse, never the check.
 */
import type { PublicCheckDeps, PublicCheckLocale } from "./public-check.js";
import { sign } from "./signing.js";

/** The Worker's log line: a stable event name and the error's name, never its message, which could hold a value. */
type Log = (event: string, fields: Record<string, unknown>) => void;

const nameOf = (error: unknown): string => (error instanceof Error ? error.name : "unknown");

/** How long the check waits for the store, once each for the read and the write; then the check goes on without it. */
export const SNAPSHOT_WAIT_MS = 3000;

/** What the store hands back for a snapshot. */
export interface StoredSnapshot {
    createdAt: number;
    expiresAt: number;
    json: string;
    token: string;
}

const toBase64Url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

const PURPOSE = "check-snapshot";

/** `<22 characters: 128 random bits><.><16 hex: the first 64 bits of an HMAC over them>`. */
const SHAPE = /^([A-Za-z0-9_-]{22})\.([0-9a-f]{16})$/;

const mac = async (secret: string, id: string): Promise<string> => (await sign(secret, PURPOSE, id)).slice(0, 16);

/**
 * A link's token: 128 random bits, not derived from the address or the report, and a signature over them. The signature is what lets the read route turn
 * away a made-up token without asking the store, so a flood of guesses never reaches the database.
 */
export const newSnapshotToken = async (secret: string): Promise<string> => {
    if (secret === "") {
        throw new Error("no secret to sign a link with");
    }

    const id = toBase64Url(crypto.getRandomValues(new Uint8Array(16)));

    return `${id}.${await mac(secret, id)}`;
};

/** Whether this is a token this server made: the shape and the signature. Anything else is not a link and is not looked up. */
export const verifySnapshotToken = async (secret: string, token: string): Promise<boolean> => {
    const parts = SHAPE.exec(token);

    if (!parts || secret === "") {
        return false;
    }

    const expected = await mac(secret, parts[1] as string);
    let difference = 0;

    for (let index = 0; index < expected.length; index += 1) {
        difference |= expected.charCodeAt(index) ^ (parts[2] as string).charCodeAt(index);
    }

    return difference === 0;
};

const readJson = (json: string): unknown => {
    try {
        return JSON.parse(json);
    } catch {
        return undefined;
    }
};

/** The promise's value, or a `TimeoutError` after `ms`; the timer never outlives the answer. */
const within = async <T>(promise: Promise<T>, ms: number): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
        return await Promise.race([
            promise,
            new Promise<never>((_resolve, reject) => {
                timer = setTimeout(() => reject(Object.assign(new Error("the store did not answer"), { name: "TimeoutError" })), ms);
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
};

/**
 * The block list's lookup for `publicCheck`: whether the host is blocked. Unlike `reuseOf` it does not swallow a store that fails or does not answer within
 * `waitMs`; it throws, and the check is refused (`lib/public-check.ts`), because an objection must not be dropped when the store is slow.
 */
export const blockedOf =
    (ask: (args: { host: string }) => Promise<boolean>, waitMs = SNAPSHOT_WAIT_MS): NonNullable<PublicCheckDeps["blocked"]> =>
    async (host) =>
        (await within(ask({ host }), waitMs)) === true;

export const reuseOf =
    (find: (args: { locale: PublicCheckLocale; origin: string; since: number }) => Promise<StoredSnapshot | null>, log: Log, waitMs = SNAPSHOT_WAIT_MS): NonNullable<PublicCheckDeps["reuse"]> =>
    async (origin, locale, since) => {
        try {
            const row = await within(find({ locale, origin, since }), waitMs);
            const report = row ? readJson(row.json) : undefined;

            return row && report !== undefined ? { checkedAt: row.createdAt, expiresAt: row.expiresAt, report, token: row.token } : undefined;
        } catch (error) {
            log("free_check_snapshot_read_failed", { error: nameOf(error) });

            return undefined;
        }
    };

export const saveOf =
    (
        secret: string,
        save: (args: { json: string; locale: PublicCheckLocale; origin: string; token: string }) => Promise<StoredSnapshot & { created: boolean }>,
        log: Log,
        waitMs = SNAPSHOT_WAIT_MS,
    ): NonNullable<PublicCheckDeps["save"]> =>
    async (origin, locale, report) => {
        try {
            const row = await within(save({ json: JSON.stringify(report), locale, origin, token: await newSnapshotToken(secret) }), waitMs);

            // Another check of the page finished first and its snapshot stands: the link opens that report, so that is the answer.
            const kept = row.created ? undefined : readJson(row.json);

            return { checkedAt: row.createdAt, expiresAt: row.expiresAt, ...(kept === undefined ? {} : { keptReport: kept }), token: row.token };
        } catch (error) {
            log("free_check_snapshot_save_failed", { error: nameOf(error) });

            return undefined;
        }
    };

/**
 * What the read route answers for a link: the report and its dates, or nothing for a link that is not one of ours, unknown, or expired (the route gives
 * all three the same 404). A token that fails its signature is never looked up.
 */
export const readSnapshot = async (
    secret: string,
    token: string,
    read: (token: string) => Promise<(StoredSnapshot & { locale: PublicCheckLocale; origin: string }) | null>,
): Promise<{ checkedAt: number; expiresAt: number; locale: PublicCheckLocale; origin: string; report: unknown } | undefined> => {
    if (!(await verifySnapshotToken(secret, token))) {
        return undefined;
    }

    const row = await read(token);
    const report = row ? readJson(row.json) : undefined;

    return row && report !== undefined ? { checkedAt: row.createdAt, expiresAt: row.expiresAt, locale: row.locale, origin: row.origin, report } : undefined;
};
