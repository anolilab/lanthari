import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as alerts from "../../lunora/alerts";
import * as findings from "../../lunora/findings";
import { MAX_STATUS_BATCH } from "../../lunora/lib/finding-status";
import * as runs from "../../lunora/runs";
import schema from "../../lunora/schema";
import * as sites from "../../lunora/sites";
import * as verification from "../../lunora/verification";
import { report } from "../support/report";

/** Triage states: a person's decision, a later run's proof, and alerts that respect "ignored". */

const ORG = "org_1";
const owner = { activeOrganizationId: ORG, orgRole: "owner", userId: "u1" };
const viewer = { ...owner, orgRole: "viewer", userId: "u3" };
const HOST = "kunde.example.de";
const A = { observation: `Header fehlen auf \`https://${HOST}/\``, ruleId: "technical-security-headers-missing", severity: "high" };
const B = { observation: `Kein Titel auf \`https://${HOST}/b\``, ruleId: "consent-0", severity: "high" };
const KEY_A = `technical-security-headers-missing|https://${HOST}/`;
const KEY_B = `consent-0|https://${HOST}/b`;

const engine = { next: report() as unknown };
const tokens = new Map<string, string>();
const network = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));

    if (url.hostname === "engine.test") {
        return Response.json({ ms: 5, report: engine.next });
    }

    if (url.hostname === "cloudflare-dns.com") {
        return Response.json({ Status: 0 });
    }

    const token = tokens.get(url.hostname);

    return url.pathname === "/" && token
        ? new Response(`<html><head><meta name="lanthari-verify" content="${token}"></head></html>`, { headers: { "content-type": "text/html" } })
        : new Response("nope", { status: 404 });
}) as typeof fetch;

const harness = () =>
    lunoraTest(schema, {
        env: { ENGINE_URL: "http://engine.test" },
        fetch: network,
        functions: {
            "alerts:deliverData": alerts.deliverData,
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

let current: ReturnType<typeof harness> | undefined;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T10:00:00Z"));
    tokens.clear();
});

afterEach(() => {
    current?.close();
    current = undefined;
    vi.useRealTimers();
});

/** A Pro site, verified, whose first run (the baseline) shows `first`. */
const siteWith = async (first: Parameters<typeof report>[0]) => {
    const t = (current = harness());

    await t.run((ctx) => ctx.runMutation(sites.applyPlan, { asOf: 1, organizationId: ORG, plan: "pro" }));

    const siteId = await t.mutation(sites.create, { address: HOST, cadence: "weekly", language: "de" });

    tokens.set(HOST, (await t.query(sites.get, { siteId })).site.verification.token);
    engine.next = report(first);
    await t.action(verification.check, { siteId });
    await settle(t);

    return { siteId, t };
};

const settle = async (t: ReturnType<typeof harness>): Promise<void> => {
    for (let round = 0; round < 3; round += 1) {
        await t.scheduler.advance(1000);
    }
};

/** The next scheduled run, a week later, showing `next`. */
const nextRun = async (t: ReturnType<typeof harness>, next: Parameters<typeof report>[0]): Promise<void> => {
    engine.next = report(next);
    vi.setSystemTime(Date.now() + 8 * 24 * 3_600_000);
    await t.scheduler.advance(8 * 24 * 3_600_000);
    await settle(t);
};

const stateOf = async (t: ReturnType<typeof harness>, siteId: Awaited<ReturnType<typeof siteWith>>["siteId"], anchor: string) =>
    (await t.query(findings.list, { siteId })).find((row) => row.anchor === anchor);

describe("setting a status", () => {
    it("works on a finding of the latest run, and refuses an anchor it does not know", async () => {
        const { siteId, t } = await siteWith({ findings: [A] });

        await expect(t.mutation(findings.setStatus, { anchor: KEY_A, siteId, status: "ignored" })).resolves.toStrictEqual({ status: "ignored" });
        expect(await stateOf(t, siteId, KEY_A)).toMatchObject({ actorId: "u1", ruleId: A.ruleId, status: "ignored" });
        await expect(t.mutation(findings.setStatus, { anchor: "typo|x", siteId, status: "ignored" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    });

    it("sets one status on many findings in one call, as one status per finding would", async () => {
        const { siteId, t } = await siteWith({ findings: [A, B] });

        await expect(t.mutation(findings.setStatusMany, { items: [{ anchor: KEY_A, siteId }, { anchor: KEY_B, siteId }], status: "ignored" })).resolves.toStrictEqual({ changed: 2 });
        expect(await stateOf(t, siteId, KEY_A)).toMatchObject({ actorId: "u1", ruleId: A.ruleId, status: "ignored" });
        expect(await stateOf(t, siteId, KEY_B)).toMatchObject({ actorId: "u1", ruleId: B.ruleId, status: "ignored" });
        expect(await t.run((ctx) => ctx.db.query("saas_activity").collect()).then((rows) => rows.filter((row) => row.action === "finding.ignored"))).toHaveLength(2);
    });

    it("changes nothing when one finding of the batch is unknown, and refuses a viewer and a batch that is too long", async () => {
        const { siteId, t } = await siteWith({ findings: [A] });

        await expect(t.mutation(findings.setStatusMany, { items: [{ anchor: KEY_A, siteId }, { anchor: "typo|x", siteId }], status: "ignored" })).rejects.toMatchObject({ code: "NOT_FOUND" });
        expect(await stateOf(t, siteId, KEY_A)).toBeUndefined();
        await expect(t.withIdentity(viewer).mutation(findings.setStatusMany, { items: [{ anchor: KEY_A, siteId }], status: "fixed" })).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(t.mutation(findings.setStatusMany, { items: Array.from({ length: MAX_STATUS_BATCH + 1 }, () => ({ anchor: KEY_A, siteId })), status: "ignored" })).rejects.toMatchObject({ code: "VALIDATION_ERROR", message: expect.stringContaining("<= 25") });
    });

    it("lets a viewer read the states but not change them", async () => {
        const { siteId, t } = await siteWith({ findings: [A] });

        await expect(t.withIdentity(viewer).query(findings.list, { siteId })).resolves.toStrictEqual([]);
        await expect(t.withIdentity(viewer).mutation(findings.setStatus, { anchor: KEY_A, siteId, status: "fixed" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
});

describe("the list across websites", () => {
    it("lists the latest check's observations with their status, and only for this organisation", async () => {
        const { siteId, t } = await siteWith({ findings: [A, B] });

        await t.mutation(findings.setStatus, { anchor: KEY_B, siteId, status: "ignored" });

        const rows = await t.query(findings.across, {});

        expect(rows.map((row) => [row.anchor, row.status, row.siteId]).sort()).toStrictEqual(
            [
                [KEY_A, "open", String(siteId)],
                [KEY_B, "ignored", String(siteId)],
            ].sort(),
        );
        await expect(t.withIdentity({ activeOrganizationId: "org_2", orgRole: "owner", userId: "u9" }).query(findings.across, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("leaves out a site, and a status, that say they belong to another organisation, though they are stored on the caller's shard", async () => {
        const { siteId, t } = await siteWith({ findings: [A] });

        await t.mutation(findings.setStatus, { anchor: KEY_A, siteId, status: "ignored" });

        const state = (await t.run((ctx) => ctx.db.query("finding_states").collect()))[0]!;

        await t.run((ctx) => ctx.db.patch("finding_states", state._id, { organizationId: "org_2" }));
        expect((await t.query(findings.across, {})).map((row) => row.status)).toStrictEqual(["open"]);

        await t.run((ctx) => ctx.db.patch("sites", siteId, { organizationId: "org_2" }));
        await expect(t.query(findings.across, {})).resolves.toStrictEqual([]);
    });
});

describe("the bound on a site's states", () => {
    /** Fills the site with `count` rows of findings that are gone, in the given status. */
    const fill = async (t: ReturnType<typeof harness>, siteId: Awaited<ReturnType<typeof siteWith>>["siteId"], count: number, status: "fixed" | "ignored") => {
        await t.run(async (ctx) => {
            for (let index = 0; index < count; index += 1) {
                await ctx.db.insert("finding_states", {
                    actorId: "u1",
                    anchor: `old-rule|https://${HOST}/${String(index)}`,
                    createdAt: index,
                    organizationId: ORG,
                    ruleId: "old-rule",
                    siteId,
                    status,
                    updatedAt: index,
                    ...(status === "fixed" ? { verifiedAt: index } : {}),
                });
            }
        });
    };

    it("makes room by dropping the oldest proven fix that is gone, so every read sees all states", async () => {
        const { siteId, t } = await siteWith({ findings: [A] });

        await fill(t, siteId, 500, "fixed");
        await t.mutation(findings.setStatus, { anchor: KEY_A, siteId, status: "ignored" });

        const rows = await t.query(findings.list, { siteId });

        expect(rows).toHaveLength(500);
        expect(rows.some((row) => row.anchor === KEY_A)).toBe(true);
        expect(rows.some((row) => row.anchor === `old-rule|https://${HOST}/0`)).toBe(false);
    });

    it("refuses a new state when every row is still a person's decision", async () => {
        const { siteId, t } = await siteWith({ findings: [A] });

        await fill(t, siteId, 500, "ignored");
        await expect(t.mutation(findings.setStatus, { anchor: KEY_A, siteId, status: "ignored" })).rejects.toMatchObject({ code: "UNPROCESSABLE" });
    });
});

describe("a later run", () => {
    it("proves a fix: an open finding that is gone is fixed and verified, a person's fix gets verified", async () => {
        const { siteId, t } = await siteWith({ findings: [A, B] });

        await t.mutation(findings.setStatus, { anchor: KEY_A, siteId, status: "open" });
        await t.mutation(findings.setStatus, { anchor: KEY_B, siteId, status: "fixed" });
        expect((await stateOf(t, siteId, KEY_B))?.verifiedAt ?? undefined).toBeUndefined();

        await nextRun(t, { findings: [] });

        expect(await stateOf(t, siteId, KEY_A)).toMatchObject({ status: "fixed", verifiedAt: expect.any(Number) });
        expect(await stateOf(t, siteId, KEY_B)).toMatchObject({ status: "fixed", verifiedAt: expect.any(Number) });
    });

    it("never leaves a verified fix in the latest check: a finding that is found again is open, with no time of verification", async () => {
        const { siteId, t } = await siteWith({ findings: [A] });

        await t.mutation(findings.setStatus, { anchor: KEY_A, siteId, status: "open" });
        await nextRun(t, { findings: [] });
        expect(await stateOf(t, siteId, KEY_A)).toMatchObject({ status: "fixed", verifiedAt: expect.any(Number) });

        await nextRun(t, { findings: [A] });

        expect(await stateOf(t, siteId, KEY_A)).toMatchObject({ reopenedAt: expect.any(Number), status: "open" });
        expect((await stateOf(t, siteId, KEY_A))?.verifiedAt ?? undefined).toBeUndefined();
    });

    it("proves nothing when the finding's rule was not tested", async () => {
        const { siteId, t } = await siteWith({ findings: [B] });

        await t.mutation(findings.setStatus, { anchor: KEY_B, siteId, status: "open" });
        // `notTested: 1` is rule `consent-0`, the rule of finding B.
        await nextRun(t, { findings: [], notTested: 1 });

        expect(await stateOf(t, siteId, KEY_B)).toMatchObject({ status: "open" });
        expect((await stateOf(t, siteId, KEY_B))?.verifiedAt ?? undefined).toBeUndefined();
    });

    it("reopens a fix that did not hold, and leaves an ignored finding ignored", async () => {
        const { siteId, t } = await siteWith({ findings: [A, B] });

        await t.mutation(findings.setStatus, { anchor: KEY_A, siteId, status: "fixed" });
        await t.mutation(findings.setStatus, { anchor: KEY_B, siteId, status: "ignored" });
        await nextRun(t, { findings: [A, B] });

        expect((await t.query(runs.list, { siteId }))[0]?.state).toBe("complete");
        expect(await stateOf(t, siteId, KEY_A)).toMatchObject({ reopenedAt: expect.any(Number), status: "open" });
        expect(await stateOf(t, siteId, KEY_B)).toMatchObject({ status: "ignored" });
    });

    it("proves nothing when the same rule reports a new finding: the anchor may only have changed", async () => {
        const { siteId, t } = await siteWith({ findings: [A] });

        await t.mutation(findings.setStatus, { anchor: KEY_A, siteId, status: "open" });
        // Same rule, another page listed: A's anchor is gone, but the finding may be the same one under a new name.
        await nextRun(t, { findings: [{ ...A, observation: `Header fehlen auf \`https://${HOST}/\` und \`https://${HOST}/kontakt\`` }] });

        expect(await stateOf(t, siteId, KEY_A)).toMatchObject({ status: "open" });

        // The same finding again under its new anchor: still not proof, nobody has looked at the new one.
        await nextRun(t, { findings: [{ ...A, observation: `Header fehlen auf \`https://${HOST}/\` und \`https://${HOST}/kontakt\`` }] });

        expect(await stateOf(t, siteId, KEY_A)).toMatchObject({ status: "open" });

        // The rule reports nothing any more: now gone proves the fix.
        await nextRun(t, { findings: [] });

        expect(await stateOf(t, siteId, KEY_A)).toMatchObject({ status: "fixed", verifiedAt: expect.any(Number) });
    });
});

describe("alerts", () => {
    it("leave out a fresh finding the customer marked ignored", async () => {
        const { siteId, t } = await siteWith({ findings: [] });

        await nextRun(t, { findings: [A] });
        await t.mutation(findings.setStatus, { anchor: KEY_A, siteId, status: "false-positive" });

        const [run] = await t.query(runs.list, { siteId });
        const data = await t.run((ctx) => ctx.runQuery(alerts.deliverData, { organizationId: ORG, runId: run!._id }));

        expect(run?.diff?.new).toContain(KEY_A);
        expect(data?.findings.map((finding) => finding.key)).not.toContain(KEY_A);
    });
});
