import { describe, expect, it, vi } from "vitest";

import { api } from "../../lunora/_generated/api";
import { reportEvidence } from "../../lunora/lib/evidence-route";
import type { ShotsBucket } from "../../lunora/lib/shots";

const ORG = "org_1";
const PREFIX = `${ORG}/run_1/evidence/`;
const REPORT = JSON.stringify({ counts: { high: 0, low: 0, medium: 0 }, findings: [], locale: "de", notTested: [], pagesChecked: 1, rulesAsOf: "2026-12-28", rulesVersion: 60, scannedOn: "2026-12-29", schemaVersion: 1, site: "example.test" });

const bucketOf = () => {
    const get = vi.fn(async () => ({ body: new Blob([new TextEncoder().encode('{"log":{"entries":[]}}\n')]).stream() }));
    const list = vi.fn(async () => ({ objects: [{ key: `${PREFIX}har-none.har` }], truncated: false }));
    const bucket = { delete: vi.fn(), get, list, put: vi.fn() } as unknown as ShotsBucket;

    return { bucket, get, list };
};

const ctxOf = (identity: Record<string, unknown> | null = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" }, answer: () => unknown = () => ({ filename: "example.test-2026-12-29.json", json: REPORT })) => {
    const queries: { args: Record<string, unknown>; reference: unknown }[] = [];
    const ctx = {
        auth: { getIdentity: async () => identity, userId: identity === null ? null : "u1" },
        forShard: () => ({
            runQuery: async (reference: unknown, args: Record<string, unknown>) => {
                queries.push({ args, reference });

                return answer();
            },
        }),
    } as never;

    return { ctx, queries };
};

describe("the evidence package route", () => {
    it("answers 401 without a session and asks neither the shard nor the bucket", async () => {
        const { bucket, list } = bucketOf();
        const { ctx, queries } = ctxOf(null);
        const response = await reportEvidence(ctx, new Request("https://app.example/report-evidence/run_1"), async () => bucket);

        expect(response.status).toBe(401);
        expect(queries).toHaveLength(0);
        expect(list).not.toHaveBeenCalled();
    });

    it.each([
        ["FORBIDDEN", 403, "forbidden"],
        ["NOT_FOUND", 404, "not_found"],
        ["PLAN_LIMIT", 402, "plan_limit"],
    ])("maps %s to %i and does not read the bucket", async (code, status, error) => {
        const { bucket, list } = bucketOf();
        const { ctx } = ctxOf({ activeOrganizationId: ORG, orgRole: "owner", userId: "u1" }, () => {
            throw Object.assign(new Error(code), { code });
        });
        const response = await reportEvidence(ctx, new Request("https://app.example/report-evidence/run_1"), async () => bucket);

        expect(response.status).toBe(status);
        expect(response.headers.get("cache-control")).toBe("no-store");
        expect(await response.json()).toStrictEqual({ error });
        expect(list).not.toHaveBeenCalled();
    });

    it("reads the run through the export query and answers a ZIP with the stored evidence under the run's prefix", async () => {
        const { bucket, get, list } = bucketOf();
        const { ctx, queries } = ctxOf();
        const response = await reportEvidence(ctx, new Request("https://app.example/report-evidence/run_1"), async () => bucket);
        const bytes = new Uint8Array(await response.arrayBuffer());

        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toBe("application/zip");
        expect(response.headers.get("content-disposition")).toContain('filename="example.test-2026-12-29-evidence.zip"');
        expect([...bytes.slice(0, 4)]).toStrictEqual([0x50, 0x4b, 0x03, 0x04]);
        expect(list).toHaveBeenCalledWith({ limit: 100, prefix: PREFIX });
        expect(get).toHaveBeenCalledWith(`${PREFIX}har-none.har`);
        expect(queries[0]?.reference).toBe(api.runs.exportReport);
    });
});
