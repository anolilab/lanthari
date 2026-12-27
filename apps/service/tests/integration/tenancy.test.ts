import { beforeAll, describe, expect, it } from "vitest";

import type { Session } from "./harness";
import { addMember, BASE, BUSINESS, clearOrganizations, createOrganization, removeMember, rpc, serverUp, setActive, signIn } from "./harness";

const up = await serverUp();

interface Listed {
    plan: string;
    sites: { site: { _id: string; host: string } }[];
}

describe.skipIf(!up)("tenant boundary and roles (real sessions)", () => {
    let ownerA: Session;
    let ownerB: Session;
    let viewerA: Session;
    let memberA: Session;
    let adminA: Session;
    let outsider: Session;
    let orgA: string;
    let orgB: string;
    let siteA: string;

    beforeAll(async () => {
        // One after the other: parallel sign-ups race on the local D1 file.
        ownerA = await signIn("it-owner-a@example.com", "Owner A");
        ownerB = await signIn("it-owner-b@example.com", "Owner B");
        viewerA = await signIn("it-viewer-a@example.com", "Viewer A");
        memberA = await signIn("it-member-a@example.com", "Member A");
        adminA = await signIn("it-admin-a@example.com", "Admin A");
        outsider = await signIn("it-outsider@example.com", "Outsider");
        orgA = await createOrganization(ownerA, "Agentur A");
        orgB = await createOrganization(ownerB, "Agentur B");
        await addMember(orgA, viewerA, "viewer");
        await addMember(orgA, memberA, "member");
        await addMember(orgA, adminA, "admin");

        const created = await rpc<string>(ownerA, "sites:create", { address: "kunde-a.example.de", cadence: "monthly", language: "de" }, orgA);

        expect(created.ok, created.message).toBe(true);
        siteA = created.value as string;
    });

    it("the owner reads their own site", async () => {
        const result = await rpc<Listed>(ownerA, "sites:list", {}, orgA);

        expect(result.value?.sites.map((entry) => entry.site.host)).toContain("kunde-a.example.de");
    });

    it("another organisation's owner is refused the shard", async () => {
        const result = await rpc(ownerB, "sites:list", {}, orgA);

        expect(result).toMatchObject({ code: "FORBIDDEN_SHARD", ok: false });
    });

    it("organisation B sees none of A's sites, and A's site id does not resolve in B", async () => {
        const list = await rpc<Listed>(ownerB, "sites:list", {}, orgB);
        const get = await rpc(ownerB, "sites:get", { siteId: siteA }, orgB);

        expect(list.value?.sites.map((entry) => entry.site.host)).not.toContain("kunde-a.example.de");
        expect(get).toMatchObject({ code: "NOT_FOUND", ok: false });
    });

    it("an anonymous caller gets nothing, root included", async () => {
        expect(await rpc(null, "sites:list", {}, orgA)).toMatchObject({ ok: false });
        expect(await rpc(null, "saas:me", {}, "__root__")).toMatchObject({ ok: false });
    });

    it("a signed-in user without a membership reaches the root only", async () => {
        expect(await rpc(outsider, "sites:list", {}, orgA)).toMatchObject({ code: "FORBIDDEN_SHARD", ok: false });
        expect((await rpc(outsider, "saas:me", {}, "__root__")).ok).toBe(true);
    });

    it("the viewer's role reaches the server as `viewer`", async () => {
        const me = await rpc<{ orgRole?: string }>(viewerA, "saas:me", {}, "__root__");

        expect(me.value?.orgRole).toBe("viewer");
    });

    it("a viewer reads sites and cannot change anything", async () => {
        expect((await rpc(viewerA, "sites:list", {}, orgA)).ok).toBe(true);
        expect((await rpc(viewerA, "sites:get", { siteId: siteA }, orgA)).ok).toBe(true);

        for (const [fn, args] of [
            ["sites:create", { address: "v.example.de", cadence: "monthly", language: "de" }],
            ["sites:update", { name: "x", siteId: siteA }],
            ["sites:setPaused", { paused: true, siteId: siteA }],
            ["sites:addPage", { path: "/a", siteId: siteA }],
            ["sites:remove", { siteId: siteA }],
        ] as const) {
            expect(await rpc(viewerA, fn, args, orgA), fn).toMatchObject({ code: "FORBIDDEN", ok: false });
        }
    });

    it("a member reads but may not manage sites", async () => {
        expect((await rpc(memberA, "sites:list", {}, orgA)).ok).toBe(true);
        expect(await rpc(memberA, "sites:update", { name: "x", siteId: siteA }, orgA)).toMatchObject({ code: "FORBIDDEN", ok: false });
    });

    it("an admin manages sites", async () => {
        const client = await rpc<string>(adminA, "client_records:create", { name: "Kunde A2" }, orgA);

        expect(client.ok, client.message).toBe(true);
        expect((await rpc(adminA, "sites:update", { clientId: client.value, siteId: siteA }, orgA)).ok).toBe(true);

        const got = await rpc<{ site: { clientName?: string } }>(adminA, "sites:get", { siteId: siteA }, orgA);

        expect(got.value?.site.clientName).toBe("Kunde A2");
    });

    it("the free plan stops the second site and a faster cadence", async () => {
        expect(await rpc(ownerA, "sites:create", { address: "zweite.example.de", cadence: "monthly", language: "de" }, orgA)).toMatchObject({ code: "PLAN_LIMIT", ok: false });
        expect(await rpc(ownerA, "sites:update", { cadence: "daily", siteId: siteA }, orgA)).toMatchObject({ code: "PLAN_LIMIT", ok: false });
    });

    it("refuses an address that is not a public origin", async () => {
        for (const address of ["localhost", "https://10.0.0.1", "https://user:pw@example.de"]) {
            expect(await rpc(ownerA, "sites:create", { address, cadence: "monthly", language: "de" }, orgA), address).toMatchObject({ code: "VALIDATION_ERROR", ok: false });
        }
    });

    it("a pinned page must be on the site; the free plan allows one", async () => {
        expect(await rpc(ownerA, "sites:addPage", { path: "https://evil.example/x", siteId: siteA }, orgA)).toMatchObject({ code: "VALIDATION_ERROR", ok: false });
        expect((await rpc(ownerA, "sites:addPage", { path: "/checkout", siteId: siteA }, orgA)).ok).toBe(true);
        expect(await rpc(ownerA, "sites:addPage", { path: "/kontakt", siteId: siteA }, orgA)).toMatchObject({ code: "PLAN_LIMIT", ok: false });
    });

    it("a new site starts paused until its domain is verified, and alert recipients need a plan with alerts", async () => {
        const got = await rpc<{ site: { pauseReason?: string; paused: boolean } }>(ownerA, "sites:get", { siteId: siteA }, orgA);

        expect(got.value?.site).toMatchObject({ pauseReason: "verification", paused: true });
        expect(await rpc(ownerA, "sites:update", { recipients: ["a@example.de"], siteId: siteA }, orgA)).toMatchObject({ code: "PLAN_LIMIT", ok: false });
    });

    it("an unverified site cannot be resumed", async () => {

        expect(await rpc(ownerA, "sites:setPaused", { paused: false, siteId: siteA }, orgA)).toMatchObject({ code: "UNPROCESSABLE", ok: false });
    });

    it("only admins and owners start a proof check; a site without the token stays pending", async () => {
        expect(await rpc(viewerA, "verification:check", { siteId: siteA }, orgA)).toMatchObject({ code: "FORBIDDEN", ok: false });

        const result = await rpc<{ state: string }>(ownerA, "verification:check", { siteId: siteA }, orgA);

        expect(result.value?.state).toBe("pending");
    });

    it("the same host in another organisation gets its own token", async () => {
        const mine = await rpc<{ site: { verification: { token: string } } }>(ownerA, "sites:get", { siteId: siteA }, orgA);
        const created = await rpc<string>(ownerB, "sites:create", { address: "kunde-a.example.de", cadence: "monthly", language: "de" }, orgB);

        expect(created.ok, created.message).toBe(true);

        const theirs = await rpc<{ site: { verification: { token: string } } }>(ownerB, "sites:get", { siteId: created.value }, orgB);

        expect(theirs.value?.site.verification.token).not.toBe(mine.value?.site.verification.token);
    });

    it("one person may create only a few organizations", async () => {
        const person = await signIn("it-org-limit@example.com", "Org Limit");

        await clearOrganizations(person);

        const results: unknown[] = [];

        for (let index = 0; index < 4; index += 1) {
            results.push(await (await fetch(`${BASE}/api/auth/organization/create`, { body: JSON.stringify({ metadata: BUSINESS, name: `Limit ${index}`, slug: `limit-${index}-${Date.now().toString(36)}` }), headers: { "content-type": "application/json", cookie: person.cookie, origin: BASE }, method: "POST" })).json());
        }

        expect(results.slice(0, 3).every((entry) => typeof (entry as { id?: unknown }).id === "string")).toBe(true);
        expect((results[3] as { message?: string }).message).toMatch(/maximum|limit|reached/i);

        await clearOrganizations(person);
    });

    it("a removed member loses the tenant at once", async () => {
        removeMember(orgA, memberA);
        await setActive(memberA, orgA);

        expect(await rpc(memberA, "sites:list", {}, orgA)).toMatchObject({ code: "FORBIDDEN_SHARD", ok: false });
    });
});
