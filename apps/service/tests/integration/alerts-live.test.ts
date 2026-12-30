import { readFileSync } from "node:fs";

import { extractLink, waitForMail } from "@lunora/mail/testing";
import { describe, expect, it } from "vitest";

import { BASE, createOrganization, rpc, serverUp, signIn, type RpcResult } from "./harness";
import { report } from "../support/report";

const up = await serverUp();
const adminToken = ((): string => {
    try {
        return /^LUNORA_ADMIN_TOKEN=(.+)$/m.exec(readFileSync(".dev.vars", "utf8"))?.[1]?.trim().replaceAll(/^"|"$/g, "") ?? "";
    } catch {
        return "";
    }
})();

describe.skipIf(!up || adminToken === "")("alerts, unsubscribe and share links through the real dev worker", () => {
    it("a new high finding becomes a captured mail; its signed unsubscribe link removes the recipient; a share link opens and dies with the run", async () => {
        const owner = await signIn("it-alerts-owner@example.com", "Alerts Owner");
        const organizationId = await createOrganization(owner, "Alerts Agentur");
        const to = `recipient-${Date.now().toString(36)}@example.de`;
        const base = report({ findings: [{ observation: "Alt `x`", ruleId: "old", severity: "medium" }] });
        const next = report({ findings: [{ observation: "Alt `x`", ruleId: "old", severity: "medium" }, { observation: "Neu `https://alerts.example.de/`", ruleId: "fresh-high", severity: "high" }] });
        const seeded = await rpc(owner, "dev:seedDemo", { sites: [{ address: "alerts.example.de", name: "Alerts Site", recipients: [to], reports: [JSON.stringify(base), JSON.stringify(next)], verified: true }] }, organizationId);

        expect(seeded.ok, seeded.message).toBe(true);

        const mail = await waitForMail({ adminToken, baseUrl: BASE, subjectMatch: "neue Beobachtung", timeoutMs: 40_000, to });
        const text = mail.text ?? "";

        expect(text).toContain("Alerts Site");
        expect(text).toContain("(hoch)");

        // The unsubscribe link: GET only asks, POST removes.
        const link = extractLink(mail, { match: "/unsubscribe" });
        const page = await fetch(link);

        expect(page.status).toBe(200);
        expect(await page.text()).toContain(to);

        const list = async () => (await rpc<{ sites: { site: { _id: string; recipients: string[] } }[] }>(owner, "sites:list", {}, organizationId)).value?.sites[0]?.site;

        expect((await list())?.recipients).toEqual([to]);

        const params = new URL(link).searchParams;
        const posted = await fetch(`${BASE}/unsubscribe`, { body: params, headers: { "content-type": "application/x-www-form-urlencoded", origin: BASE }, method: "POST" });

        expect(posted.status, await posted.clone().text()).toBe(200);

        // The POST schedules the shard mutation, so wait for the removal instead of racing the scheduler.
        let unsubscribed = await list();
        const deadline = Date.now() + 10_000;

        while (unsubscribed?.recipients.length !== 0 && Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, 200));
            unsubscribed = await list();
        }

        expect(unsubscribed?.recipients).toEqual([]);

        // The share link: Agency plan (the seed sets it), signed, readable without a session.
        const site = await list();
        const runs = await rpc<{ _id: string }[]>(owner, "runs:list", { siteId: site?._id }, organizationId);
        const runId = runs.value?.[0]?._id as string;
        const shared = await rpc<{ url: string }>(owner, "sharing:share", { days: 1, runId }, organizationId);

        expect(shared.ok, shared.message).toBe(true);

        const token = (shared.value?.url ?? "").split("/shared/")[1] as string;
        const open = await fetch(`${BASE}/shared-report/${token}`, { headers: { "x-share-token": token } });

        expect(open.status).toBe(200);
        expect(((await open.json()) as { siteName: string }).siteName).toBe("Alerts Site");
        expect((await fetch(`${BASE}/shared-report/${token}x`, { headers: { "x-share-token": `${token}x` } })).status).toBe(404);

        // The pseudo user reaches nothing else: not the sites, not the runs list, not the saas kit, not another shard.
        const asShare = async (fn: string, args: Record<string, unknown> = {}, shard: string = organizationId) =>
            (await (await fetch(`${BASE}/_lunora/rpc`, { body: JSON.stringify({ args, functionPath: fn, shardKey: shard }), headers: { "content-type": "application/json", origin: BASE, "x-share-token": token }, method: "POST" })).json()) as RpcResult;

        for (const fn of ["sites:list", "saas:overview"]) {
            expect((await asShare(fn)).error, fn).toBeDefined();
        }

        // `saas:me` has a public "nobody signed in" state: the share user gets no answer, not an error.
        expect(await asShare("saas:me")).toEqual({ result: null });

        expect((await asShare("runs:list", { siteId: site?._id })).error?.code).toBe("UNAUTHORIZED");
        expect((await asShare("runs:sharedReport", {}, "someone-elses-org")).error).toBeDefined();

        // Removing the site ends the link; the erasure also runs through the scheduler.
        expect((await rpc(owner, "sites:remove", { siteId: site?._id }, organizationId)).ok).toBe(true);

        const shareStatus = async () => (await fetch(`${BASE}/shared-report/${token}`, { headers: { "x-share-token": token } })).status;
        let status = await shareStatus();
        const shareDeadline = Date.now() + 10_000;

        while (status !== 404 && Date.now() < shareDeadline) {
            await new Promise((resolve) => setTimeout(resolve, 200));
            status = await shareStatus();
        }

        expect(status).toBe(404);
    }, 120_000);
});
