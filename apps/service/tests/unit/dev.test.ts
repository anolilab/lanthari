import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it } from "vitest";

import * as dev from "../../lunora/dev";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";

/** The development helpers (demo data and the dev clock) refuse to run anywhere but in development. */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };

const harness = (env: Record<string, string>) =>
    lunoraTest(schema, { env, functions: { "runs:finish": runs.finish, "runs:scheduled": runs.scheduled }, shardKey: ORG }).withIdentity(owner);

let current: ReturnType<typeof harness> | undefined;

afterEach(() => {
    current?.close();
    current = undefined;
});

describe("development helpers", () => {
    it.each([{}, { WORKER_ENV: "production" }, { WORKER_ENV: "preview" }])("refuse with %o", async (env) => {
        current = harness(env);

        const t = current;

        await expect(t.mutation(dev.seedDemo, { sites: [] })).rejects.toMatchObject({ code: "FORBIDDEN" });

        // A real site id is not needed: the environment is checked before anything is read.
        const siteId = "00000000-0000-0000-0000-000000000000" as never;

        await expect(t.mutation(dev.runScheduledNow, { siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.mutation(dev.ageRuns, { days: 40, siteId })).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("run in development", async () => {
        current = harness({ WORKER_ENV: "development" });

        await expect(current.mutation(dev.seedDemo, { sites: [] })).resolves.toStrictEqual({ created: 0 });
    });
});
