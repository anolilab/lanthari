import { readFileSync } from "node:fs";

import { extractLink, waitForMail } from "@lunora/mail/testing";
import { describe, expect, it } from "vitest";

import { BASE, createOrganization, LIVE_TARGET, rpc, signIn, stackUp } from "./harness";

/* The mail after a scheduled check on Free: a real check, the queue, the dev mailer and the link that switches the mail off. */

const up = await stackUp();
const adminToken = ((): string => {
    try {
        return /^LUNORA_ADMIN_TOKEN=(.+)$/m.exec(readFileSync(".dev.vars", "utf8"))?.[1]?.trim().replaceAll(/^"|"$/g, "") ?? "";
    } catch {
        return "";
    }
})();
const recorded = readFileSync(new URL("../fixtures/reports/sample-de.json", import.meta.url), "utf8");

describe.skipIf(!up || LIVE_TARGET === "" || adminToken === "")("the mail after a scheduled check on Free (real dev worker and engine)", () => {
    it("goes to the owner with a link to the report, and its link switches it off for the site", async () => {
        const email = `it-result-${Date.now().toString(36)}@example.com`;
        const owner = await signIn(email, "Result Owner");
        const organizationId = await createOrganization(owner, "Result Agentur");
        const seeded = await rpc(owner, "dev:seedDemo", { plan: "free", sites: [{ address: LIVE_TARGET, name: "Result Site", reports: [recorded], verified: true }] }, organizationId);

        expect(seeded.ok, seeded.message).toBe(true);

        const siteId = (await rpc<{ sites: { site: { _id: string } }[] }>(owner, "sites:list", {}, organizationId)).value?.sites[0]?.site._id ?? "";
        const resultMail = async () => (await rpc<{ site: { resultMail?: boolean } }>(owner, "sites:get", { siteId }, organizationId)).value?.site.resultMail;

        expect(await rpc(owner, "dev:runScheduledNow", { siteId }, organizationId)).toMatchObject({ ok: true });

        const mail = await waitForMail({ adminToken, baseUrl: BASE, subjectMatch: "Result Site", timeoutMs: 200_000, to: email });

        expect(mail.text).toContain(`/sites/${siteId}/runs/`);
        expect(mail.text).toMatch(/Schweregrad|severity/u);

        const link = extractLink(mail, { match: "/unsubscribe/result" });

        expect((await fetch(link)).status).toBe(200);
        expect(await resultMail()).toBeUndefined();
        expect((await fetch(`${BASE}/unsubscribe/result`, { body: new URL(link).searchParams, headers: { "content-type": "application/x-www-form-urlencoded", origin: BASE }, method: "POST" })).status).toBe(200);
        await expect.poll(resultMail, { interval: 250, timeout: 10_000 }).toBe(false);
    }, 230_000);
});
