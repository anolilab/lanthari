import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { addMember, clearOrganizations, createOrganization, rpc, serverUp, signIn } from "./harness";

/*
 * The activity panel's queries on the dev worker (plan 016): a finished run is in the organisation's and the site's feed,
 * a viewer reads it, and a person of another organisation does not.
 */

const up = await serverUp();
const recorded = readFileSync(new URL("../fixtures/reports/sample-de.json", import.meta.url), "utf8");

interface Entry {
    action: string;
    actorId: string;
    meta: Record<string, unknown>;
    subjectId?: string;
}

describe.skipIf(!up)("the activity feed (real dev worker)", () => {
    it("shows a finished run to every member, on the organisation and on the site, and to nobody outside", async () => {
        const owner = await signIn("it-activity-owner@example.com", "Activity Owner");
        const organizationId = await createOrganization(owner, "Activity Agentur");
        const seeded = await rpc(owner, "dev:seedDemo", { sites: [{ address: "activity-demo.de", name: "Activity Demo", reports: [recorded.replaceAll("anolilab.com", "activity-demo.de")], verified: true }] }, organizationId);

        expect(seeded.ok, seeded.message).toBe(true);

        const siteId = (await rpc<{ sites: { site: { _id: string } }[] }>(owner, "sites:list", {}, organizationId)).value?.sites[0]?.site._id ?? "";
        const viewer = await signIn(`it-activity-viewer-${Date.now().toString(36)}@example.com`, "Activity Viewer");

        await addMember(organizationId, viewer, "viewer");

        const feed = (await rpc<{ entries: Entry[] }>(viewer, "activity:forOrganization", {}, organizationId)).value?.entries ?? [];
        const finished = feed.find((entry) => entry.action === "run.finished");

        expect(finished).toMatchObject({ actorId: "system", subjectId: siteId });
        expect(Object.keys(finished?.meta ?? {}).sort()).toEqual(["counts", "newCount", "notTested", "runId", "state"]);

        const onSite = (await rpc<Entry[]>(viewer, "activity:forSite", { siteId }, organizationId)).value ?? [];

        expect(onSite.map((entry) => entry.action)).toContain("run.finished");
        expect(onSite.every((entry) => entry.subjectId === siteId)).toBe(true);

        const outsider = await signIn(`it-activity-outsider-${Date.now().toString(36)}@example.com`, "Activity Outsider");

        await createOrganization(outsider, "Fremde Agentur");
        expect((await rpc(outsider, "activity:forOrganization", {}, organizationId)).ok).toBe(false);

        await clearOrganizations(outsider);
        await clearOrganizations(owner);
    });
});
