import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { Session } from "./harness";
import { addMember, BASE, clearOrganizations, createOrganization, rpc, serverUp, signIn } from "./harness";

/* Assigning a finding to a member, through the real dev worker with real sessions. */

const up = await serverUp();
const recorded = readFileSync(new URL("../fixtures/reports/sample-de.json", import.meta.url), "utf8");

interface State {
    anchor: string;
    assigneeId?: string | null;
    status: string;
}

const call = async (session: Session, path: string, body: unknown): Promise<number> =>
    (await fetch(`${BASE}/api/auth${path}`, { body: JSON.stringify(body), headers: { "content-type": "application/json", cookie: session.cookie, origin: BASE }, method: "POST" })).status;

describe.skipIf(!up)("assigning a finding (real sessions)", () => {
    it("members are assigned, strangers and viewers are refused, the status stays, and removing the member clears it", async () => {
        const stamp = Date.now().toString(36);
        const owner = await signIn("it-assign-owner@example.com", "Assign Owner");
        const worker = await signIn(`it-assign-worker-${stamp}@example.com`, "Assign Worker");
        const reader = await signIn(`it-assign-reader-${stamp}@example.com`, "Assign Reader");
        const outsider = await signIn(`it-assign-outsider-${stamp}@example.com`, "Assign Outsider");
        const organizationId = await createOrganization(owner, "Assign Agentur");

        await addMember(organizationId, worker, "member");
        await addMember(organizationId, reader, "viewer");

        const seeded = await rpc(owner, "dev:seedDemo", { plan: "pro", sites: [{ address: "assign-demo.de", name: "Assign Demo", reports: [recorded], verified: true }] }, organizationId);

        expect(seeded.ok, seeded.message).toBe(true);

        const siteId = (await rpc<{ sites: { site: { _id: string } }[] }>(owner, "sites:list", {}, organizationId)).value?.sites[0]?.site._id ?? "";
        const rows = (await rpc<{ anchor: string; assigneeId: string | null }[]>(owner, "findings:across", {}, organizationId)).value ?? [];
        const anchor = rows[0]?.anchor ?? "";

        expect(anchor).not.toBe("");

        // A member of the organisation, by someone who may triage.
        expect(await rpc(owner, "assignees:assign", { anchor, assigneeId: worker.userId, siteId }, organizationId)).toMatchObject({ ok: true });
        expect(((await rpc<State[]>(owner, "findings:list", { siteId }, organizationId)).value ?? []).find((row) => row.anchor === anchor)).toMatchObject({ assigneeId: worker.userId, status: "open" });
        expect((await rpc<{ anchor: string; assigneeId: string | null }[]>(owner, "findings:across", {}, organizationId)).value?.find((row) => row.anchor === anchor)?.assigneeId).toBe(worker.userId);

        // Not a member of this organisation; and a viewer may not assign at all.
        expect(await rpc(owner, "assignees:assign", { anchor, assigneeId: outsider.userId, siteId }, organizationId)).toMatchObject({ code: "VALIDATION_ERROR", ok: false });
        expect(await rpc(reader, "assignees:assign", { anchor, assigneeId: null, siteId }, organizationId)).toMatchObject({ code: "FORBIDDEN", ok: false });

        // Changing the status keeps the assignee.
        expect(await rpc(worker, "findings:setStatus", { anchor, siteId, status: "ignored" }, organizationId)).toMatchObject({ ok: true });
        expect(((await rpc<State[]>(owner, "findings:list", { siteId }, organizationId)).value ?? []).find((row) => row.anchor === anchor)).toMatchObject({ assigneeId: worker.userId, status: "ignored" });

        // Removing the member through the organisation's own API takes them off the finding.
        const list = (await (await fetch(`${BASE}/api/auth/organization/get-full-organization?organizationId=${organizationId}`, { headers: { cookie: owner.cookie } })).json()) as { members: { id: string; userId: string }[] };
        const memberId = list.members.find((member) => member.userId === worker.userId)?.id ?? "";

        expect(await call(owner, "/organization/remove-member", { memberIdOrEmail: memberId, organizationId })).toBe(200);

        let assignee: string | null | undefined = worker.userId;

        for (let attempt = 0; attempt < 20 && assignee !== null; attempt += 1) {
            // eslint-disable-next-line no-await-in-loop -- the shard clears it right after the removal; read until it has
            assignee = ((await rpc<State[]>(owner, "findings:list", { siteId }, organizationId)).value ?? []).find((row) => row.anchor === anchor)?.assigneeId;

            if (assignee !== null) {
                // eslint-disable-next-line no-await-in-loop
                await new Promise((resolve) => setTimeout(resolve, 250));
            }
        }

        expect(assignee).toBeNull();
        await clearOrganizations(owner);
    });
});
