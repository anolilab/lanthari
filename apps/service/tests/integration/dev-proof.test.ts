import { describe, expect, it } from "vitest";

import { addMember, createOrganization, rpc, signIn, stackUp } from "./harness";

/*
 * Skipping a domain proof in development (`dev:skipVerification`): a site a demo account adds becomes verified and active
 * at once, for an owner or admin only. The host is random and unreachable, so the first check it starts fails offline.
 */

const up = await stackUp();

interface SiteView {
    site: { paused: boolean; recheckJobId?: string | null; verification: { state: string } };
}

describe.skipIf(!up)("skipping the domain proof in development (real dev worker)", () => {
    it("verifies a new site for an owner, and refuses a viewer", async () => {
        const owner = await signIn("it-proof-owner@example.com", "Proof Owner");
        const organizationId = await createOrganization(owner, "Proof Agentur");
        const host = `proof-${Date.now().toString(36)}.de`;
        const seeded = await rpc(owner, "dev:seedDemo", { sites: [{ address: host, name: "Ohne Nachweis", reports: [], verified: false }] }, organizationId);

        expect(seeded.ok, seeded.message).toBe(true);

        const list = await rpc<{ sites: { site: { _id: string } }[] }>(owner, "sites:list", {}, organizationId);
        const siteId = list.value?.sites[0]?.site._id ?? "";
        const view = async () => (await rpc<SiteView>(owner, "sites:get", { siteId }, organizationId)).value?.site;

        expect((await view())?.verification.state).toBe("pending");

        const viewer = await signIn("it-proof-viewer@example.com", "Proof Viewer");

        await addMember(organizationId, viewer, "viewer");

        expect(await rpc(viewer, "dev:skipVerification", { siteId }, organizationId)).toMatchObject({ code: "FORBIDDEN", ok: false });
        expect(await rpc(owner, "dev:skipVerification", { siteId }, organizationId)).toMatchObject({ ok: true, value: { state: "verified" } });

        const after = await view();

        expect(after?.verification.state).toBe("verified");
        expect(after?.paused).toBe(false);
        // No weekly re-check: it would find no proof on a demo domain and pause the site again.
        expect(after?.recheckJobId ?? null).toBeNull();
    });
});
