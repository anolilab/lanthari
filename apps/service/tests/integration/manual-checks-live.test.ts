import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { Session } from "./harness";
import { addMember, BASE, clearOrganizations, createOrganization, rpc, serverUp, signIn } from "./harness";

/* The manual accessibility results, through the real dev worker with real sessions: who may record, and what a member leaving does. */

const up = await serverUp();
const recorded = readFileSync(new URL("../fixtures/reports/sample-de.json", import.meta.url), "utf8");

interface Entry {
    criterion: string;
    result: string;
    testerId: string | null;
}

const call = async (session: Session, path: string, body: unknown): Promise<number> =>
    (await fetch(`${BASE}/api/auth${path}`, { body: JSON.stringify(body), headers: { "content-type": "application/json", cookie: session.cookie, origin: BASE }, method: "POST" })).status;

describe.skipIf(!up)("manual accessibility results (real sessions)", () => {
    it("a member records a result, a viewer may not, and removing the member clears who tested it", async () => {
        const stamp = Date.now().toString(36);
        const owner = await signIn("it-manual-owner@example.com", "Manual Owner");
        const worker = await signIn(`it-manual-worker-${stamp}@example.com`, "Manual Worker");
        const reader = await signIn(`it-manual-reader-${stamp}@example.com`, "Manual Reader");
        const organizationId = await createOrganization(owner, "Manual Agentur");

        await addMember(organizationId, worker, "member");
        await addMember(organizationId, reader, "viewer");

        const seeded = await rpc(owner, "dev:seedDemo", { plan: "pro", sites: [{ address: "manual-demo.de", name: "Manual Demo", reports: [recorded], verified: true }] }, organizationId);

        expect(seeded.ok, seeded.message).toBe(true);

        const siteId = (await rpc<{ sites: { site: { _id: string } }[] }>(owner, "sites:list", {}, organizationId)).value?.sites[0]?.site._id ?? "";
        const entries = async (as: Session): Promise<Entry[]> => (await rpc<{ entries: Entry[] }>(as, "manual_checks:list", { siteId }, organizationId)).value?.entries ?? [];

        expect(await rpc(worker, "manual_checks:record", { criterion: "2.1.2", note: "Der Dialog fängt den Fokus", result: "fail", siteId }, organizationId)).toMatchObject({ ok: true });
        expect(await rpc(reader, "manual_checks:record", { criterion: "2.4.3", result: "pass", siteId }, organizationId)).toMatchObject({ code: "FORBIDDEN", ok: false });
        expect(await rpc(owner, "manual_checks:record", { criterion: "1.1.1", result: "pass", siteId }, organizationId)).toMatchObject({ code: "VALIDATION_ERROR", ok: false });
        expect(await entries(reader)).toMatchObject([{ criterion: "2.1.2", result: "fail", testerId: worker.userId }]);

        // Removing the member through the organisation's own API takes their name off what they tested; the result stays.
        const list = (await (await fetch(`${BASE}/api/auth/organization/get-full-organization?organizationId=${organizationId}`, { headers: { cookie: owner.cookie } })).json()) as { members: { id: string; userId: string }[] };
        const memberId = list.members.find((member) => member.userId === worker.userId)?.id ?? "";

        expect(await call(owner, "/organization/remove-member", { memberIdOrEmail: memberId, organizationId })).toBe(200);

        let tester: string | null | undefined = worker.userId;

        for (let attempt = 0; attempt < 20 && tester !== null; attempt += 1) {
            // eslint-disable-next-line no-await-in-loop -- the shard clears it right after the removal; read until it has
            tester = (await entries(owner)).find((entry) => entry.criterion === "2.1.2")?.testerId;

            if (tester !== null) {
                // eslint-disable-next-line no-await-in-loop
                await new Promise((resolve) => setTimeout(resolve, 250));
            }
        }

        expect(tester).toBeNull();
        expect(await entries(owner)).toMatchObject([{ criterion: "2.1.2", result: "fail" }]);
        await clearOrganizations(owner);
    });
});
