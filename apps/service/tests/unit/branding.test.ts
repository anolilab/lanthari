import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { lunoraTest } from "@lunora/testing";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";

import * as activity from "../../lunora/activity";
import * as branding from "../../lunora/branding";
import { MAX_LOGO_BYTES, readLogo } from "../../lunora/lib/logo";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import { ReportBrand } from "../../src/components/report/report-brand";
import { report } from "../support/report";

/** The agency's name and logo on reports: who gets it, what is accepted, and that the logo is only ever an image. */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const admin = { ...owner, orgRole: "admin", userId: "u4" };
const member = { ...owner, orgRole: "member", userId: "u2" };
const viewer = { ...owner, orgRole: "viewer", userId: "u3" };

const b64 = (bytes: number[] | string): string => Buffer.from(typeof bytes === "string" ? bytes : Uint8Array.from(bytes)).toString("base64");
/** The eight bytes every PNG starts with, then filler. */
const PNG = b64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const SVG = b64('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>');

const harness = () => lunoraTest(schema, { shardKey: ORG }).withIdentity(owner);

let current: ReturnType<typeof harness> | undefined;

afterEach(() => {
    current?.close();
    current = undefined;
});

const withPlan = async (plan: string) => {
    const t = (current = harness());

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan }));

    return t;
};

describe("logo bytes", () => {
    it("takes a PNG, a JPEG, a WebP and an SVG by their bytes, and builds the data URL itself", () => {
        const jpeg = b64([0xff, 0xd8, 0xff, 0xe0, 0, 1]);
        const webp = b64([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);

        expect(readLogo(PNG)).toEqual({ dataUrl: `data:image/png;base64,${PNG}`, ok: true, type: "image/png" });
        expect(readLogo(jpeg)).toMatchObject({ ok: true, type: "image/jpeg" });
        expect(readLogo(webp)).toMatchObject({ ok: true, type: "image/webp" });
        expect(readLogo(SVG)).toMatchObject({ dataUrl: `data:image/svg+xml;base64,${SVG}`, ok: true, type: "image/svg+xml" });
    });

    it("takes an SVG with a DOCTYPE, and refuses one whose DOCTYPE declares entities", () => {
        const plain = '<?xml version="1.0"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>';
        const entities = '<!DOCTYPE svg [<!ENTITY x "y">]><svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>';

        expect(readLogo(b64(plain))).toMatchObject({ ok: true, type: "image/svg+xml" });
        expect(readLogo(b64(entities))).toMatchObject({ ok: false });
    });

    it("refuses text that only claims to be an image, and anything that is not base64", () => {
        expect(readLogo(b64("GIF89a not really"))).toEqual({ ok: false, problem: "not_an_image" });
        expect(readLogo(b64("<html><svg></svg></html>"))).toEqual({ ok: false, problem: "not_an_image" });
        expect(readLogo("not base64 !!")).toEqual({ ok: false, problem: "not_an_image" });
        expect(readLogo("")).toEqual({ ok: false, problem: "empty" });
    });

    it("refuses an SVG with a script, an event handler, a javascript: link, a foreign object or an external reference", () => {
        const bad = [
            '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
            '<svg xmlns="http://www.w3.org/2000/svg"><SCRIPT>alert(1)</SCRIPT></svg>',
            '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>',
            '<svg xmlns="http://www.w3.org/2000/svg"><rect ONCLICK = "x"/></svg>',
            '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><rect/></a></svg>',
            '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div/></foreignObject></svg>',
            '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><image href="https://evil.example/x.png"/></svg>',
        ];

        for (const source of bad) {
            expect(readLogo(b64(source)), source).toEqual({ ok: false, problem: "unsafe_svg" });
        }
    });

    it("refuses a file over 64 KB", () => {
        const big = b64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array.from({ length: MAX_LOGO_BYTES }, () => 0)]);

        expect(readLogo(big)).toEqual({ ok: false, problem: "too_large" });
    });
});

describe("who gets the branding", () => {
    it("an Agency organisation can set it and reads it back; a Pro organisation cannot, and has none", async () => {
        const agency = await withPlan("agency");

        await agency.mutation(branding.set, { logoBase64: SVG, reportName: "  Studio   Nord " });

        expect(await agency.query(branding.get, {})).toEqual({ allowed: true, branding: { logo: `data:image/svg+xml;base64,${SVG}`, name: "Studio Nord" } });
        agency.close();

        const pro = await withPlan("pro");

        await expect(pro.mutation(branding.set, { reportName: "Studio Nord" })).rejects.toMatchObject({ code: "PLAN_LIMIT" });
        expect(await pro.query(branding.get, {})).toEqual({ allowed: false, branding: null });
    });

    it("a downgrade hides what was set, and an upgrade brings it back", async () => {
        const t = await withPlan("agency");

        await t.mutation(branding.set, { reportName: "Studio Nord" });
        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 2, organizationId: ORG, plan: "pro" }));
        expect(await t.query(branding.get, {})).toEqual({ allowed: false, branding: null });
        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 3, organizationId: ORG, plan: "agency" }));
        expect(await t.query(branding.get, {})).toMatchObject({ branding: { name: "Studio Nord" } });
    });

    it("only owners and admins write; every role reads", async () => {
        const t = await withPlan("agency");

        await t.withIdentity(admin).mutation(branding.set, { reportName: "Studio Nord" });
        await expect(t.withIdentity(member).mutation(branding.set, { reportName: "x" })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.withIdentity(viewer).mutation(branding.set, { reportName: "x" })).rejects.toMatchObject({ code: "FORBIDDEN" });
        expect(await t.withIdentity(viewer).query(branding.get, {})).toMatchObject({ branding: { name: "Studio Nord" } });
    });

    it("refuses an SVG with a script and a name that is too long, and keeps what was stored", async () => {
        const t = await withPlan("agency");

        await t.mutation(branding.set, { reportName: "Studio Nord" });
        await expect(t.mutation(branding.set, { logoBase64: b64('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>') })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        await expect(t.mutation(branding.set, { reportName: "x".repeat(81) })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
        expect(await t.query(branding.get, {})).toEqual({ allowed: true, branding: { logo: null, name: "Studio Nord" } });
    });

    it("clears the logo and the name with null", async () => {
        const t = await withPlan("agency");

        await t.mutation(branding.set, { logoBase64: PNG, reportName: "Studio Nord" });
        await t.mutation(branding.set, { logoBase64: null });
        expect(await t.query(branding.get, {})).toMatchObject({ branding: { logo: null, name: "Studio Nord" } });
        await t.mutation(branding.set, { reportName: null });
        expect(await t.query(branding.get, {})).toEqual({ allowed: true, branding: null });
    });

    it("a stored logo that is not the data URL the server writes never leaves it", async () => {
        const t = await withPlan("agency");

        await t.run(async (ctx) => {
            const row = await ctx.db.query("org_settings").withIndex("byOrg", (q) => q.eq("organizationId", ORG)).first();

            await ctx.db.patch("org_settings", row!._id, { logo: "javascript:alert(1)", reportName: "Studio Nord" });
        });
        expect(await t.query(branding.get, {})).toMatchObject({ branding: { logo: null, name: "Studio Nord" } });
    });
});

describe("the shared page", () => {
    const shared = (runId: string) => ({ activeOrganizationId: ORG, orgRole: "share", userId: `share:${runId}` });

    const withRun = async (plan: string) => {
        const t = await withPlan(plan);
        const runId = await t.run(async (ctx) => {
            const siteId = await ctx.db.insert("sites", {
                address: "https://kunde.example.de",
                cadence: "weekly",
                createdAt: 1,
                createdBy: "u1",
                host: "kunde.example.de",
                language: "de",
                minAlertSeverity: "low",
                name: "Kunde",
                organizationId: ORG,
                paused: false,
                recipients: [],
                verification: { state: "verified", token: "t" },
            });
            const id = await ctx.db.insert("runs", { findings: [], organizationId: ORG, siteId, siteVerified: true, startedAt: 1, state: "complete", trigger: "manual" });

            await ctx.db.insert("run_reports", { createdAt: 1, json: JSON.stringify(report()), organizationId: ORG, runId: id, siteId });

            return id;
        });

        return { runId: String(runId), t };
    };

    it("carries the agency's name and logo for an Agency organisation, and nothing for a Pro one", async () => {
        const { runId, t } = await withRun("agency");

        await t.mutation(branding.set, { logoBase64: PNG, reportName: "Studio Nord" });
        expect(await t.withIdentity(shared(runId)).query(runs.sharedReport, {})).toMatchObject({ branding: { logo: `data:image/png;base64,${PNG}`, name: "Studio Nord" }, siteName: "Kunde" });
    });

    it("a Pro organisation's shared report is not served at all, so it can carry no branding", async () => {
        const { runId, t } = await withRun("pro");

        expect(await t.withIdentity(shared(runId)).query(runs.sharedReport, {})).toBeNull();
    });
});

describe("activity", () => {
    it("records who changed it and which fields, never the logo, and shows it to owners and admins only", async () => {
        const t = await withPlan("agency");

        await t.withIdentity(admin).mutation(branding.set, { logoBase64: PNG, reportName: "Studio Nord" });

        const entries = (await t.query(activity.forOrganization, {})).entries.filter((entry) => entry.action === "report.branding_changed");

        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({ actorId: "u4", meta: { fields: ["name", "logo"] } });
        expect(JSON.stringify(entries[0])).not.toContain(PNG);
        expect((await t.withIdentity(member).query(activity.forOrganization, {})).entries.some((entry) => entry.action === "report.branding_changed")).toBe(false);
    });
});

describe("rendering the logo", () => {
    const render = (logo: string | null, name: string | null = null) => renderToStaticMarkup(createElement(ReportBrand, { branding: { logo, name }, logoAlt: "Logo" }));

    it("renders it only as the src of an <img>, never as markup", () => {
        const markup = render(`data:image/svg+xml;base64,${SVG}`, "Studio Nord");

        expect(markup).toContain(`<img alt="" class=`);
        expect(markup).toContain(`src="data:image/svg+xml;base64,${SVG}"`);
        expect(markup).toContain("Studio Nord");
        expect(markup).not.toContain("<svg");
        expect(markup).not.toContain("<script");
    });

    it("renders nothing for a logo that is not the data URL the server writes", () => {
        for (const logo of ['javascript:alert(1)', 'https://evil.example/x.png', 'data:text/html;base64,PHNjcmlwdD4=', 'data:image/png;base64,"><script>x</script>']) {
            expect(render(logo), logo).toBe("");
            expect(render(logo, "Studio Nord"), logo).not.toContain("<img");
        }
    });

    it("renders no branding at all without it", () => {
        expect(renderToStaticMarkup(createElement(ReportBrand, { branding: null, logoAlt: "Logo" }))).toBe("");
        expect(render(null, null)).toBe("");
    });

    it("no report component injects markup into the page", () => {
        const dir = join(__dirname, "../../src/components/report");

        for (const file of readdirSync(dir)) {
            expect(readFileSync(join(dir, file), "utf8"), file).not.toContain("dangerouslySetInnerHTML");
        }
    });
});
