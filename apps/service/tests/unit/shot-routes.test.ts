import { describe, expect, it, vi } from "vitest";

import { api } from "../../lunora/_generated/api";
import { makeToken } from "../../lunora/lib/share-token";
import { reportShot, sharedShot } from "../../lunora/lib/shot-routes";
import type { ShotsBucket } from "../../lunora/lib/shots";

/** The two routes that serve a picture, called with a request context as the router hands it over and a bucket that counts what it is asked. */

const ORG = "org_1";
const ID = "a".repeat(32);
const KEY = `${ORG}/run_1/${ID}`;
const SECRET = "share-secret-with-more-than-thirty-two-characters";
const BYTES = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

const bucketOf = () => {
    const get = vi.fn(async (key: string) => (key === KEY ? { body: new Blob([BYTES as BlobPart]).stream() } : null));
    const bucket = { delete: vi.fn(), get, list: vi.fn(), put: vi.fn() } as unknown as ShotsBucket;

    return { bucket, get };
};

const ctxOf = (options: { answer?: (reference: unknown, args: Record<string, unknown>) => unknown; identity?: Record<string, unknown> | null } = {}) => {
    const identity = options.identity === undefined ? { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" } : options.identity;
    const shardKeys: string[] = [];
    const queries: { args: Record<string, unknown>; reference: unknown }[] = [];

    return {
        ctx: {
            auth: { getIdentity: async () => identity, userId: identity === null ? null : (identity["userId"] as string) },
            forShard: (shardKey: string) => {
                shardKeys.push(shardKey);

                return {
                    runQuery: async (reference: unknown, args: Record<string, unknown>) => {
                        queries.push({ args, reference });

                        return options.answer === undefined ? KEY : options.answer(reference, args);
                    },
                };
            },
        } as never,
        queries,
        shardKeys,
    };
};

const get = (path: string): Request => new Request(`https://app.example${path}`);

describe("the route of a signed-in member's picture", () => {
    it("answers 401 without a session, and asks neither the shard nor the bucket", async () => {
        const { bucket, get: read } = bucketOf();
        const { ctx, shardKeys } = ctxOf({ identity: null });
        const response = await reportShot(ctx, get(`/report-shots/run_1/${ID}`), async () => bucket);

        expect(response.status).toBe(401);
        expect(response.headers.get("cache-control")).toBe("no-store");
        expect(shardKeys).toHaveLength(0);
        expect(read).not.toHaveBeenCalled();
    });

    it("answers 401 for a session without an active organisation", async () => {
        const { bucket, get: read } = bucketOf();
        const { ctx, shardKeys } = ctxOf({ identity: { userId: "u1" } });

        expect((await reportShot(ctx, get(`/report-shots/run_1/${ID}`), async () => bucket)).status).toBe(401);
        expect(shardKeys).toHaveLength(0);
        expect(read).not.toHaveBeenCalled();
    });

    it("asks the shard of the session's own organisation, with the run and the id of the path, and answers the object", async () => {
        const { bucket, get: read } = bucketOf();
        const { ctx, queries, shardKeys } = ctxOf();
        const response = await reportShot(ctx, get(`/report-shots/run_1/${ID}`), async () => bucket);

        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toBe("image/jpeg");
        expect([...new Uint8Array(await response.arrayBuffer())]).toStrictEqual([...BYTES]);
        expect(shardKeys).toStrictEqual([ORG]);
        expect(queries[0]?.reference).toBe(api.runs.shotAccess);
        expect(queries[0]?.args).toStrictEqual({ id: ID, runId: "run_1" });
        expect(read).toHaveBeenCalledWith(KEY);
    });

    it("answers 403 for a refused caller, and 404 for every other error, and touches the bucket for neither", async () => {
        const { bucket, get: read } = bucketOf();
        const answers: [string, number, string][] = [
            ["FORBIDDEN", 403, "forbidden"],
            ["UNAUTHORIZED", 403, "forbidden"],
            ["NOT_FOUND", 404, "not_found"],
            ["VALIDATION_ERROR", 404, "not_found"],
            ["SOMETHING_ELSE", 404, "not_found"],
        ];

        for (const [code, status, error] of answers) {
            const { ctx } = ctxOf({
                answer: () => {
                    throw Object.assign(new Error(code), { code });
                },
            });
            // eslint-disable-next-line no-await-in-loop -- one answer after the other
            const response = await reportShot(ctx, get(`/report-shots/run_1/${ID}`), async () => bucket);

            expect(response.status).toBe(status);
            // eslint-disable-next-line no-await-in-loop -- see above
            expect(await response.json()).toStrictEqual({ error });
            expect(response.headers.get("cache-control")).toBe("no-store");
        }

        expect(read).not.toHaveBeenCalled();
    });

    it("answers 404 when the object is missing", async () => {
        const { bucket } = bucketOf();
        const { ctx } = ctxOf({ answer: () => `${ORG}/run_1/${"b".repeat(32)}` });

        expect((await reportShot(ctx, get(`/report-shots/run_1/${"b".repeat(32)}`), async () => bucket)).status).toBe(404);
    });
});

describe("the route of a shared report's picture", () => {
    const now = Date.now();
    const token = async (expiresAt = now + 60_000, organizationId = ORG) => makeToken(SECRET, organizationId, "run_1", expiresAt);
    const call = async (ctx: never, bucket: ShotsBucket, path: string, secret = SECRET) =>
        sharedShot(ctx, get(path), { bucketOf: async () => bucket, now, secret });

    it("reads the token before it asks the shard or the bucket: a forged, an expired or a foreign-signed token is a 404 and nothing more", async () => {
        const { bucket, get: read } = bucketOf();
        const { ctx, shardKeys } = ctxOf();
        const valid = await token();
        const [payload = ""] = valid.split(".");

        for (const bad of [`${payload}.forged`, await token(now - 1), "nonsense", `${valid}.extra`, ""]) {
            // eslint-disable-next-line no-await-in-loop -- one answer after the other
            const response = await call(ctx, bucket, `/shared-report/${bad}/shots/${ID}`);

            expect(response.status).toBe(404);
            // eslint-disable-next-line no-await-in-loop -- see above
            expect(await response.json()).toStrictEqual({ error: "not_found" });
        }

        expect((await call(ctx, bucket, `/shared-report/${valid}/shots/${ID}`, "another-secret-with-more-than-thirty-two-characters")).status).toBe(404);
        expect(shardKeys).toHaveLength(0);
        expect(read).not.toHaveBeenCalled();
    });

    it("asks the shard the token names, and answers the object the query names", async () => {
        const { bucket, get: read } = bucketOf();
        const { ctx, queries, shardKeys } = ctxOf();
        const response = await call(ctx, bucket, `/shared-report/${await token()}/shots/${ID}`);

        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toBe("image/jpeg");
        expect(shardKeys).toStrictEqual([ORG]);
        expect(queries[0]?.reference).toBe(api.runs.sharedShotAccess);
        expect(queries[0]?.args).toStrictEqual({ id: ID });
        expect(read).toHaveBeenCalledWith(KEY);
    });

    it("answers 404 for a query that names nothing and for one that throws, and does not touch the bucket", async () => {
        const { bucket, get: read } = bucketOf();

        for (const answer of [() => null, () => {
            throw new Error("refused");
        }]) {
            // eslint-disable-next-line no-await-in-loop -- one answer after the other
            const response = await call(ctxOf({ answer }).ctx, bucket, `/shared-report/${await token()}/shots/${ID}`);

            expect(response.status).toBe(404);
        }

        expect(read).not.toHaveBeenCalled();
    });
});
