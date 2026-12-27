import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it } from "vitest";

import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";

/**
 * `runState` is what a check asks before it deletes the pictures it stored for a run: it must answer null exactly where `runTarget` does (the run is
 * gone, is another organisation's, or its site is gone), and the run's state otherwise, so a finished run keeps its pictures.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };

const harness = () =>
    lunoraTest(schema, { functions: { "runs:runState": runs.runState, "runs:runTarget": runs.runTarget }, shardKey: ORG }).withIdentity(owner);

type Harness = ReturnType<typeof harness>;
let current: Harness | undefined;

afterEach(() => {
    current?.close();
    current = undefined;
});

const siteOn = async (t: Harness) => {
    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "pro" }));

    return t.mutation(sites.create, { address: "kunde.example.de", cadence: "weekly", language: "de" });
};

const runIn = async (t: Harness, siteId: Awaited<ReturnType<typeof siteOn>>, state: "complete" | "failed" | "partial" | "running") =>
    t.run((ctx) => ctx.db.insert("runs", { findings: [], organizationId: ORG, siteId, siteVerified: true, startedAt: 1, state, trigger: "manual" }));

const both = async (t: Harness, runId: never, organizationId = ORG) => ({
    state: await t.run((ctx) => ctx.runQuery(runs.runState, { organizationId, runId })),
    target: await t.run((ctx) => ctx.runQuery(runs.runTarget, { organizationId, runId })),
});

describe("the state of a run", () => {
    it("is the run's own state wherever runTarget answers, whatever that state is", async () => {
        const t = (current = harness());
        const siteId = await siteOn(t);

        for (const state of ["running", "complete", "partial", "failed"] as const) {
            const runId = await runIn(t, siteId, state);
            const answer = await both(t, runId as never);

            expect(answer.state).toBe(state);
            expect(answer.target?.state).toBe(state);
        }
    });

    it("is null where runTarget is null: another organisation's run, a run that is gone and a run whose site is gone", async () => {
        const t = (current = harness());
        const siteId = await siteOn(t);
        const runId = await runIn(t, siteId, "complete");

        expect(await both(t, runId as never, "org_2")).toEqual({ state: null, target: null });

        await t.run((ctx) => ctx.db.delete("sites", siteId));
        expect(await both(t, runId as never)).toEqual({ state: null, target: null });

        await t.run((ctx) => ctx.db.delete("runs", runId));
        expect(await both(t, runId as never)).toEqual({ state: null, target: null });
    });
});
