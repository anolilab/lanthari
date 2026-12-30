import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { organization } from "better-auth/plugins";
import { describe, expect, it } from "vitest";

import { ASSIGNABLE_ROLES, canLeave, canTeam, memberRowRights, ROLES, TEAM_PERMISSIONS } from "../../lunora/lib/permissions";
import { organizationAccess, organizationRoles } from "../../lunora/lib/org-roles";

describe("team permissions", () => {
    it("the table the screen reads equals what better-auth's roles allow", () => {
        const statements = { "invitation.cancel": { invitation: ["cancel"] }, "invitation.create": { invitation: ["create"] }, "member.delete": { member: ["delete"] }, "member.update": { member: ["update"] } } as const;

        for (const [action, permission] of Object.entries(statements)) {
            for (const role of ROLES) {
                const allowed = organizationRoles[role].authorize(permission as never).success;

                expect(canTeam(role, action as keyof typeof TEAM_PERMISSIONS), `${role} ${action}`).toBe(allowed);
            }
        }
    });

    it("only owners and admins manage the team; members and viewers manage nothing", () => {
        for (const action of Object.keys(TEAM_PERMISSIONS) as (keyof typeof TEAM_PERMISSIONS)[]) {
            expect([canTeam("owner", action), canTeam("admin", action), canTeam("member", action), canTeam("viewer", action), canTeam(undefined, action)]).toEqual([true, true, false, false, false]);
        }
    });

    it("an owner is never offered as a role to hand out; the owner role moves only by transfer", () => {
        expect(ASSIGNABLE_ROLES).not.toContain("owner");
    });
});

describe("what the viewer may do to a member's row", () => {
    const rights = (viewerRole: string, targetRole: string, isSelf = false) => memberRowRights({ isSelf, targetRole, viewerRole });

    it("an owner changes, removes and hands the ownership to a member", () => {
        expect(rights("owner", "member")).toEqual({ changeRole: true, remove: true, transfer: true });
    });

    it("an admin changes and removes members but cannot transfer, nor touch an owner", () => {
        expect(rights("admin", "viewer")).toEqual({ changeRole: true, remove: true, transfer: false });
        expect(rights("admin", "owner")).toEqual({ changeRole: false, remove: false, transfer: false });
    });

    it("nobody changes or removes their own row, and members and viewers have no controls", () => {
        expect(rights("owner", "owner", true)).toEqual({ changeRole: false, remove: false, transfer: false });
        expect(rights("member", "viewer")).toEqual({ changeRole: false, remove: false, transfer: false });
        expect(rights("viewer", "member")).toEqual({ changeRole: false, remove: false, transfer: false });
    });

    it("a sole owner may not leave; two owners, or any other role, may", () => {
        expect(canLeave({ ownerCount: 1, viewerRole: "owner" })).toBe(false);
        expect(canLeave({ ownerCount: 2, viewerRole: "owner" })).toBe(true);
        expect(canLeave({ ownerCount: 1, viewerRole: "admin" })).toBe(true);
    });
});

/** The real organization endpoints over an in-memory database, with the roles the service configures. */
const setup = async () => {
    const auth = betterAuth({
        baseURL: "http://localhost:3000",
        database: memoryAdapter({ account: [], invitation: [], member: [], organization: [], session: [], user: [], verification: [] }),
        emailAndPassword: { enabled: true },
        plugins: [organization({ ac: organizationAccess, roles: organizationRoles })],
        secret: "a-secret-long-enough-for-the-test-instance-1234",
    });
    const people = new Map<string, { headers: Headers; id: string }>();

    for (const name of ["owner", "second", "admin", "member", "viewer"]) {
        const { headers, response } = await auth.api.signUpEmail({ asResponse: false, body: { email: `${name}@example.com`, name, password: "Test-Passw0rd-1!" }, returnHeaders: true });
        const cookie = headers
            .getSetCookie()
            .map((line) => line.split(";")[0])
            .join("; ");

        people.set(name, { headers: new Headers({ cookie }), id: response.user.id });
    }

    const as = (name: string) => people.get(name)!;
    const created = await auth.api.createOrganization({ body: { name: "Agentur", slug: "agentur" }, headers: as("owner").headers });

    for (const [name, role] of [["second", "member"], ["admin", "admin"], ["member", "member"], ["viewer", "viewer"]] as const) {
        await auth.api.addMember({ body: { organizationId: created.id, role, userId: as(name).id } });
    }

    const memberId = async (name: string): Promise<string> => {
        const full = await auth.api.getFullOrganization({ headers: as("owner").headers, query: { organizationId: created.id } });

        return full!.members.find((entry) => entry.userId === as(name).id)!.id;
    };

    return { as, auth, memberId, organizationId: created.id };
};

describe("the last owner (better-auth, with the service's roles)", () => {
    it("cannot leave, be removed or be demoted; can once a second owner exists; the transfer order keeps one", async () => {
        const { as, auth, memberId, organizationId } = await setup();
        const owner = as("owner").headers;
        const ownerMember = await memberId("owner");

        await expect(auth.api.leaveOrganization({ body: { organizationId }, headers: owner })).rejects.toThrow(/only owner/i);
        await expect(auth.api.removeMember({ body: { memberIdOrEmail: ownerMember, organizationId }, headers: owner })).rejects.toThrow(/only owner/i);
        await expect(auth.api.updateMemberRole({ body: { memberId: ownerMember, organizationId, role: "admin" }, headers: owner })).rejects.toThrow(/without an owner/i);

        // An admin can neither remove the owner nor make anybody an owner.
        await expect(auth.api.removeMember({ body: { memberIdOrEmail: ownerMember, organizationId }, headers: as("admin").headers })).rejects.toThrow("cannot leave the organization as the only owner");
        await expect(auth.api.updateMemberRole({ body: { memberId: await memberId("member"), organizationId, role: "owner" }, headers: as("admin").headers })).rejects.toThrow("not allowed to update this member");

        // Transfer: the new owner first, so a failure between the calls leaves two owners, never none.
        await auth.api.updateMemberRole({ body: { memberId: await memberId("second"), organizationId, role: "owner" }, headers: owner });
        await auth.api.updateMemberRole({ body: { memberId: ownerMember, organizationId, role: "admin" }, headers: owner });

        const roles = async () => (await auth.api.getFullOrganization({ headers: as("second").headers, query: { organizationId } }))!.members.map((entry) => [entry.userId === as("second").id ? "second" : "other", entry.role].join(":"));

        expect(await roles()).toContain("second:owner");

        // The former owner is an admin now, and the new sole owner is held by the same guard.
        await expect(auth.api.leaveOrganization({ body: { organizationId }, headers: as("second").headers })).rejects.toThrow(/only owner/i);
        await expect(auth.api.leaveOrganization({ body: { organizationId }, headers: owner })).resolves.toBeDefined();
    });

    it("an invitee accepts with the invited address only, and lands as the invited role", async () => {
        const { as, auth, memberId, organizationId } = await setup();
        const invitation = await auth.api.createInvitation({ body: { email: "guest@example.com", organizationId, role: "viewer" }, headers: as("owner").headers });

        await auth.api.signUpEmail({ body: { email: "guest@example.com", name: "guest", password: "Test-Passw0rd-1!" } });

        const { headers } = await auth.api.signInEmail({ body: { email: "guest@example.com", password: "Test-Passw0rd-1!" }, returnHeaders: true });
        const cookie = new Headers({ cookie: headers.getSetCookie().map((line) => line.split(";")[0]).join("; ") });

        await expect(auth.api.acceptInvitation({ body: { invitationId: invitation.id }, headers: as("member").headers })).rejects.toThrow(/recipient/i);

        const accepted = await auth.api.acceptInvitation({ body: { invitationId: invitation.id }, headers: cookie });

        expect(accepted?.member.role).toBe("viewer");
        expect(await memberId("owner")).toBeTruthy();
    });

    it("members and viewers may neither invite nor change roles; an admin may invite but not name an owner", async () => {
        const { as, auth, memberId, organizationId } = await setup();
        const invite = (who: string, role: string) => auth.api.createInvitation({ body: { email: `${who}-${role}@example.com`, organizationId, role: role as "member" }, headers: as(who).headers });

        await expect(invite("member", "member")).rejects.toThrow("not allowed to invite users");
        await expect(invite("viewer", "member")).rejects.toThrow("not allowed to invite users");
        await expect(auth.api.updateMemberRole({ body: { memberId: await memberId("second"), organizationId, role: "viewer" }, headers: as("viewer").headers })).rejects.toThrow("not allowed to update this member");
        await expect(invite("admin", "owner")).rejects.toThrow("not allowed to invite a user with this role");
        await expect(invite("admin", "viewer")).resolves.toBeDefined();
    });
});
