/**
 * The whole integration suite against the local stack, nothing skipped: `pnpm service:test:e2e`.
 *
 * Uses a stack that already answers, or starts one (`scripts/dev.ts`) and stops it at the end. Writes `.dev.vars` first when
 * it is missing, seeds the demo data, then runs every file in `tests/integration`. Exits non-zero when a test fails OR is
 * skipped: a skipped test is a missing dependency (the stack, the admin token, the dev payment provider), not a pass.
 *
 * Offline by default: the live run tests, which make the engine check a real site, are left out and no public site is
 * checked. They run only when ENGINE_LIVE_TARGET names a site its owner controls:
 * `ENGINE_LIVE_TARGET=anolilab.com pnpm service:test:e2e`.
 */
import type { ChildProcess } from "node:child_process";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BASE = process.env["LANTHARI_URL"] ?? "http://localhost:5173";
const ENGINE_URL = process.env["ENGINE_URL"] ?? "http://127.0.0.1:8090";
const LIVE_FILES = ["tests/integration/alert-channels-target-live.test.ts", "tests/integration/api-live-target.test.ts", "tests/integration/change-alerts-live.test.ts", "tests/integration/result-mail-live.test.ts", "tests/integration/runs-live.test.ts", "tests/integration/scheduled-live.test.ts", "tests/integration/site-logins-engine-live.test.ts"];
/**
 * Files that need the stack set up another way, so they would only skip here: the referral ledger against the payment provider's own
 * webhook bodies needs `CREEM_WEBHOOK_SECRET` and no `PAYMENT_PROVIDER="dev"` in `.dev.vars`, which the dev payment provider tests
 * above exclude. Run it on its own: `pnpm exec vitest run --config vitest.integration.config.ts tests/integration/referral-creem-live.test.ts`.
 */
const OTHER_SETUP_FILES = ["tests/integration/referral-creem-live.test.ts"];
const READY_TIMEOUT_MS = 180_000;
const liveTarget = process.env["ENGINE_LIVE_TARGET"]?.trim() ?? "";
const offline = liveTarget === "";

const answers = async (url: string): Promise<boolean> => {
    try {
        return (await fetch(url, { signal: AbortSignal.timeout(2000) })).status < 500;
    } catch {
        return false;
    }
};

const stackAnswers = async (): Promise<boolean> => (await answers(`${BASE}/api/auth/ok`)) && (await answers(`${ENGINE_URL}/health`));

/** Node with the hook that resolves the sources' `~/` alias and missing extensions, as the scripts in `package.json` start it. */
const NODE_SCRIPT = ["--import", "./scripts/register.mjs"];

const run = (command: string, args: string[], env: NodeJS.ProcessEnv = process.env): number => spawnSync(command, args, { env, stdio: "inherit" }).status ?? 1;

const outputDir = mkdtempSync(join(tmpdir(), "service-e2e-"));
const stackLog = join(outputDir, "stack.log");
let stack: ChildProcess | undefined;

/** The end of the stack's own output, for a run that stops before the suite: without it a CI failure shows nothing. */
const printStackLog = (): void => {
    if (existsSync(stackLog)) {
        process.stderr.write(`[e2e] last lines of the stack's output:\n${readFileSync(stackLog, "utf8").split("\n").slice(-60).join("\n")}\n`);
    }
};

/** Stops the stack this run started: the signal goes to its process group, so `dev.ts` stops the engine and the app. */
const stop = (): void => {
    if (stack?.exitCode !== null || stack.pid === undefined) {
        return;
    }

    try {
        process.kill(-stack.pid, "SIGTERM");
    } catch {
        stack.kill("SIGTERM");
    }
};

process.on("SIGINT", () => {
    stop();
    process.exit(130);
});

if (!existsSync(".dev.vars") && run(process.execPath, [...NODE_SCRIPT, "scripts/setup.ts"]) !== 0) {
    process.exit(1);
}

if (await stackAnswers()) {
    process.stdout.write("[e2e] using the stack that is already running\n");
} else {
    process.stdout.write("[e2e] starting the stack\n");
    const log = openSync(stackLog, "a");

    stack = spawn(process.execPath, [...NODE_SCRIPT, "scripts/dev.ts"], { detached: true, stdio: ["ignore", log, log] });

    const deadline = Date.now() + READY_TIMEOUT_MS;

    while (!(await stackAnswers())) {
        if (Date.now() > deadline || stack.exitCode !== null) {
            process.stderr.write("[e2e] the stack did not come up\n");
            printStackLog();
            stop();
            process.exit(1);
        }

        await new Promise((resolve) => {
            setTimeout(resolve, 1000);
        });
    }
}

const results = join(outputDir, "results.json");
let code = run(process.execPath, [...NODE_SCRIPT, "scripts/seed.ts"]);

if (code === 0) {
    code = run(
        "pnpm",
        [
            "exec",
            "vitest",
            "run",
            "--config",
            "vitest.integration.config.ts",
            "--reporter=default",
            "--reporter=json",
            `--outputFile.json=${results}`,
            ...[...(offline ? LIVE_FILES : []), ...OTHER_SETUP_FILES].flatMap((file) => ["--exclude", file]),
        ],
        { ...process.env, ENGINE_LIVE_TARGET: liveTarget, ...(stack === undefined ? {} : { STACK_LOG: stackLog }) },
    );
}

stop();

if (code !== 0) {
    printStackLog();
}

if (existsSync(results)) {
    const summary = JSON.parse(readFileSync(results, "utf8")) as { numFailedTests: number; numPassedTests: number; numPendingTests: number; numTodoTests: number };
    const skipped = summary.numPendingTests + summary.numTodoTests;

    process.stdout.write(`[e2e] ${String(summary.numPassedTests)} passed, ${String(summary.numFailedTests)} failed, ${String(skipped)} skipped${offline ? " (offline: live run tests left out)" : ` (live target: ${liveTarget})`}\n`);

    if (skipped > 0) {
        process.stderr.write("[e2e] a skipped test means a missing dependency; it counts as a failure\n");
        code = code === 0 ? 1 : code;
    }
}

rmSync(outputDir, { force: true, recursive: true });
process.exit(code);
