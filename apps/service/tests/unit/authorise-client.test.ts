import { describe, expect, it, vi } from "vitest";

/*
 * `authorise` refuses a client on its own, next to `can` (which refuses one too). `can` is replaced by one that allows everything,
 * so the only thing left between a role string that names `client` and the action is the clause in `authorise`: this fails when it goes.
 */
vi.mock("../../lunora/lib/permissions", async (original) => ({ ...(await original<typeof import("../../lunora/lib/permissions")>()), can: () => true }));

const { requireAction, requireRootAction } = await import("../../lunora/authz");

const as = (orgRole: string, shardKey = "org_1") => ({ auth: { getIdentity: async () => ({ activeOrganizationId: "org_1", orgRole }), userId: "u1" }, shardKey }) as never;

describe("requireAction and a role string that names client", () => {
    it("refuses `client,owner`, `owner,client` and `client` itself, whatever can() says", async () => {
        for (const role of ["client,owner", "owner,client", "client", "admin, client"]) {
            await expect(requireAction(as(role), "sites.read"), role).rejects.toMatchObject({ code: "FORBIDDEN" });
            await expect(requireRootAction(as(role, "__root__"), "sites.read"), role).rejects.toMatchObject({ code: "FORBIDDEN" });
        }
    });

    it("lets `owner` through (the control)", async () => {
        await expect(requireAction(as("owner"), "sites.read")).resolves.toMatchObject({ organizationId: "org_1", orgRole: "owner" });
    });
});
