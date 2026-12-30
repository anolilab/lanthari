import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

import * as z from "zod";

import { findLocalBrowser } from "@/lib/local-browser";

/**
 * Starts a local browser with a debugging port and prints the `BROWSER_WS_ENDPOINT` that points at it, so the code that
 * connects to a hosted browser can be tried on this machine: `pnpm -s browser:local`, then copy the line into `.env`.
 * The port listens on 127.0.0.1 only. The browser and its temporary profile are removed when the command ends.
 */

const START_TIMEOUT_MS = 15_000;
const POLL_MS = 250;

const versionSchema = z.object({ webSocketDebuggerUrl: z.string().trim() });

const endpointOf = async (port: number): Promise<string | undefined> => {
    try {
        const response = await fetch(`http://127.0.0.1:${String(port)}/json/version`);

        if (!response.ok) {
            return undefined;
        }

        const parsed = versionSchema.safeParse(await response.json());

        return parsed.success ? parsed.data.webSocketDebuggerUrl : undefined;
    } catch {
        return undefined;
    }
};

const waitForEndpoint = async (port: number): Promise<string | undefined> => {
    for (let waited = 0; waited < START_TIMEOUT_MS; waited += POLL_MS) {
        // eslint-disable-next-line no-await-in-loop -- one probe after the other until the browser answers
        const endpoint = await endpointOf(port);

        if (endpoint !== undefined) {
            return endpoint;
        }

        // eslint-disable-next-line no-await-in-loop -- the wait between two probes
        await sleep(POLL_MS);
    }

    return undefined;
};

/** Runs until the browser ends or the command is stopped. The exit code is 0, or 1 when the browser could not be started. */
const main = async (): Promise<number> => {
    const { values } = parseArgs({ options: { port: { default: "9222", type: "string" } } });
    const port = Number(values.port);
    const executable = findLocalBrowser();

    if (executable === undefined) {
        process.stderr.write("No browser found. Install Chrome or Chromium, or set CHROMIUM_PATH to a browser binary.\n");

        return 1;
    }

    if (!Number.isSafeInteger(port) || port < 1024 || port > 65_535) {
        process.stderr.write("The port must be a number from 1024 to 65535.\n");

        return 1;
    }

    const profile = await mkdtemp(join(tmpdir(), "site-check-browser-"));
    const browser = spawn(
        executable,
        [
            ...(executable.includes("chrome-headless-shell") ? [] : ["--headless=new"]),
            `--remote-debugging-port=${String(port)}`,
            "--remote-debugging-address=127.0.0.1",
            `--user-data-dir=${profile}`,
            "--no-first-run",
            "--no-default-browser-check",
            "about:blank",
        ],
        { stdio: "ignore" },
    );
    const ended = new Promise<void>((resolve) => {
        browser.on("exit", () => {
            resolve();
        });
    });

    for (const signal of ["SIGINT", "SIGTERM"] as const) {
        process.on(signal, () => {
            browser.kill();
        });
    }

    const endpoint = await waitForEndpoint(port);

    if (endpoint === undefined) {
        process.stderr.write("The browser did not start in time.\n");
        browser.kill();
        await ended;
        await rm(profile, { force: true, recursive: true });

        return 1;
    }

    process.stdout.write(`BROWSER_WS_ENDPOINT=${endpoint}\n`);
    process.stderr.write(`Browser: ${executable}\nPut the line above into .env for the checks that connect to a browser. Press Ctrl-C to stop it.\n`);

    await ended;
    await rm(profile, { force: true, recursive: true });

    return 0;
};

process.exitCode = await main();
