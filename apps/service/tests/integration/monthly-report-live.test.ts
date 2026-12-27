import { readFileSync } from "node:fs";

import { extractLink, waitForMail } from "@lunora/mail/testing";
import { describe, expect, it } from "vitest";

import { BASE, createOrganization, rpc, serverUp, signIn } from "./harness";

/* One monthly client report through the real dev worker: the job path, the dev mailer, the unsubscribe link. */

const up = await serverUp();
const adminToken = ((): string => {
    try {
        return /^LUNORA_ADMIN_TOKEN=(.+)$/m.exec(readFileSync(".dev.vars", "utf8"))?.[1]?.trim().replaceAll(/^"|"$/g, "") ?? "";
    } catch {
        return "";
    }
})();
const recorded = readFileSync(new URL("../fixtures/reports/sample-de.json", import.meta.url), "utf8");
const DAY = 24 * 3_600_000;

describe.skipIf(!up || adminToken === "")("monthly client report (real dev worker)", () => {
    it("a site's report goes out as one mail per recipient with its own unsubscribe link, and a Pro organisation gets no share link", async () => {
        const owner = await signIn("it-monthly-owner@example.com", "Monthly Owner");
        const organizationId = await createOrganization(owner, "Monthly Agentur");
        const stamp = Date.now().toString(36);
        const client = `kunde-${stamp}@example.de`;
        const alert = `alert-${stamp}@example.de`;
        // The seeded run is a week old; move it to the middle of last month, whatever day it is today.
        const now = new Date();
        const middle = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15, 12);
        const month = new Date(middle).toISOString().slice(0, 7);
        const seeded = await rpc(owner, "dev:seedDemo", { plan: "pro", sites: [{ address: "monthly-demo.de", name: "Monthly Demo", recipients: [alert], reports: [recorded], verified: true }] }, organizationId);

        expect(seeded.ok, seeded.message).toBe(true);

        const siteId = (await rpc<{ sites: { site: { _id: string } }[] }>(owner, "sites:list", {}, organizationId)).value?.sites[0]?.site._id ?? "";

        expect(await rpc(owner, "dev:ageRuns", { days: Math.max(1, Math.round((Date.now() - 7 * DAY - middle) / DAY)), siteId }, organizationId)).toMatchObject({ ok: true });
        expect(await rpc(owner, "sites:update", { clientReport: { enabled: true, recipients: [client] }, siteId }, organizationId)).toMatchObject({ ok: true });

        const site = async () => (await rpc<{ site: { clientReport?: { recipients: string[] }; recipients: string[]; reportNextAt?: number | null } }>(owner, "sites:get", { siteId }, organizationId)).value?.site;

        expect(((await site())?.reportNextAt ?? 0) > Date.now()).toBe(true);
        expect(await rpc(owner, "dev:sendClientReportNow", { month, siteId }, organizationId)).toMatchObject({ ok: true });

        const mail = await waitForMail({ adminToken, baseUrl: BASE, subjectMatch: "Monatsbericht", timeoutMs: 40_000, to: client });
        const text = mail.text ?? "";

        expect(text).toContain("Monthly Demo");
        expect(text).toContain("Schweregrad");
        expect(text).not.toContain("/shared/");

        const link = extractLink(mail, { match: "/unsubscribe/report" });

        expect((await fetch(link)).status).toBe(200);

        const params = new URL(link).searchParams;
        const posted = await fetch(`${BASE}/unsubscribe/report`, { body: params, headers: { "content-type": "application/x-www-form-urlencoded", origin: BASE }, method: "POST" });

        expect(posted.status).toBe(200);

        let left = (await site())?.clientReport?.recipients;

        for (let attempt = 0; attempt < 40 && left?.length !== 0; attempt += 1) {
            // eslint-disable-next-line no-await-in-loop -- the scheduler removes it right after the POST
            await new Promise((resolve) => setTimeout(resolve, 250));
            // eslint-disable-next-line no-await-in-loop
            left = (await site())?.clientReport?.recipients;
        }

        expect(left).toEqual([]);
        // The alert recipients are another list and stay.
        expect((await site())?.recipients).toEqual([alert]);
    });
});
