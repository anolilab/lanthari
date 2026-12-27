import { readFileSync } from "node:fs";

import { extractLink, waitForMail } from "@lunora/mail/testing";
import { describe, expect, it } from "vitest";

import type { Session } from "./harness";
import { BASE, clearOrganizations, createOrganization, rpc, serverUp, signIn } from "./harness";

/* An invitation end to end: the mail, the page it links to, the acceptance and the seat it takes (real dev worker). */

const up = await serverUp();
const devVars = ((): string => {
    try {
        return readFileSync(".dev.vars", "utf8");
    } catch {
        return "";
    }
})();
const value = (name: string): string => new RegExp(`^${name}=(.+)$`, "m").exec(devVars)?.[1]?.trim().replaceAll(/^"|"$/g, "") ?? "";
const adminToken = value("LUNORA_ADMIN_TOKEN");
const devPayments = value("PAYMENT_PROVIDER") === "dev";

const auth = async (session: Session, path: string, body: unknown): Promise<{ json: Record<string, unknown>; status: number }> => {
    const response = await fetch(`${BASE}/api/auth${path}`, { body: JSON.stringify(body), headers: { "content-type": "application/json", cookie: session.cookie, origin: BASE }, method: "POST" });

    return { json: (await response.json().catch(() => ({}))) as Record<string, unknown>, status: response.status };
};

const memberIds = async (session: Session, organizationId: string): Promise<string[]> => {
    const response = await fetch(`${BASE}/api/auth/organization/get-full-organization?organizationId=${organizationId}`, { headers: { cookie: session.cookie } });

    return ((await response.json()) as { members: { userId: string }[] }).members.map((member) => member.userId);
};

describe.skipIf(!up || !devPayments || adminToken === "")("an invitation from the mail to a seat (real dev worker)", () => {
    it("the invited person gets the mail, opens the page, accepts with the invited address and becomes a member", async () => {
        const stamp = Date.now().toString(36);
        const guestEmail = `it-invite-guest-${stamp}@example.com`;
        const owner = await signIn("it-invite-owner@example.com", "Invite Owner");
        const organizationId = await createOrganization(owner, "Einladung Agentur");

        // Agency through the dev provider's checkout, so there are seats to invite into.
        const checkout = await rpc<{ url: string }>(owner, "payment:checkout", { priceId: "prod_agency" });

        expect(checkout.ok, checkout.message).toBe(true);
        expect((await fetch(checkout.value?.url ?? "", { body: new URLSearchParams({ action: "pay" }), method: "POST", redirect: "manual" })).status).toBe(303);

        expect((await auth(owner, "/organization/invite-member", { email: guestEmail, organizationId, role: "member" })).status).toBe(200);

        const mail = await waitForMail({ adminToken, baseUrl: BASE, subjectMatch: "Einladung zu Einladung Agentur", timeoutMs: 30_000, to: guestEmail });
        const link = new URL(extractLink(mail, { match: "/invitation" }) ?? "");
        const invitationId = link.searchParams.get("invitationId") ?? "";

        expect(link.origin).toBe(BASE);
        expect(invitationId).not.toBe("");
        expect((await fetch(link)).status).toBe(200);

        // Someone else cannot take the invitation.
        const stranger = await signIn(`it-invite-stranger-${stamp}@example.com`, "Stranger");

        expect((await auth(stranger, "/organization/accept-invitation", { invitationId })).status).toBeGreaterThanOrEqual(400);

        const guest = await signIn(guestEmail, "Invite Guest");

        expect((await auth(guest, "/organization/accept-invitation", { invitationId })).status).toBe(200);
        expect(await memberIds(owner, organizationId)).toContain(guest.userId);
        expect(await memberIds(owner, organizationId)).not.toContain(stranger.userId);

        await clearOrganizations(owner);
    });
});
