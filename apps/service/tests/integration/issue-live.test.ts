import { describe, expect, it } from "vitest";

import { addMember, createOrganization, rpc, serverUp, signIn } from "./harness";

/* The tracker a site sends findings to (real dev worker). */

const up = await serverUp();

describe.skipIf(!up)("issue target of a site (real sessions)", () => {
    it("owners set and clear it, a bad one is refused, and a member may not set it", async () => {
        const stamp = Date.now().toString(36);
        const owner = await signIn("it-issue-owner@example.com", "Issue Owner");
        const member = await signIn(`it-issue-member-${stamp}@example.com`, "Issue Member");
        const organizationId = await createOrganization(owner, "Issue Agentur");

        await addMember(organizationId, member, "member");
        expect(await rpc(owner, "dev:seedDemo", { plan: "pro", sites: [{ address: "issue-demo.de", name: "Issue Demo", reports: [], verified: true }] }, organizationId)).toMatchObject({ ok: true });

        const siteId = (await rpc<{ sites: { site: { _id: string } }[] }>(owner, "sites:list", {}, organizationId)).value?.sites[0]?.site._id ?? "";
        const target = async () => (await rpc<{ site: { issueTarget?: unknown } }>(owner, "sites:get", { siteId }, organizationId)).value?.site.issueTarget;

        expect(await rpc(owner, "sites:update", { issueTarget: "https://git.agentur.example/team/kunde", siteId }, organizationId)).toMatchObject({ ok: true });
        expect(await target()).toEqual({ host: "git.agentur.example", kind: "gitlab", path: "team/kunde" });
        expect(await rpc(owner, "sites:update", { issueTarget: "javascript:alert(1)", siteId }, organizationId)).toMatchObject({ code: "VALIDATION_ERROR", ok: false });
        expect(await target()).toEqual({ host: "git.agentur.example", kind: "gitlab", path: "team/kunde" });
        expect(await rpc(member, "sites:update", { issueTarget: "acme/kunde", siteId }, organizationId)).toMatchObject({ code: "FORBIDDEN", ok: false });
        expect(await rpc(owner, "sites:update", { issueTarget: null, siteId }, organizationId)).toMatchObject({ ok: true });
        expect(await target()).toBeNull();
    });
});
