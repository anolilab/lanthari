import { lunoraTest } from "@lunora/testing";
import { rateLimit } from "lunorash/ratelimit";
import { afterEach, describe, expect, it } from "vitest";

import { action } from "#lunora/_generated/server.js";
import * as ratelimit from "../../lunora/ratelimit";
import schema from "../../lunora/schema";

const ORG = "org_1";

/** An action with a two-call limit, through the durable action limiter. */
const ping = action.use(rateLimit((ctx) => ratelimit.actionRateLimiter(ctx, { ping: { kind: "token bucket", period: 60_000, rate: 2 } }), "ping", { key: ratelimit.byCaller })).action(async () => "pong");

const harness = (userId: string) =>
    lunoraTest(schema, {
        functions: { "ratelimit:readBucket": ratelimit.readBucket, "ratelimit:writeBucket": ratelimit.writeBucket },
        shardKey: ORG,
    }).withIdentity({ activeOrganizationId: ORG, orgRole: "owner", userId });

let current: ReturnType<typeof harness> | undefined;

afterEach(() => {
    current?.close();
});

describe("the durable action limiter", () => {
    // Each call builds a new limiter, so a refusal on the third call means the count lives in the bucket table.
    it("admits up to the limit, then refuses the caller with a 429", async () => {
        const t = (current = harness("u1"));

        expect(await t.action(ping, {})).toBe("pong");
        expect(await t.action(ping, {})).toBe("pong");
        await expect(t.action(ping, {})).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    });

    it("counts per caller", async () => {
        const t = (current = harness("u2"));

        await t.action(ping, {});
        await t.action(ping, {});

        expect(await t.withIdentity({ activeOrganizationId: ORG, orgRole: "owner", userId: "u3" }).action(ping, {})).toBe("pong");
    });
});
