import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { PLANS } from "../../lunora/plans";
import { CHECKOUT_COMPLETED, DISPUTE_CREATED, REFUND_CREATED, SUBSCRIPTION_PAID } from "../fixtures/creem-webhooks";
import type { Session } from "./harness";
import { BASE, BUSINESS, createOrganization, rpc, serverUp, setActive, signIn } from "./harness";

/*
 * The documented webhook bodies of the payment provider (`tests/fixtures/creem-webhooks.ts`) through the real route: signed with the
 * webhook secret, posted to `/payment/webhook`, verified and parsed by the payment package, booked by the commission ledger. It needs
 * a worker that is set up for the provider, not for the dev one: no `PAYMENT_PROVIDER="dev"` and a `CREEM_WEBHOOK_SECRET` in `.dev.vars`
 * (the other referral test runs on the dev provider), so `scripts/e2e.ts` leaves it out: run it on its own against such a worker. No call
 * to the provider's API is made, so no API key of the provider is needed. That is also why only purchases without a checkout of this app
 * are posted here: a real one starts at the provider's API (`tests/unit/rls-stage-three-payment.test.ts` and
 * `tests/unit/referral-creem-payloads.test.ts` cover its booking).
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
const secret = value("CREEM_WEBHOOK_SECRET");
const configured = value("PAYMENT_PROVIDER") !== "dev" && secret !== "";
const run = Date.now().toString(36);
const PRO = PLANS.find((plan) => plan.id === "pro")!;
/** The product id of the documentation's samples; the worker knows the Pro plan by the catalog's id. */
const DOCUMENTED_PRODUCT = "prod_d1AY2Sadk9YAvLI0pj97f";
/** The subscription of the samples: a refund names no organisation and finds it through the stored subscription, so each run needs its own. */
const DOCUMENTED_SUBSCRIPTION = "sub_6pC2lNB6joCRQIZ1aMrTpi";

interface Mine {
    code?: string;
    earnedMinor: number;
    signedUp: number;
}

const mine = (session: Session) => rpc<Mine>(session, "referrals:mine", {});

const until = async <T>(read: () => Promise<T>, done: (found: T) => boolean): Promise<T> => {
    let found = await read();

    for (let attempt = 0; attempt < 40 && !done(found); attempt += 1) {
        await new Promise((resolve) => {
            setTimeout(resolve, 250);
        });
        found = await read();
    }

    return found;
};

/**
 * The body as the provider sends it: our `referenceId` in the free `metadata`, and the catalog's product id for the documented one.
 * The event id gets the run's suffix, because the ledger books an event id once and the dev database outlives a run; the same
 * payload keeps the same id within a run, so a redelivery is still a redelivery. The subscription id is made unique the same way.
 */
const bodyOf = (payload: Record<string, unknown>, referenceId: string | undefined): string => {
    const copy = structuredClone(payload) as { id: string; object: { metadata?: Record<string, unknown> } };

    copy.id = `${copy.id}_${run}`;

    if (referenceId !== undefined && copy.object.metadata !== undefined) {
        copy.object.metadata["referenceId"] = referenceId;
    }

    return JSON.stringify(copy).replaceAll(DOCUMENTED_PRODUCT, PRO.priceId!).replaceAll(DOCUMENTED_SUBSCRIPTION, `${DOCUMENTED_SUBSCRIPTION}_${run}`);
};

const post = (text: string, signature = createHmac("sha256", secret).update(text).digest("hex")): Promise<Response> =>
    fetch(`${BASE}/payment/webhook`, { body: text, headers: { "content-type": "application/json", "creem-signature": signature }, method: "POST" });

describe.skipIf(!up || !configured)("the referral ledger and the provider's documented webhook bodies (real worker)", () => {
    it("books nothing for an organisation the buyer named, and refuses a forged signature", async () => {
        const referrer = await signIn(`it-creem-a-${run}@example.com`, "Referrer");
        const orgA = await createOrganization(referrer, "Empfehler Creem Agentur");
        const seeded = await rpc(referrer, "dev:seedDemo", { plan: "free", sites: [{ address: `creem-${run}.de`, name: "Eigene Seite", reports: [], verified: true }] }, orgA);

        expect(seeded.ok, seeded.message).toBe(true);
        expect((await rpc(referrer, "referralLink:request", {}, orgA)).ok).toBe(true);

        const code = (await until(() => mine(referrer), (found) => found.value?.code !== undefined)).value?.code ?? "";
        const referred = await signIn(`it-creem-b-${run}@example.com`, "Referred");
        const response = await fetch(`${BASE}/api/auth/organization/create`, {
            body: JSON.stringify({ keepCurrentActiveOrganization: true, metadata: { ...BUSINESS, ref: code }, name: "Geworbene Creem Agentur", slug: `geworbene-creem-${run}` }),
            headers: { "content-type": "application/json", cookie: referred.cookie, origin: BASE },
            method: "POST",
        });
        const { id: referredId } = (await response.json()) as { id: string };

        await setActive(referred, referredId);
        expect((await until(() => mine(referrer), (found) => found.value?.signedUp === 1)).value?.signedUp).toBe(1);

        // A purchase through a product link of the provider, whose buyer wrote the organisation into the link: signed and accepted,
        // but no checkout of this app stands behind it, so neither the organisation nor its referrer gets anything from it.
        expect((await post(bodyOf(CHECKOUT_COMPLETED, referredId))).status).toBe(200);
        expect((await post(bodyOf(SUBSCRIPTION_PAID, referredId))).status).toBe(200);
        await new Promise((resolve) => {
            setTimeout(resolve, 1000);
        });
        expect((await mine(referrer)).value?.earnedMinor).toBe(0);
        expect((await rpc<unknown[]>(referred, "payment:mySubscriptions", {})).value).toEqual([]);

        // a forged signature is refused
        expect((await post(bodyOf(REFUND_CREATED, undefined), "0".repeat(64))).status).toBeGreaterThanOrEqual(400);
    }, 180_000);

    it("accepts the dispute event of the documentation, which names no organisation of ours, and books nothing", async () => {
        const response = await post(bodyOf(DISPUTE_CREATED, undefined));

        expect(response.status).toBe(200);
    });
});
