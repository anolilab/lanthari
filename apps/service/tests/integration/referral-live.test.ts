import { readFileSync } from "node:fs";

import { extractLink, waitForMail } from "@lunora/mail/testing";
import { describe, expect, it } from "vitest";

import { BOM } from "../../lunora/lib/csv";
import { signedEvent } from "../../lunora/payment/dev-provider";
import type { Session } from "./harness";
import { BASE, BUSINESS, createOrganization, makePlatformAdmin, rpc, serverUp, setActive, signIn } from "./harness";

/*
 * The referral programme against the real dev worker: the link, the attribution when an organisation is created from it (with
 * nothing stored in the browser), the commission the dev payment provider's events earn through the real webhook path, a
 * redelivered event, a refund, the payout list and the sealed payout details.
 */

const up = await serverUp();
const devVars = ((): string => {
    try {
        return readFileSync(".dev.vars", "utf8");
    } catch {
        return "";
    }
})();
const value = (name: string): string => new RegExp(`^${name}=(.+)$`, "m").exec(devVars)?.[1]?.trim().replaceAll(/^"|"$/g, "") ?? "";
const devSecret = value("DEV_PAYMENT_SECRET");
const adminToken = value("LUNORA_ADMIN_TOKEN");
const devPayments = value("PAYMENT_PROVIDER") === "dev";
const run = Date.now().toString(36);

interface Mine {
    canStoreDetails: boolean;
    code?: string;
    earnedMinor: number;
    hasDetails: boolean;
    openMinor: number;
    paying: number;
    signedUp: number;
}

const mine = (session: Session) => rpc<Mine>(session, "referrals:mine", {});

const until = async <T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> => {
    let found = await read();

    for (let attempt = 0; attempt < 40 && !done(found); attempt += 1) {
        await new Promise((resolve) => {
            setTimeout(resolve, 250);
        });
        found = await read();
    }

    return found;
};

/** Creates an organisation the way the page does: with the code in the request's metadata. Returns the response too. */
const createWithCode = async (session: Session, name: string, code: string): Promise<{ id: string; response: Response }> => {
    const response = await fetch(`${BASE}/api/auth/organization/create`, {
        body: JSON.stringify({ keepCurrentActiveOrganization: true, metadata: { ...BUSINESS, ref: code }, name, slug: `${name.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}-${run}` }),
        headers: { "content-type": "application/json", cookie: session.cookie, origin: BASE },
        method: "POST",
    });
    const body = (await response.clone().json()) as { id: string };

    return { id: body.id, response };
};

const press = async (url: string, fields: Record<string, string>): Promise<Response> => fetch(url, { body: new URLSearchParams(fields), method: "POST", redirect: "manual" });

describe.skipIf(!up || !devPayments || devSecret === "")("the referral programme (real dev worker)", () => {
    it("a link earns 20 % of the net catalog price per paid period; a repeated event, a refund and a payout are booked as they should", async () => {
        const referrer = await signIn(`it-ref-a-${run}@example.com`, "Referrer");
        const orgA = await createOrganization(referrer, "Empfehler Agentur");

        // No verified site, no link.
        expect(await rpc(referrer, "referralLink:request", {}, orgA)).toMatchObject({ code: "UNPROCESSABLE", ok: false });

        const seeded = await rpc(referrer, "dev:seedDemo", { plan: "free", sites: [{ address: `empfehler-${run}.de`, name: "Eigene Seite", reports: [], verified: false }] }, orgA);

        expect(seeded.ok, seeded.message).toBe(true);

        const sites = await rpc<{ sites: { site: { _id: string } }[] }>(referrer, "sites:list", {}, orgA);

        await rpc(referrer, "dev:skipVerification", { siteId: sites.value?.sites[0]?.site._id ?? "" }, orgA);
        expect((await rpc(referrer, "referralLink:request", {}, orgA)).ok).toBe(true);

        const link = await until(() => mine(referrer), (found) => found.value?.code !== undefined);
        const code = link.value?.code ?? "";

        expect(code).toMatch(/^[A-Za-z0-9_-]{10}$/);

        // The landing page answers the link and sets no cookie.
        const landing = await fetch(`${BASE}/?ref=${code}`, { redirect: "manual" });

        expect(landing.status).toBe(200);
        expect(landing.headers.getSetCookie()).toEqual([]);

        // A new person creates an organisation from the link: it is recorded, and the response carries no cookie that holds the code.
        const referred = await signIn(`it-ref-b-${run}@example.com`, "Referred");
        const created = await createWithCode(referred, "Geworbene Agentur", code);

        expect(created.response.headers.getSetCookie().join("\n")).not.toContain(code);
        await setActive(referred, created.id);
        expect((await until(() => mine(referrer), (found) => found.value?.signedUp === 1)).value?.signedUp).toBe(1);

        // The referrer's own second organisation from the same link does not count.
        const own = await createWithCode(referrer, "Eigene Zweitagentur", code);

        expect(own.id).toBeTruthy();
        await new Promise((resolve) => {
            setTimeout(resolve, 1500);
        });
        expect((await mine(referrer)).value?.signedUp).toBe(1);

        // The referred organisation pays (the dev provider's checkout sends the events through the webhook path).
        const checkout = await rpc<{ url: string }>(referred, "payment:checkout", { priceId: "prod_pro" });

        expect(checkout.ok, checkout.message).toBe(true);
        expect((await press(checkout.value?.url ?? "", { action: "pay" })).status).toBe(303);
        expect((await until(() => mine(referrer), (found) => found.value?.earnedMinor === 480)).value).toMatchObject({ earnedMinor: 480, openMinor: 480, paying: 1 });

        // A renewal is the next paid period.
        const portal = await rpc<{ url: string }>(referred, "payment:portal", {});
        const portalUrl = new URL(portal.value?.url ?? "");
        const sig = portalUrl.searchParams.get("sig") ?? "";
        const subscriptions = (await rpc<{ providerSubscriptionId: string }[]>(referred, "payment:mySubscriptions", {})).value ?? [];
        const subscription = subscriptions[0]?.providerSubscriptionId ?? "";

        await press(portalUrl.href, { action: "renew", sig, subscription });

        expect((await until(() => mine(referrer), (found) => found.value?.earnedMinor === 960)).value?.earnedMinor).toBe(960);

        // The same signed event delivered twice writes one row.
        const row = {
            cancel_at_period_end: 0,
            created_at: Date.now(),
            customer_id: `dev_cus_${created.id}`,
            id: subscription,
            period_end: Date.now() + 90 * 86_400_000,
            period_start: Date.now() + 60 * 86_400_000,
            price_id: "prod_pro",
            reference_id: created.id,
            state: "active" as const,
            updated_at: Date.now(),
        };
        const event = await signedEvent(devSecret, "subscription.updated", row, Date.now(), { paid: true });
        const deliver = (): Promise<Response> => fetch(`${BASE}/payment/webhook`, { body: event.body, headers: event.headers, method: "POST" });

        expect((await deliver()).status).toBe(200);
        expect((await until(() => mine(referrer), (found) => found.value?.earnedMinor === 1440)).value?.earnedMinor).toBe(1440);
        expect((await deliver()).status).toBe(200);
        await new Promise((resolve) => {
            setTimeout(resolve, 1000);
        });
        expect((await mine(referrer)).value?.earnedMinor).toBe(1440);

        // A refund takes the commission of its period back.
        await press(portalUrl.href, { action: "refund", sig, subscription });

        expect((await until(() => mine(referrer), (found) => found.value?.earnedMinor === 960)).value?.earnedMinor).toBe(960);

        // An event with a wrong signature books nothing.
        const forged = await fetch(`${BASE}/payment/webhook`, { body: event.body.replace("dev_evt_", "dev_evt_x"), headers: event.headers, method: "POST" });

        expect(forged.status).toBeGreaterThanOrEqual(400);
        expect((await mine(referrer)).value?.earnedMinor).toBe(960);
    }, 180_000);

    it("payout details are sealed and read by an owner only; the admin's list, payout and export work", async () => {
        const owner = await signIn(`it-ref-c-${run}@example.com`, "Payee");
        const org = await createOrganization(owner, "Auszahlung Agentur");
        const seeded = await rpc(owner, "dev:seedDemo", { plan: "free", sites: [{ address: `auszahlung-${run}.de`, name: "Seite", reports: [], verified: true }] }, org);

        expect(seeded.ok, seeded.message).toBe(true);
        expect((await rpc(owner, "referralLink:request", {}, org)).ok).toBe(true);
        await until(() => mine(owner), (found) => found.value?.code !== undefined);

        expect((await mine(owner)).value?.canStoreDetails).toBe(true);
        expect(await rpc(owner, "referrals:savePayoutDetails", { holder: "Kunde GmbH", iban: "DE00 0000 0000 0000 0000 00" })).toMatchObject({ code: "VALIDATION_ERROR", ok: false });
        expect((await rpc(owner, "referrals:savePayoutDetails", { holder: "Kunde GmbH", iban: "DE89 3704 0044 0532 0130 00" })).ok).toBe(true);
        expect(await rpc(owner, "referrals:payoutDetails", {})).toMatchObject({ ok: true, value: { holder: "Kunde GmbH", iban: "DE89370400440532013000" } });
        expect(JSON.stringify((await mine(owner)).value)).not.toContain("DE89");

        const admin = await signIn(`it-ref-admin-${run}@example.com`, "Ref Admin");

        makePlatformAdmin(admin);

        const month = new Date().toISOString().slice(0, 7);

        expect((await rpc<{ rows: unknown[] }>(admin, "referrals:adminPartners", { month })).ok).toBe(true);
        expect(await rpc(owner, "referrals:adminPartners", { month })).toMatchObject({ code: "FORBIDDEN", ok: false });
        expect(await rpc(owner, "referrals:adminExport", { month })).toMatchObject({ code: "FORBIDDEN", ok: false });
        expect(await rpc(admin, "referrals:adminPayoutDetails", { organizationId: org })).toMatchObject({ ok: true, value: { iban: "DE89370400440532013000" } });
        expect((await rpc<{ csv: string }>(admin, "referrals:adminExport", { month })).value?.csv.startsWith(`${BOM}organisation,`)).toBe(true);
    }, 120_000);

    it.skipIf(adminToken === "")("the code rides through sign-up and the verification mail in the link, with no cookie of its own", async () => {
        const email = `it-ref-d-${run}@example.com`;
        const destination = "/auth/organizations?ref=AbCdEfGh-_";
        const signUp = await fetch(`${BASE}/api/auth/sign-up/email`, {
            body: JSON.stringify({ callbackURL: destination, email, name: "Link Person", password: "Test-Passw0rd-1!" }),
            headers: { "content-type": "application/json", origin: BASE },
            method: "POST",
        });

        expect(signUp.status).toBe(200);
        expect(signUp.headers.getSetCookie().join("\n")).not.toContain("AbCdEfGh-_");

        const mail = await waitForMail({ adminToken, baseUrl: BASE, subjectMatch: "Bestätige deine E-Mail-Adresse", timeoutMs: 20_000, to: email });
        const verified = await fetch(extractLink(mail, { match: "/verify-email" }), { redirect: "manual" });

        expect(new URL(verified.headers.get("location") ?? "", BASE).pathname + new URL(verified.headers.get("location") ?? "", BASE).search).toBe(destination);
    }, 60_000);
});
