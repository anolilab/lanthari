import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as alerts from "../../lunora/alerts";
import * as inventory from "../../lunora/inventory";
import { readReport } from "../../lunora/lib/report";
import { workItem } from "../../lunora/mcp/views";
import * as privacy from "../../lunora/privacy";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { report } from "../support/report";

/*
 * A finding that names places only (an accessibility rule over several pages) is carried from an earlier check. It lists the
 * elements of the report that last saw it. When a later check scanned one of its pages and found it clean, the finding keeps only the pages that
 * were not scanned (`places`, see a11y-rotation.test.ts), so the elements it shows must be those pages' too: an element of a page that passes now
 * is stale.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const HOST = "kunde.example.de";
const url = (path: string): string => `https://${HOST}${path}`;
const START = url("/");
const page = (index: number): string => url(`/a/${String(index).padStart(2, "0")}`);
const RULE = "a11y-violation|image-alt";

/** The website as the fake engine knows it: its page list, and the pages the rule fails on. */
const world: { failing: string[]; listed: string[] } = { failing: [], listed: [] };
const tokens = new Map<string, string>();

const answerCheck = (body: { a11yPages?: { state: string; url: string }[] }) => {
    const scanned = [START, ...(body.a11yPages ?? []).filter((entry) => entry.state === "scanned").map((entry) => entry.url)];
    const places = world.failing.filter((address) => scanned.includes(address));
    const base = report({ findings: places.length === 0 ? [] : [{ observation: "Die Regel `image-alt` meldet Elemente.", ruleId: "a11y-violation", severity: "medium" }] });

    return {
        inventory: {
            attempted: [START],
            judged: [START],
            read: [START],
            a11yScanned: scanned,
            source: "sitemap",
            truncated: false,
            urls: world.listed.map((address) => {
                return { section: "/", url: address };
            }),
        },
        ms: 5,
        report: { ...base, findings: base.findings.map((finding) => ({ ...finding, anchor: RULE, locations: places.map((address) => ({ page: address, selector: `img[src="${address}"]` })), locationsTotal: places.length })) },
    };
};

const network = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target = new URL(String(input));

    if (target.hostname === "engine.test") {
        const body = JSON.parse(String(init?.body)) as { a11yPages?: { state: string; url: string }[]; pages?: string[] };

        if (target.pathname === "/accessibility") {
            const asked = body.pages ?? [];

            return Response.json({ attempted: asked, ms: 1, pages: asked.map((address) => ({ role: "rotation", state: "scanned", url: address })) });
        }

        return Response.json(answerCheck(body));
    }

    if (target.hostname === "cloudflare-dns.com") {
        return Response.json({ Status: 0 });
    }

    const token = tokens.get(target.hostname);

    return target.pathname === "/" && token ? new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head></html>`, { headers: { "content-type": "text/html" } }) : new Response("nope", { status: 404 });
}) as typeof fetch;

const harness = () =>
    lunoraTest(schema, {
        env: { ENGINE_URL: "http://engine.test" },
        fetch: network,
        functions: {
            "alerts:deliverData": alerts.deliverData,
            "inventory:record": inventory.record,
            "privacy:eraseOrganization": privacy.eraseOrganization,
            "runs:eraseSiteRuns": runs.eraseSiteRuns,
            "runs:execute": runs.execute,
            "runs:fail": runs.fail,
            "runs:finish": runs.finish,
            "runs:runTarget": runs.runTarget,
            "runs:scheduled": runs.scheduled,
            "sites:recordVerification": sites.recordVerification,
            "sites:reserveCheck": sites.reserveCheck,
            "sites:verificationTarget": sites.verificationTarget,
            "verification:recheck": verification.recheck,
        },
        shardKey: ORG,
    }).withIdentity(owner);

type Harness = ReturnType<typeof harness>;
let current: Harness | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T10:00:00Z"));
    tokens.clear();
    world.failing = [];
    world.listed = [START, ...Array.from({ length: 40 }, (_value, index) => page(index))];
});

afterEach(() => {
    current?.close();
    current = undefined;
    vi.useRealTimers();
});

const settle = async (t: Harness): Promise<void> => {
    for (let round = 0; round < 3; round += 1) {
        await t.scheduler.advance(1000);
    }
};

describe("a carried finding that names places", () => {
    it("lists the elements of the pages that were not scanned again, not those of a page the later check scanned and found clean", async () => {
        const t = (current = harness());

        await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "pro" }));

        const siteId = await t.mutation(sites.create, { address: HOST, cadence: "weekly", language: "de" });

        tokens.set(HOST, (await t.query(sites.get, { siteId })).site.verification.token);
        await t.action(verification.check, { siteId });
        await settle(t);

        const check = async () => {
            vi.setSystemTime(Date.now() + 3_600_000);
            await t.mutation(runs.start, { siteId });
            await settle(t);

            return (await t.query(runs.list, { siteId }))[0]!;
        };

        // The first check with a batch reads pages 0 to 29: the rule fails on page 5 (A) and page 25 (B).
        world.failing = [page(5), page(25)];

        const first = await check();

        expect(first.findings.find((finding) => finding.key === RULE)?.places).toStrictEqual([page(5), page(25)]);

        // The second check reads pages 30 to 39 and 0 to 19 (see a11y-rotation.test.ts): page 5 is scanned and clean, page 25 is not scanned.
        world.failing = [];

        const second = await check();
        const carried = second.findings.find((finding) => finding.key === RULE);

        expect(carried).toMatchObject({ lastSeenRunId: first._id, places: [page(25)] });

        const shown = await t.query(runs.get, { runId: second._id, withCarried: true });
        const finding = (JSON.parse(shown.report ?? "{}") as { findings: { anchor?: string; carried?: unknown; locations?: { page: string }[] }[] }).findings.find((entry) => entry.anchor === RULE && entry.carried !== undefined);

        expect(finding).toBeDefined();
        expect(finding?.locations?.map((location) => location.page)).toStrictEqual([page(25)]);
        expect(finding).toMatchObject({ locationsTotal: 1 });

        // The export, which the HTTP API, the MCP work order and the shared report read the same way, shows the same places.
        const exported = JSON.parse((await t.query(runs.exportReport, { runId: second._id })).json) as { findings: { anchor?: string; carried?: unknown; locations?: { page: string }[]; locationsTotal?: number }[] };
        const exportedFinding = exported.findings.find((entry) => entry.anchor === RULE && entry.carried !== undefined);

        expect(exportedFinding?.locations?.map((location) => location.page)).toStrictEqual([page(25)]);
        expect(exportedFinding?.locationsTotal).toBe(1);

        // And so does the MCP work order (`get_fix_plan`), built from the same report.
        const item = readReport(shown.report ?? "")?.findings.filter((entry) => entry.carried !== undefined).map((entry) => workItem(entry, "open"))[0];

        expect(item?.locations?.map((location) => location.page)).toStrictEqual([page(25)]);
        expect(item?.locationsTotal).toBe(1);
    });
});
