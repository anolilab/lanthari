import { lunoraTest } from "@lunora/testing";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import { report } from "../support/report";

/**
 * `runs.finish` takes what the accessibility batches of the check came to as one value (`a11y`). The three arrays an action that started before it
 * sends are still accepted for one release, and mean the same.
 */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const HOST = "kunde.example.de";
const page = (index: number): string => `https://${HOST}/a/${String(index)}`;

let current: ReturnType<typeof lunoraTest> | undefined;

afterEach(() => {
    current?.close();
    current = undefined;
    vi.useRealTimers();
});

/** What a check that scanned page 1, started page 2 and could not scan it, and got no answer for page 3 leaves in the rotation's record. */
const recordAfter = async (batches: Record<string, unknown>, listed: Record<string, unknown> = { a11yScanned: [page(1)] }) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T10:00:00Z"));

    const t = (current = lunoraTest(schema, { functions: { "runs:finish": runs.finish }, shardKey: ORG }).withIdentity(owner));

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "pro" }));

    const siteId = await t.mutation(sites.create, { address: HOST, cadence: "weekly", language: "de" });
    const runId = await t.run((ctx) =>
        ctx.db.insert("runs", { findings: [], organizationId: ORG, siteId, siteVerified: true, startedAt: Date.now(), state: "running", trigger: "schedule" }),
    );
    const pages = {
        attempted: [page(1)],
        judged: [page(1)],
        known: 3,
        read: [page(1)],
        source: "sitemap" as const,
        truncated: false,
        ...listed,
    };

    await t.run((ctx) => ctx.runMutation(runs.finish, { organizationId: ORG, pages, report: JSON.stringify(report()), runId, ...batches } as never));

    const rows = await t.run((ctx) => ctx.db.query("site_a11y_pages").collect());

    return rows
        .map((row) => ({ failures: row.failures, isSample: row.isSample, key: row.key, scanned: row.lastScannedAt > 0 }))
        .toSorted((a, b) => a.key.localeCompare(b.key));
};

describe("what the batches of a check came to, given to finish", () => {
    const attempted = [page(1), page(2)];
    const failed = [page(2)];
    const unanswered = [page(3)];

    it("moves the pages the batches started to the back of the rotation, scanned or not, and counts a failure for the one the page itself refused", async () => {
        const rows = await recordAfter({ a11y: { attempted, failed, unanswered } });

        expect(rows).toStrictEqual([
            { failures: 0, isSample: false, key: `${HOST}/a/1`, scanned: true },
            { failures: 1, isSample: false, key: `${HOST}/a/2`, scanned: false },
            { failures: 0, isSample: false, key: `${HOST}/a/3`, scanned: false },
        ]);
    });

    it("reads the three arrays of an older call the same way", async () => {
        const next = await recordAfter({ a11y: { attempted, failed, unanswered } });

        current?.close();

        expect(await recordAfter({ a11yAttempted: attempted, a11yFailed: failed, a11yUnanswered: unanswered })).toStrictEqual(next);
    });

    it("reads the scanned pages of a run stored with the key of ruleJudged as it reads the field of their own", async () => {
        const next = await recordAfter({ a11y: { attempted, failed, unanswered } });

        current?.close();

        expect(await recordAfter({ a11y: { attempted, failed, unanswered } }, { ruleJudged: { "a11y-scanned": [page(1)] } })).toStrictEqual(next);
    });

    it("leaves the record to the sample when the check read no batch", async () => {
        expect(await recordAfter({})).toStrictEqual([{ failures: 0, isSample: true, key: `${HOST}/a/1`, scanned: true }]);
    });
});
