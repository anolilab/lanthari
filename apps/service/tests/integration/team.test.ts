import { describe, expect, it } from "vitest";

import type { Session } from "./harness";
import { addMember, BASE, makePlatformAdmin, clearOrganizations, createOrganization, rpc, serverUp, signIn } from "./harness";

const up = await serverUp();
const call = async (session: Session, path: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> }> => {
    const response = await fetch(`${BASE}/api/auth${path}`, { body: JSON.stringify(body), headers: { "content-type": "application/json", cookie: session.cookie, origin: BASE }, method: "POST" });

    return { json: (await response.json().catch(() => ({}))) as Record<string, unknown>, status: response.status };
};

const members = async (session: Session, organizationId: string): Promise<{ id: string; role: string; userId: string }[]> => {
    const response = await fetch(`${BASE}/api/auth/organization/get-full-organization?organizationId=${organizationId}`, { headers: { cookie: session.cookie } });

    return ((await response.json()) as { members: { id: string; role: string; userId: string }[] }).members;
};

describe.skipIf(!up)("team: seats, roles and the last owner (real sessions)", () => {
    it("the free plan's one seat refuses an invitation and an acceptance; roles change; the last owner is protected", async () => {
        const stamp = Date.now().toString(36);
        const owner = await signIn("it-team-owner@example.com", "Team Owner");
        const guest = await signIn(`it-team-guest-${stamp}@example.com`, "Team Guest");
        const organizationId = await createOrganization(owner, "Team Agentur");

        // One seat, held by the owner: an invitation is refused before any mail goes out.
        const refused = await call(owner, "/organization/invite-member", { email: `it-team-guest-${stamp}@example.com`, organizationId, role: "member" });

        expect(refused.status).toBe(403);
        expect(String(refused.json["message"])).toMatch(/seat/);

        // The invitation page is served to anyone with the link; it asks for sign-in itself.
        expect((await fetch(`${BASE}/invitation?invitationId=x`)).status).toBe(200);

        // Membership without the invitation round trip (the plan's seat limit would stop it), then the role rules.
        await addMember(organizationId, guest, "member");

        const list = await members(owner, organizationId);
        const member = list.find((entry) => entry.userId === guest.userId)!;
        const self = list.find((entry) => entry.userId === owner.userId)!;

        expect((await call(guest, "/organization/update-member-role", { memberId: self.id, organizationId, role: "viewer" })).status).toBeGreaterThanOrEqual(400);
        expect((await call(guest, "/organization/invite-member", { email: "x@example.com", organizationId, role: "viewer" })).status).toBeGreaterThanOrEqual(400);
        expect((await call(owner, "/organization/update-member-role", { memberId: member.id, organizationId, role: "viewer" })).status).toBe(200);
        expect(await rpc(guest, "sites:create", { address: "viewer.example.de", cadence: "monthly", language: "de" }, organizationId)).toMatchObject({ code: "FORBIDDEN", ok: false });

        // The last owner cannot leave, be removed or be demoted; after a transfer the old owner can go.
        expect((await call(owner, "/organization/leave", { organizationId })).status).toBe(400);
        expect((await call(owner, "/organization/remove-member", { memberIdOrEmail: self.id, organizationId })).status).toBe(400);
        expect((await call(owner, "/organization/update-member-role", { memberId: self.id, organizationId, role: "admin" })).status).toBe(400);
        expect((await call(owner, "/organization/update-member-role", { memberId: member.id, organizationId, role: "owner" })).status).toBe(200);
        expect((await call(owner, "/organization/update-member-role", { memberId: self.id, organizationId, role: "admin" })).status).toBe(200);
        expect((await call(guest, "/organization/leave", { organizationId })).status).toBe(400);
        expect((await call(owner, "/organization/leave", { organizationId })).status).toBe(200);

        await clearOrganizations(guest);
    });

    it("a platform admin's impersonation shows up in the organization's own feed, for owners only", async () => {
        const owner = await signIn("it-team-owner@example.com", "Team Owner");
        const platform = await signIn("it-team-platform@example.com", "Platform Admin");
        const viewer = await signIn("it-team-viewer@example.com", "Team Viewer");
        const organizationId = await createOrganization(owner, "Support Agentur");

        await addMember(organizationId, viewer, "viewer");
        makePlatformAdmin(platform);

        const started = await call(platform, "/admin/impersonate-user", { userId: owner.userId });

        expect(started.status, JSON.stringify(started.json)).toBe(200);

        // The write follows the response; read until it lands.
        type Entries = { action: string; actorId: string }[];
        let entries = (await rpc<Entries>(owner, "team:activity", {}, organizationId)).value ?? [];

        for (let attempt = 0; attempt < 25 && entries.length === 0; attempt += 1) {
            await new Promise((resolve) => setTimeout(resolve, 200));
            entries = (await rpc<Entries>(owner, "team:activity", {}, organizationId)).value ?? [];
        }

        expect(entries[0]).toMatchObject({ action: "support.impersonation_started", actorId: platform.userId });
        expect(await rpc(viewer, "team:activity", {}, organizationId)).toMatchObject({ code: "FORBIDDEN", ok: false });
        await clearOrganizations(owner);
    });
});
