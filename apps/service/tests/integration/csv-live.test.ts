import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { Session } from "./harness";
import { createOrganization, rpc, serverUp, signIn } from "./harness";

/* The CSV export of a run and of the list across websites (real dev worker). */

const up = await serverUp();
const recorded = readFileSync(new URL("../fixtures/reports/sample-de.json", import.meta.url), "utf8");

const seededRun = async (owner: Session, organizationId: string, plan: "free" | "pro"): Promise<string> => {
    const seeded = await rpc(owner, "dev:seedDemo", { plan, sites: [{ address: "csv-demo.de", name: "Csv Demo", reports: [recorded], verified: true }] }, organizationId);

    expect(seeded.ok, seeded.message).toBe(true);

    const list = await rpc<{ sites: { site: { _id: string } }[] }>(owner, "sites:list", {}, organizationId);
    const runs = await rpc<{ _id: string }[]>(owner, "runs:list", { siteId: list.value?.sites[0]?.site._id ?? "" }, organizationId);

    return runs.value?.[0]?._id ?? "";
};

describe.skipIf(!up)("CSV export (real dev worker)", () => {
    it("a Pro organisation takes the run and the cross-site list as CSV with the byte order mark", async () => {
        const owner = await signIn("it-csv-owner@example.com", "Csv Owner");
        const organizationId = await createOrganization(owner, "Csv Agentur");
        const runId = await seededRun(owner, organizationId, "pro");
        const one = await rpc<{ csv: string; filename: string }>(owner, "runs:exportCsv", { runId }, organizationId);

        expect(one.ok, one.message).toBe(true);
        expect(one.value?.filename).toMatch(/^csv-demo\.de-\d{4}-\d{2}-\d{2}\.csv$/);
        expect(one.value?.csv.startsWith("﻿")).toBe(true);
        expect(one.value?.csv.split("\r\n").length).toBeGreaterThan(2);

        const all = await rpc<{ csv: string }>(owner, "findings:exportAcross", { locale: "de", status: "alle" }, organizationId);

        expect(all.ok, all.message).toBe(true);
        expect(all.value?.csv.split("\r\n")[0]).toContain("Website;Kunde;Seite;");
    });

    it("the Free plan exports too", async () => {
        const owner = await signIn("it-csv-free@example.com", "Csv Free");
        const organizationId = await createOrganization(owner, "Csv Einzel");
        const runId = await seededRun(owner, organizationId, "free");

        expect((await rpc(owner, "runs:exportCsv", { runId }, organizationId)).ok).toBe(true);
        expect((await rpc(owner, "findings:exportAcross", { locale: "de" }, organizationId)).ok).toBe(true);
    });
});
