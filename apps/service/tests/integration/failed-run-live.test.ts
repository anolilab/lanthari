import { readFileSync } from "node:fs";

import { waitForMail } from "@lunora/mail/testing";
import { describe, expect, it } from "vitest";

import { BASE, createOrganization, rpc, signIn, stackUp } from "./harness";

/*
 * A run whose site does not answer (real dev worker and engine): it is stored as failed with its reason, not as a report of
 * nothing, and the alert queue delivers one "check failed" mail. The address is random per run, so it belongs to no one and no
 * site is contacted; without a network the lookup fails the same way.
 */

const up = await stackUp();
const adminToken = ((): string => {
    try {
        return /^LUNORA_ADMIN_TOKEN=(.+)$/m.exec(readFileSync(".dev.vars", "utf8"))?.[1]?.trim().replaceAll(/^"|"$/g, "") ?? "";
    } catch {
        return "";
    }
})();

interface Run {
    error?: string;
    findings: unknown[];
    state: string;
}

describe.skipIf(!up || adminToken === "")("a failed run (real dev worker and engine)", () => {
    it("a site that does not answer fails the run with site_unreachable and mails the recipients once", async () => {
        const owner = await signIn("it-failed-owner@example.com", "Failed Owner");
        const organizationId = await createOrganization(owner, "Ausfall Agentur");
        const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
        const to = `it-failed-${stamp}@example.de`;
        const seeded = await rpc(owner, "dev:seedDemo", { sites: [{ address: `lanthari-e2e-${stamp}.de`, name: "Ausfall Site", recipients: [to], reports: [], verified: true }] }, organizationId);

        expect(seeded.ok, seeded.message).toBe(true);

        const list = await rpc<{ sites: { site: { _id: string; lastRun?: { state: string } } }[] }>(owner, "sites:list", {}, organizationId);
        const siteId = list.value?.sites[0]?.site._id ?? "";

        expect((await rpc(owner, "runs:start", { siteId }, organizationId)).ok).toBe(true);

        let runs: Run[] = [];

        for (let attempt = 0; attempt < 60 && !runs.some((run) => run.state !== "running"); attempt += 1) {
            await new Promise((resolve) => setTimeout(resolve, 2000));
            runs = (await rpc<Run[]>(owner, "runs:list", { siteId }, organizationId)).value ?? [];
        }

        expect(runs[0]).toMatchObject({ error: "site_unreachable", findings: [], state: "failed" });

        const after = await rpc<{ sites: { site: { lastRun?: { state: string } } }[] }>(owner, "sites:list", {}, organizationId);

        expect(after.value?.sites[0]?.site.lastRun?.state).toBe("failed");

        const mail = await waitForMail({ adminToken, baseUrl: BASE, subjectMatch: "fehlgeschlagen", timeoutMs: 40_000, to });

        expect(mail.subject).toBe("Ausfall Site: Die Prüfung ist fehlgeschlagen");
    }, 180_000);
});
