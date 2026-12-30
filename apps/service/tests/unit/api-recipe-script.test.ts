import { spawn } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach, describe, expect, it } from "vitest";

import { waitScript } from "../../src/lib/api-recipes";

/**
 * The script of the GitHub Actions job, run with bash against a stub of the API, once for each way it can end. The live run
 * (`tests/integration/api-live-target.test.ts`) covers a real check; these cover the refusals a live stack cannot be made to give on demand.
 */
interface Answer {
    body: unknown;
    status: number;
}

let server: Server | undefined;
/** How often the stub was asked to start a check. */
let starts = 0;
/** A `sleep` that returns at once, first on the script's PATH, so the waits of the job cost the test nothing. */
const noSleep = mkdtempSync(join(tmpdir(), "no-sleep-"));

writeFileSync(join(noSleep, "sleep"), "#!/bin/sh\nexit 0\n");
chmodSync(join(noSleep, "sleep"), 0o755);

afterEach(() => {
    server?.close();
    server = undefined;
    starts = 0;
});

afterAll(() => {
    rmSync(noSleep, { force: true, recursive: true });
});

/** Serves `start` for the POST that starts a check (a list is answered in turn, the last answer for good) and `run` for the GET that reads it; returns the base address. */
const stub = async (answers: { run?: Answer; start: Answer | Answer[] }): Promise<string> => {
    server = createServer((request, response) => {
        const startAnswers = [answers.start].flat();
        const answer = request.method === "POST" ? startAnswers[Math.min(starts++, startAnswers.length - 1)]! : (answers.run ?? { body: { error: { code: "not_found", message: "no run" } }, status: 404 });

        response.writeHead(answer.status, { "content-type": "application/json" });
        response.end(JSON.stringify(answer.body));
    });
    await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));

    return `http://127.0.0.1:${(server?.address() as AddressInfo).port}`;
};

const runScript = async (url: string): Promise<{ status: number | null; stdout: string }> =>
    new Promise((resolve) => {
        const child = spawn("bash", ["-c", waitScript()], { env: { ...process.env, LANTHARI_API_KEY: "lnth_test", LANTHARI_SITE_ID: "site_1", LANTHARI_URL: url, PATH: `${noSleep}:${process.env["PATH"] ?? ""}` } });
        let stdout = "";

        child.stdout.on("data", (chunk: Buffer) => {
            stdout += String(chunk);
        });
        child.on("close", (status) => {
            resolve({ status, stdout });
        });
    });

const refusal = (status: number, code: string, reason?: string): Answer => ({ body: { error: { code, message: "the reason", ...(reason === undefined ? {} : { reason }) } }, status });

const finished = (extra: Record<string, unknown>): Answer => ({ body: { baseline: false, new: { high: 0, low: 0, medium: 0, total: 0 }, state: "complete", ...extra }, status: 200 });

describe("the job's script", () => {
    it("passes with a note, and checks nothing, when the month's allowance is used up (402, reason allowance)", async () => {
        const result = await runScript(await stub({ start: refusal(402, "plan_limit", "allowance") }));

        expect(result.status).toBe(0);
        expect(result.stdout).toContain("aufgebraucht");
        expect(result.stdout).not.toMatch(/verbleibend|übrig|\d+ von \d+/);
    });

    it("fails on a 402 for a plan without the API (reason no_api)", async () => {
        const result = await runScript(await stub({ start: refusal(402, "plan_limit", "no_api") }));

        expect(result.status).toBe(1);
        expect(result.stdout).not.toContain("aufgebraucht");
    });

    it("waits for a check of the site that is already running (409) and starts its own, and passes when that one is clean", async () => {
        const running = refusal(409, "conflict");
        const result = await runScript(await stub({ run: finished({}), start: [running, running, { body: { runId: "run_1", state: "running" }, status: 202 }] }));

        expect(result.status).toBe(0);
        expect(starts).toBe(3);
        expect(result.stdout).toContain("läuft schon");
    });

    it("fails with its own message when the running check does not end within ten minutes (409 every time), after 30 tries", async () => {
        const result = await runScript(await stub({ start: refusal(409, "conflict") }));

        expect(result.status).toBe(1);
        expect(starts).toBe(30);
        expect(result.stdout).toContain("10 Minuten");
    });

    it("does not wait on the other refusals: one try, then fail", async () => {
        expect((await runScript(await stub({ start: refusal(422, "unprocessable") }))).status).toBe(1);
        expect(starts).toBe(1);
    });

    it("fails on a 402 that carries no reason", async () => {
        expect((await runScript(await stub({ start: refusal(402, "plan_limit") }))).status).toBe(1);
    });

    it.each([
        [401, "unauthorized"],
        [422, "unprocessable"],
        [429, "rate_limited"],
    ])("fails on a %i that starts no check", async (status, code) => {
        expect((await runScript(await stub({ start: refusal(status, code) }))).status).toBe(1);
    });

    it("fails on an answer that is not JSON", async () => {
        const result = await runScript(await stub({ start: { body: "<html>bad gateway</html>", status: 502 } }));

        expect(result.status).toBe(1);
    });

    it("passes on a finished check with nothing new, and on a baseline check", async () => {
        const start = { body: { runId: "run_1", state: "running" }, status: 202 };

        expect((await runScript(await stub({ run: finished({}), start }))).status).toBe(0);
        expect((await runScript(await stub({ run: finished({ baseline: true, new: { high: 3, low: 0, medium: 0, total: 3 } }), start }))).status).toBe(0);
    });

    it("fails on a new finding of high severity, and on a failed check", async () => {
        const start = { body: { runId: "run_1", state: "running" }, status: 202 };

        expect((await runScript(await stub({ run: finished({ new: { high: 1, low: 0, medium: 0, total: 1 } }), start }))).status).toBe(1);
        expect((await runScript(await stub({ run: finished({ state: "failed" }), start }))).status).toBe(1);
    });
});
