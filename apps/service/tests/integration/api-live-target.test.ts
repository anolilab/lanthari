import { spawn } from "node:child_process";

import { describe, expect, it } from "vitest";

import { waitScript } from "../../src/lib/api-recipes";
import type { Session } from "./harness";
import { BASE, createOrganization, LIVE_TARGET, rpc, serverUp, signIn } from "./harness";

/**
 * The deploy recipe against a real check: the script of the GitHub Actions job runs as a job would run it, through the API, and the
 * real engine checks `ENGINE_LIVE_TARGET` (a site its owner controls), as the other live run tests do. The offline run leaves this
 * file out (`scripts/e2e.ts`).
 */
const up = await serverUp();

const makeKey = async (owner: Session, organizationId: string, scope: "read" | "run"): Promise<{ id: string; key: string }> => {
    const created = await rpc<{ id: string; key: string }>(owner, "api_keys:create", { days: 0, name: "CI", scope }, organizationId);

    expect(created.ok, created.message).toBe(true);

    return created.value as { id: string; key: string };
};

describe.skipIf(!up || LIVE_TARGET === "")("the deploy recipe against the live target", () => {
    it("starts a real check through the API, waits for it, and the GitHub Actions script ends as the result says", async () => {
        const owner = await signIn("it-api-live@example.com", "Api Live");
        const organizationId = await createOrganization(owner, "Api Live Agentur");
        const seeded = await rpc(owner, "dev:seedDemo", { sites: [{ address: LIVE_TARGET, name: "Live target", reports: [], verified: true }] }, organizationId);

        expect(seeded.ok, seeded.message).toBe(true);

        const listed = await rpc<{ sites: { site: { _id: string } }[] }>(owner, "sites:list", {}, organizationId);
        const siteId = listed.value?.sites[0]?.site._id as string;
        const { key } = await makeKey(owner, organizationId, "run");

        // The script of the recipe, as a job would run it: its exit status is the verdict.
        const result = await new Promise<{ status: number | null; stderr: string; stdout: string }>((resolve) => {
            const child = spawn("bash", ["-c", waitScript()], { env: { ...process.env, LANTHARI_API_KEY: key, LANTHARI_SITE_ID: siteId, LANTHARI_URL: BASE } });
            let stdout = "";
            let stderr = "";

            child.stdout.on("data", (chunk: Buffer) => {
                stdout += String(chunk);
            });
            child.stderr.on("data", (chunk: Buffer) => {
                stderr += String(chunk);
            });
            child.on("close", (status) => {
                resolve({ status, stderr, stdout });
            });
        });
        const parsed = JSON.parse(/\{[\s\S]*?\n\}/.exec(result.stdout)?.[0] ?? "{}") as { baseline?: boolean; new?: { high: number }; state?: string };

        expect(parsed.state, result.stderr + result.stdout).toMatch(/^(complete|partial|failed)$/);

        // The first check of a site is a baseline: the job passes on it, and fails only when the check failed. (After a first check, it fails exactly when a new high finding is counted.)
        expect(parsed.baseline, result.stdout).toBe(true);
        expect(result.status).toBe(parsed.state === "failed" ? 1 : 0);

        // The check started through the API is in the feed as started by a key, with no person's name and no key id.
        const feed = await rpc<{ entries: { action: string; actorId: string; meta: Record<string, unknown> }[] }>(owner, "activity:forOrganization", {}, organizationId);
        const started = feed.value?.entries.find((entry) => entry.action === "run.started");

        expect(started?.meta).toStrictEqual({ via: "api" });
        expect(JSON.stringify(feed.value)).not.toContain(key);

        // A second start while nothing runs is accepted; the same key may not start a check of a site that is not the organisation's.
        const other = await fetch(`${BASE}/api/v1/sites/not-a-site-of-ours/runs`, { headers: { authorization: `Bearer ${key}` }, method: "POST" });

        expect([404, 400]).toContain(other.status);
    }, 300_000);
});
