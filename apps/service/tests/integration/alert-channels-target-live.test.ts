import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { createOrganization, ENGINE_SECRET, LIVE_TARGET, rpc, serverUp, signIn } from "./harness";
import { report } from "../support/report";

/**
 * The alert channels' webhook path against a real address: the live target (`ENGINE_LIVE_TARGET`, a site its owner controls), as the
 * other live run tests do. The offline run leaves this file out (`scripts/e2e.ts`). The request the engine sends is a signed POST to a path
 * the site does not have, so the answer is a 404, which is what the test reads.
 */
const up = await serverUp();
const ENGINE_URL = process.env["ENGINE_URL"] ?? "http://127.0.0.1:8090";

describe.skipIf(!up || LIVE_TARGET === "")("the webhook channel through the real engine, to the live target", () => {
    it("sends a webhook through the engine to the live target, signed, and maps what it answers", async () => {
        const owner = await signIn("it-channels-hook@example.com", "Channels Hook");
        const organizationId = await createOrganization(owner, "Hook Agentur");

        await rpc(owner, "dev:seedDemo", { sites: [{ address: "hook.example.de", name: "Hook", recipients: [], reports: [JSON.stringify(report())], verified: true }] }, organizationId);

        const added = await rpc<{ id: string; secret: string }>(owner, "alert_channels:add", { kind: "webhook", siteId: null, url: `https://${LIVE_TARGET}/lanthari-webhook-test` }, organizationId);

        expect(added.ok, added.message).toBe(true);
        expect(added.value?.secret).toMatch(/^[\w-]{43}$/);

        // The site has no such route: the engine's request went out, over TLS, to the real host, and its answer is a receipt.
        // A 404 is a destination that is gone; a 405 or another 4xx is a refusal.
        const tested = await rpc<{ receipt: string; status: number }>(owner, "alert_channels:test", { channelId: added.value?.id }, organizationId);

        expect(tested.ok, tested.message).toBe(true);
        expect(["gone", "rejected"]).toContain(tested.value?.receipt);
        expect(tested.value?.status).toBeGreaterThanOrEqual(400);
        expect(tested.value?.status).toBeLessThan(500);
    }, 120_000);
});

describe.skipIf(!up || LIVE_TARGET === "" || ENGINE_SECRET === undefined)("the engine's delivery endpoint, on the live target", () => {
    const deliver = async (url: string): Promise<Response> => {
        const body = JSON.stringify({ body: '{"event":"alert.test"}', headers: { "content-type": "application/json" }, url });
        const timestamp = String(Date.now());
        const signature = `v1=${createHmac("sha256", ENGINE_SECRET ?? "").update(`${timestamp}.${body}`).digest("hex")}`;

        return fetch(`${ENGINE_URL}/deliver`, { body, headers: { "content-type": "application/json", "x-engine-signature": signature, "x-engine-timestamp": timestamp }, method: "POST" });
    };

    it("follows no redirect: the 3xx of the live target's www address is the answer", async () => {
        // The www address of the target redirects to its apex; the engine reports that status and asks nothing more.
        const response = await deliver(`https://www.${LIVE_TARGET}/`);

        expect(response.status).toBe(200);
        expect([301, 302, 307, 308]).toContain(((await response.json()) as { status: number }).status);
    });
});
