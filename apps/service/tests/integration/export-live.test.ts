import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { Session } from "./harness";
import { BASE, createOrganization, rpc, serverUp, signIn } from "./harness";

/* The report export (JSON, every plan) and the run page it is printed from (real dev worker). */

const up = await serverUp();
const recorded = readFileSync(new URL("../fixtures/reports/sample-de.json", import.meta.url), "utf8");

const seededRun = async (owner: Session, organizationId: string, plan: "agency" | "free"): Promise<{ runId: string; siteId: string }> => {
    const seeded = await rpc(owner, "dev:seedDemo", { plan, sites: [{ address: "export-demo.de", name: "Export Demo", reports: [recorded], verified: true }] }, organizationId);

    expect(seeded.ok, seeded.message).toBe(true);

    const list = await rpc<{ sites: { site: { _id: string } }[] }>(owner, "sites:list", {}, organizationId);
    const siteId = list.value?.sites[0]?.site._id ?? "";
    const runs = await rpc<{ _id: string }[]>(owner, "runs:list", { siteId }, organizationId);

    return { runId: runs.value?.[0]?._id ?? "", siteId };
};

describe.skipIf(!up)("report export and the run page (real dev worker)", () => {
    it("an Agency organisation exports the stored report as a dated JSON file, and its run page renders", async () => {
        const owner = await signIn("it-export-owner@example.com", "Export Owner");
        const organizationId = await createOrganization(owner, "Export Agentur");
        const { runId, siteId } = await seededRun(owner, organizationId, "agency");
        const exported = await rpc<{ filename: string; json: string }>(owner, "runs:exportReport", { runId }, organizationId);

        expect(exported.ok, exported.message).toBe(true);
        expect(exported.value?.filename).toMatch(/^export-demo\.de-\d{4}-\d{2}-\d{2}\.json$/);

        const report = JSON.parse(exported.value?.json ?? "{}") as { findings: unknown[]; rulesVersion: number };

        expect(report.findings.length).toBe((JSON.parse(recorded) as { findings: unknown[] }).findings.length);
        expect(report.rulesVersion).toBeGreaterThan(0);

        // The page the report is printed from.
        const page = await fetch(`${BASE}/sites/${siteId}/runs/${runId}`, { headers: { cookie: owner.cookie } });

        expect(page.status).toBe(200);
    });

    it("the Free plan exports too", async () => {
        const owner = await signIn("it-export-free@example.com", "Export Free");
        const organizationId = await createOrganization(owner, "Export Einzel");
        const { runId } = await seededRun(owner, organizationId, "free");

        expect((await rpc<{ filename: string; json: string }>(owner, "runs:exportReport", { runId }, organizationId)).ok).toBe(true);
    });
});
