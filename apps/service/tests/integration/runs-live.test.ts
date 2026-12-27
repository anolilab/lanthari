import { describe, expect, it } from "vitest";

import { callHttpEngine } from "../../lunora/lib/engine";
import { settleRun, storedFindings } from "../../lunora/lib/findings";
import { createOrganization, ENGINE_SECRET, LIVE_TARGET, rpc, signIn, stackUp } from "./harness";

const up = await stackUp();

/** The page speed findings depend on how busy the machine is, so two checks of the same page may disagree on them. */
const withoutSpeed = (anchors: readonly string[] | undefined): string[] => (anchors ?? []).filter((anchor) => !anchor.startsWith("performance-"));
const ENGINE_URL = process.env["ENGINE_URL"] ?? "http://127.0.0.1:8090";

describe.skipIf(!up || LIVE_TARGET === "")("a run end to end: dev server → scheduler → real engine → stored run", () => {
    it("check now stores a run with counts, a diff against the first run and a readable report; a second check diffs to nothing", async () => {
        const owner = await signIn("it-live-owner@example.com", "Live Owner");
        const organizationId = await createOrganization(owner, "Live Agentur");
        const seeded = await rpc(owner, "dev:seedDemo", { sites: [{ address: LIVE_TARGET, name: "Live target", reports: [], verified: true }] }, organizationId);

        expect(seeded.ok, seeded.message).toBe(true);

        const list = await rpc<{ sites: { site: { _id: string } }[] }>(owner, "sites:list", {}, organizationId);
        const siteId = list.value?.sites[0]?.site._id as string;

        const waitForRun = async (count: number) => {
            for (let attempt = 0; attempt < 120; attempt += 1) {
                const runs = await rpc<{ _id: string; diff?: { new: string[]; unchanged: number }; state: string }[]>(owner, "runs:list", { siteId }, organizationId);
                const done = runs.value?.filter((run) => run.state !== "running") ?? [];

                if (done.length >= count) {
                    return runs.value as NonNullable<typeof runs.value>;
                }

                await new Promise((resolve) => setTimeout(resolve, 2000));
            }

            throw new Error("run did not finish");
        };

        expect((await rpc(owner, "runs:start", { siteId }, organizationId)).ok).toBe(true);

        const [first] = await waitForRun(1);

        expect(first?.state).toMatch(/^(complete|partial)$/);
        expect(first?.diff?.new.length).toBeGreaterThan(0);

        const stored = await rpc<{ report: string }>(owner, "runs:get", { runId: first?._id }, organizationId);

        expect(JSON.parse(stored.value?.report ?? "{}")).toMatchObject({ schemaVersion: 1 });

        expect((await rpc(owner, "runs:start", { siteId }, organizationId)).ok).toBe(true);

        const [second] = await waitForRun(2);

        // The second check reads other pages of the site too (the Agency plan reads up to 150, the site has more): findings on pages read for the first time are news, nothing is fixed.
        expect(withoutSpeed(second?.diff?.fixed)).toStrictEqual([]);
        expect(second?.diff?.unchanged).toBeGreaterThan(0);
    }, 540_000);
});

describe.skipIf(!up || LIVE_TARGET === "")("the real engine behind the port, on the live target", () => {
    it("the engine answers in the shape the run stores, and two identical runs diff to nothing", async () => {
        const input = { budget: 20, locale: "de" as const, origin: `https://${LIVE_TARGET}`, pinned: [], rotation: [] };
        const first = await callHttpEngine(fetch, ENGINE_URL, input, ENGINE_SECRET);
        const second = await callHttpEngine(fetch, ENGINE_URL, input, ENGINE_SECRET);
        const a = storedFindings(first.report);
        const b = storedFindings(second.report);

        expect(first.report.rulesVersion).toBeGreaterThan(0);
        expect(a.length).toBeGreaterThan(0);
        const diff = settleRun({ at: 0, findings: a, rulesVersion: first.report.rulesVersion, runId: "" }, { findings: b, rulesVersion: second.report.rulesVersion }, { judged: new Set(second.inventory?.judged ?? []) }).diff;

        expect(diff.rulesChanged).toBe(false);
        expect([withoutSpeed(diff.fixed), withoutSpeed(diff.new)]).toStrictEqual([[], []]);
    }, 120_000);
});

describe.skipIf(!up || LIVE_TARGET === "")("rotating through a real site, on the Free plan's twenty pages", () => {
    it("reads more of the site with each check, stores its page list, and does not call a page it did not read again fixed or new", async () => {
        const owner = await signIn("it-rotation-owner@example.com", "Rotation Owner");
        const organizationId = await createOrganization(owner, "Rotation Agentur");
        const seeded = await rpc(owner, "dev:seedDemo", { plan: "free", sites: [{ address: LIVE_TARGET, name: "Rotation target", reports: [], verified: true }] }, organizationId);

        expect(seeded.ok, seeded.message).toBe(true);

        const list = await rpc<{ sites: { site: { _id: string } }[] }>(owner, "sites:list", {}, organizationId);
        const siteId = list.value?.sites[0]?.site._id as string;
        const finished: { diff?: { carried?: number; fixed: string[]; new: string[]; rulesChanged: boolean }; pages?: { known: number; read: number } }[] = [];
        const checkedRecently: number[] = [];

        for (let round = 0; round < 3; round += 1) {
            expect((await rpc(owner, "runs:start", { siteId }, organizationId)).ok).toBe(true);

            for (let attempt = 0; attempt < 90; attempt += 1) {
                const runs = await rpc<typeof finished & { state: string }[]>(owner, "runs:list", { siteId }, organizationId);
                const done = (runs.value ?? []).filter((run) => run.state !== "running");

                if (done.length > round) {
                    finished.unshift(done[0] as (typeof finished)[number]);

                    break;
                }

                await new Promise((resolve) => setTimeout(resolve, 2000));
            }

            const summary = await rpc<{ checkedRecently: number; known: number }>(owner, "inventory:summary", { siteId }, organizationId);

            checkedRecently.push(summary.value?.checkedRecently ?? 0);
            expect(summary.value?.known).toBeGreaterThan(20);
        }

        // The pages read in all grow with every check: the second and the third took pages the ones before had not.
        expect(checkedRecently[0]).toBeGreaterThan(0);
        expect(checkedRecently[1]).toBeGreaterThan(checkedRecently[0] ?? 0);
        expect(checkedRecently[2]).toBeGreaterThan(checkedRecently[1] ?? 0);
        expect(finished).toHaveLength(3);
        // Each check reads the pages every check reads and up to 20 more.
        expect(finished.every((run) => (run.pages?.read ?? 0) > 20 && (run.pages?.read ?? 0) <= 150)).toBe(true);
        // Nothing about a page that a check did not read is called fixed, however different the pages two checks read.
        expect(withoutSpeed(finished[0]?.diff?.fixed)).toStrictEqual([]);
        expect(withoutSpeed(finished[1]?.diff?.fixed)).toStrictEqual([]);
        expect(finished[0]?.diff?.rulesChanged).toBe(false);
    }, 600_000);
});
