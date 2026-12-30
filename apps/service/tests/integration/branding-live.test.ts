import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { Session } from "./harness";
import { BASE, createOrganization, rpc, serverUp, signIn } from "./harness";

/* The agency's name and logo on a shared report (real dev worker). */

const up = await serverUp();
const recorded = readFileSync(new URL("../fixtures/reports/sample-de.json", import.meta.url), "utf8");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString("base64");

const seededRun = async (owner: Session, organizationId: string, plan: "agency" | "pro"): Promise<string> => {
    const seeded = await rpc(owner, "dev:seedDemo", { plan, sites: [{ address: "brand-demo.de", name: "Brand Demo", reports: [recorded], verified: true }] }, organizationId);

    expect(seeded.ok, seeded.message).toBe(true);

    const list = await rpc<{ sites: { site: { _id: string } }[] }>(owner, "sites:list", {}, organizationId);
    const runs = await rpc<{ _id: string }[]>(owner, "runs:list", { siteId: list.value?.sites[0]?.site._id ?? "" }, organizationId);

    return runs.value?.[0]?._id ?? "";
};

const sharedData = async (url: string): Promise<{ branding: { logo: string | null; name: string | null } | null; siteName: string }> => {
    const token = url.split("/").pop() ?? "";
    const response = await fetch(`${BASE}/shared-report/${token}`, { headers: { "x-share-token": token } });

    expect(response.status).toBe(200);

    return (await response.json()) as { branding: { logo: string | null; name: string | null } | null; siteName: string };
};

describe.skipIf(!up)("branded shared report (real dev worker)", () => {
    it("an Agency organisation's shared report carries its name and logo, and the page opens", async () => {
        const owner = await signIn("it-brand-owner@example.com", "Brand Owner");
        const organizationId = await createOrganization(owner, "Brand Agentur");
        const runId = await seededRun(owner, organizationId, "agency");

        expect(await rpc(owner, "branding:set", { logoBase64: PNG, reportName: "Studio Nord" }, organizationId)).toMatchObject({ ok: true });
        expect(await rpc(owner, "branding:get", {}, organizationId)).toMatchObject({ ok: true, value: { allowed: true, branding: { name: "Studio Nord" } } });

        const link = await rpc<{ url: string }>(owner, "sharing:share", { runId }, organizationId);

        expect(link.ok, link.message).toBe(true);

        const data = await sharedData(link.value?.url ?? "");

        expect(data.branding).toEqual({ logo: `data:image/png;base64,${PNG}`, name: "Studio Nord" });
        expect((await fetch(link.value?.url.replace(/^https?:\/\/[^/]+/, BASE) ?? "")).status).toBe(200);
    });

    it("refuses an SVG with a script, and a Pro organisation cannot set branding", async () => {
        const owner = await signIn("it-brand-pro@example.com", "Brand Pro");
        const organizationId = await createOrganization(owner, "Brand Einzel");

        await seededRun(owner, organizationId, "pro");
        expect(await rpc(owner, "branding:set", { reportName: "Studio Nord" }, organizationId)).toMatchObject({ code: "PLAN_LIMIT", ok: false });

        const agency = await signIn("it-brand-svg@example.com", "Brand Svg");
        const agencyOrganization = await createOrganization(agency, "Brand Svg Agentur");

        await seededRun(agency, agencyOrganization, "agency");

        const script = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString("base64");

        expect(await rpc(agency, "branding:set", { logoBase64: script }, agencyOrganization)).toMatchObject({ code: "VALIDATION_ERROR", ok: false });
    });
});
