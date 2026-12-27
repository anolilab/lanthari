import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { addMember, createOrganization, LIVE_TARGET, rpc, signIn, stackUp } from "./harness";

/*
 * The dev clock (`lunora/dev.ts`): a site's scheduled check runs now through the real scheduler, and runs moved past the
 * plan's history are pruned when the next run finishes. The run checks LIVE_TARGET, a site its owner controls.
 */

const up = await stackUp();
const recorded = readFileSync(new URL("../fixtures/reports/sample-de.json", import.meta.url), "utf8");

interface Run {
    _id: string;
    startedAt: number;
    state: string;
    trigger: string;
}

describe.skipIf(!up || LIVE_TARGET === "")("scheduled work on demand (real dev worker and engine)", () => {
    it("a scheduled check runs now, and drops the run moved 400 days back", async () => {
        const owner = await signIn("it-clock-owner@example.com", "Clock Owner");
        const organizationId = await createOrganization(owner, "Clock Agentur");
        const seeded = await rpc(owner, "dev:seedDemo", { plan: "free", sites: [{ address: LIVE_TARGET, name: "Clock Site", reports: [recorded], verified: true }] }, organizationId);

        expect(seeded.ok, seeded.message).toBe(true);

        const list = await rpc<{ sites: { site: { _id: string } }[] }>(owner, "sites:list", {}, organizationId);
        const siteId = list.value?.sites[0]?.site._id ?? "";
        const runs = async (): Promise<Run[]> => (await rpc<Run[]>(owner, "runs:list", { siteId }, organizationId)).value ?? [];
        const [seededRun] = await runs();

        expect(seededRun).toBeDefined();
        // Past the 365 days of the trial too: after a trial ends on Free, its history is kept for another 30 days.
        expect(await rpc(owner, "dev:ageRuns", { days: 400, siteId }, organizationId)).toMatchObject({ ok: true, value: { aged: 1 } });
        expect(await rpc(owner, "dev:runScheduledNow", { siteId }, organizationId)).toMatchObject({ ok: true });

        let current: Run[] = [];

        for (let attempt = 0; attempt < 60; attempt += 1) {
            current = await runs();

            if (current.some((run) => run.trigger === "schedule" && run._id !== seededRun?._id && run.state !== "running")) {
                break;
            }

            await new Promise((resolve) => setTimeout(resolve, 2000));
        }

        const fresh = current.find((run) => run._id !== seededRun?._id);

        expect(fresh).toMatchObject({ trigger: "schedule" });
        expect(fresh?.state).toMatch(/^(complete|partial)$/);
        expect(current.some((run) => run._id === seededRun?._id)).toBe(false);
    }, 180_000);

    it("refuses the dev clock to a member", async () => {
        const owner = await signIn("it-clock-owner@example.com", "Clock Owner");
        const organizationId = await createOrganization(owner, "Clock Agentur");
        const seeded = await rpc(owner, "dev:seedDemo", { sites: [{ address: LIVE_TARGET, name: "Clock Site", reports: [], verified: true }] }, organizationId);

        expect(seeded.ok).toBe(true);

        const viewer = await signIn("it-clock-viewer@example.com", "Clock Viewer");

        await addMember(organizationId, viewer, "viewer");

        const list = await rpc<{ sites: { site: { _id: string } }[] }>(owner, "sites:list", {}, organizationId);
        const siteId = list.value?.sites[0]?.site._id ?? "";

        expect(await rpc(viewer, "dev:runScheduledNow", { siteId }, organizationId)).toMatchObject({ code: "FORBIDDEN", ok: false });
    });
});
