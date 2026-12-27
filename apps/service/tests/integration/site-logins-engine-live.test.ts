import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { createOrganization, LIVE_TARGET, rpc, signIn, stackUp } from "./harness";

/*
 * A stored login through the real dev worker AND the real engine, on the live target (a site its owner controls, which has no login:
 * the fixtures with a login form are in `src/lib/site-check/login/logged-in.browser.test.ts`, because the engine's guard refuses a site on
 * this machine). With the login page on a page with no login form, the login step runs for real in a real browser and ends "nicht geprüft":
 * the result is a fixed code, the report words it, a run still finishes, and the password is nowhere in the worker's state, the stack log
 * or the engine's log.
 */

const up = await stackUp();
const CANARY = randomUUID();
const PASSWORD = `Pw-ENGINE-${CANARY}-ünï!`;
const USERNAME = `engine.${CANARY.slice(0, 8)}@${LIVE_TARGET}`;

const filesUnder = (directory: string): string[] => {
    try {
        return readdirSync(directory).flatMap((name) => {
            const path = join(directory, name);

            return statSync(path).isDirectory() ? filesUnder(path) : [path];
        });
    } catch {
        return [];
    }
};

const containing = (needle: string, files: string[]): string[] => files.filter((file) => readFileSync(file).includes(Buffer.from(needle)));

describe.skipIf(!up || LIVE_TARGET === "")("a login through the real worker and engine, on the live target", () => {
    it("tests the login and runs a check; both end 'nicht geprüft' with a fixed code, and the password is in no state and no log", async () => {
        const owner = await signIn("it-login-engine-owner@example.com", "Login Engine Owner");
        const organizationId = await createOrganization(owner, "Login Engine Agentur");
        const seeded = await rpc(owner, "dev:seedDemo", { plan: "agency", sites: [{ address: LIVE_TARGET, name: "Live target", reports: [], verified: true }] }, organizationId);

        expect(seeded.ok, seeded.message).toBe(true);

        const siteId = (await rpc<{ sites: { site: { _id: string } }[] }>(owner, "sites:list", {}, organizationId)).value?.sites[0]?.site._id ?? "";
        const saved = await rpc(
            owner,
            "site_logins:set",
            { assuranceGiven: true, loginUrl: `https://${LIVE_TARGET}/`, password: PASSWORD, paths: ["/"], siteId, successCheck: { kind: "url-prefix", value: "/konto" }, username: USERNAME },
            organizationId,
        );

        expect(saved.ok, saved.message).toBe(true);

        // The button: the login alone, in a real browser, on a page with no login form.
        const tested = await rpc<{ result: string }>(owner, "site_logins:test", { siteId }, organizationId);

        expect(tested.ok, tested.message).toBe(true);
        expect(tested.value?.result).toBe("form-not-found");

        const feed = await rpc<{ action: string; meta: Record<string, unknown> }[]>(owner, "activity:forSite", { siteId }, organizationId);

        expect(feed.value?.find((entry) => entry.action === "login.tested")?.meta).toEqual({ result: "form-not-found" });

        // A check: the login step runs inside it, and the report says why the area behind the login was not read.
        expect((await rpc(owner, "runs:start", { siteId }, organizationId)).ok).toBe(true);

        let run: { _id: string; state: string } | undefined;

        for (let attempt = 0; attempt < 90 && (run === undefined || run.state === "running"); attempt += 1) {
            // eslint-disable-next-line no-await-in-loop -- polling
            await new Promise((resolve) => setTimeout(resolve, 2000));
            // eslint-disable-next-line no-await-in-loop -- polling
            run = (await rpc<{ _id: string; state: string }[]>(owner, "runs:list", { siteId }, organizationId)).value?.[0];
        }

        expect(run?.state).toMatch(/^(complete|partial)$/);

        const stored = await rpc<{ report: string }>(owner, "runs:get", { runId: run?._id, withCarried: true }, organizationId);
        const parsed = JSON.parse(stored.value?.report ?? "{}") as { notTested: { reasonCode: string | null; ruleId: string }[] };

        expect(parsed.notTested.find((entry) => entry.ruleId === "a11y-logged-in-not-checked")?.reasonCode).toBe("login-form-not-found");
        const shown = await rpc<{ login: { lastResult: string; pausedAt: number | null } }>(owner, "site_logins:get", { siteId }, organizationId);

        expect(shown.value?.login.lastResult).toBe("form-not-found");
        // The test and the check each failed on a page with no form: two failed logins in a row pause the step, and the feed says so.
        expect(shown.value?.login.pausedAt).not.toBeNull();
        expect((await rpc<{ action: string }[]>(owner, "activity:forSite", { siteId }, organizationId)).value?.some((entry) => entry.action === "login.paused")).toBe(true);

        // Nothing holds the password: not the worker's state, not the stack's log, not the engine's.
        const logs = [process.env["STACK_LOG"], process.env["ENGINE_LOG"]].filter((path): path is string => path !== undefined);
        const files = [...filesUnder(join(process.cwd(), ".wrangler", "state")), ...logs];

        expect(containing(CANARY, files)).toEqual([]);
        expect(JSON.stringify([stored, feed])).not.toContain(CANARY);
    }, 300_000);
});
