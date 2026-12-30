/**
 * The local stack in one command: `pnpm service:dev`.
 *
 * Starts the check engine (`pnpm engine:dev` at the repo root) and the app's dev server, prefixes their output, waits until
 * both answer, and prints where to go. An engine already answering on its port is used as it is. Ctrl-C stops both; when
 * either one ends, the other is stopped too and the exit code is the one that ended first. The engine restarts itself when its
 * code changes; a change to `.dev.vars` needs a restart of this command, and it says so. The engine gets `ENGINE_SECRET` from
 * `.dev.vars`; an engine that was already running keeps the secret it started with.
 */
import type { ChildProcess } from "node:child_process";
import { spawn } from "node:child_process";
import { existsSync, watch } from "node:fs";
import { createInterface } from "node:readline";

import { devVar } from "./dev-vars";

const ENGINE_URL = process.env["ENGINE_URL"] ?? "http://127.0.0.1:8090";
const READY_TIMEOUT_MS = 120_000;
const VITE_LOCAL = /Local:\s+(http:\/\/\S+?)\/?\s*$/;

const isUp = async (url: string): Promise<boolean> => {
    try {
        const response = await fetch(url, { signal: AbortSignal.timeout(2000) });

        return response.status < 500;
    } catch {
        return false;
    }
};

const waitFor = async (url: string): Promise<boolean> => {
    const deadline = Date.now() + READY_TIMEOUT_MS;

    while (Date.now() < deadline) {
        if (await isUp(url)) {
            return true;
        }

        await new Promise((resolve) => {
            setTimeout(resolve, 500);
        });
    }

    return false;
};

const children: ChildProcess[] = [];

/**
 * Stops a child with everything it started. Each child runs in a process group of its own (`detached`), because a signal to
 * `pnpm` alone does not reach the server it runs, which then keeps its port.
 */
const killGroup = (child: ChildProcess): void => {
    if (child.exitCode !== null || child.pid === undefined) {
        return;
    }

    try {
        process.kill(-child.pid, "SIGTERM");
    } catch {
        child.kill("SIGTERM");
    }
};
let stopping = false;
let onStopped: () => void = () => {};
/** Settles when the stack is stopping, so nothing waits on a server that will not come up. */
const stopped = new Promise<undefined>((resolve) => {
    onStopped = () => {
        resolve(undefined);
    };
});

const stopAll = (code: number): void => {
    if (stopping) {
        return;
    }

    stopping = true;
    process.exitCode = code;
    onStopped();

    for (const child of children) {
        killGroup(child);
    }
};

/** How often a process that ended on its own starts again, within `RESTART_WINDOW_MS`, before the stack gives up. */
const RESTARTS = 5;
const RESTART_WINDOW_MS = 10 * 60_000;
const restarts = new Map<string, number[]>();

/** Whether `name` may start again, counting this restart. */
const mayRestart = (name: string): boolean => {
    const now = Date.now();
    const recent = (restarts.get(name) ?? []).filter((at) => now - at < RESTART_WINDOW_MS);

    restarts.set(name, [...recent, now]);

    return recent.length < RESTARTS;
};

/** A process that ran this long before it ended was up, not failing to start: worth starting again. */
const UP_FOR_MS = 15_000;

/**
 * Runs a command with its output prefixed, and hands each line to `onLine`. With `restart`, a process that ends without
 * this script stopping it, after it had been up, starts again (a few times) instead of taking the whole stack down with
 * it; one that fails right at the start still stops the stack, so a broken config does not loop.
 */
const run = (name: string, command: string, args: string[], cwd: string, onLine: (line: string) => void = () => {}, restart = false, extraEnv: NodeJS.ProcessEnv = {}): void => {
    const startedAt = Date.now();
    const child = spawn(command, args, { cwd, detached: true, env: { ...process.env, FORCE_COLOR: "1", ...extraEnv }, stdio: ["ignore", "pipe", "pipe"] });

    children.push(child);

    for (const stream of [child.stdout, child.stderr]) {
        createInterface({ input: stream }).on("line", (line) => {
            process.stdout.write(`[${name}] ${line}\n`);
            onLine(line);
        });
    }

    child.on("exit", (code, signal) => {
        children.splice(children.indexOf(child), 1);

        if (!stopping && restart && Date.now() - startedAt > UP_FOR_MS && mayRestart(name)) {
            process.stdout.write(`[${name}] ended (${signal ?? String(code)}) without being stopped here; starting it again.\n`);
            run(name, command, args, cwd, onLine, restart, extraEnv);

            return;
        }

        if (!stopping) {
            process.stdout.write(`[${name}] stopped (${signal ?? String(code)}); stopping the rest.\n`);
        }

        stopAll(code ?? 1);
    });
};

const devVars = new URL("../.dev.vars", import.meta.url);

if (!existsSync(devVars)) {
    process.stderr.write("No .dev.vars yet: run `pnpm service:setup` first.\n");
    process.exit(1);
}

// The worker reads `.dev.vars` once, at start: say so when it changes instead of leaving the old values in silence.
watch(devVars, { persistent: false }, () => {
    process.stdout.write("[dev] .dev.vars changed: stop with Ctrl-C and run `pnpm service:dev` again to load it.\n");
});

process.on("SIGINT", () => {
    stopAll(0);
});
process.on("SIGTERM", () => {
    stopAll(0);
});

const engineRunning = await isUp(`${ENGINE_URL}/health`);

if (engineRunning) {
    process.stdout.write(`[dev] engine already answering at ${ENGINE_URL}; using it.\n`);
} else {
    // The engine answers only requests the service signed: it gets the secret the service reads from the same file, and no other process does.
    const secret = devVar("ENGINE_SECRET");
    const previous = devVar("ENGINE_SECRET_PREVIOUS");

    run("engine", "pnpm", ["run", "engine:dev"], new URL("../../..", import.meta.url).pathname, undefined, false, {
        ENGINE_SECRET: secret ?? "",
        ENGINE_SECRET_PREVIOUS: previous ?? "",
    });
}

const appUrl = new Promise<string>((resolve) => {
    // Vite itself, not through `pnpm exec`: pnpm starts it in a process group of its own, which a stop or a restart would miss.
    run("app", new URL("../node_modules/.bin/vite", import.meta.url).pathname, [], new URL("..", import.meta.url).pathname, (line) => {
        // Vite prints the URL with colour codes around the port.
        const match = VITE_LOCAL.exec(line.replaceAll(/\u001B\[[0-9;]*m/g, ""));

        if (match?.[1] !== undefined) {
            resolve(match[1]);
        }
    }, true);
});

const url = await Promise.race([appUrl, stopped]);
const [engineReady, appReady] =
    url === undefined ? [false, false] : await Promise.race([Promise.all([engineRunning || waitFor(`${ENGINE_URL}/health`), waitFor(url)]), stopped.then(() => [false, false])]);

if (url !== undefined && !stopping) {
    process.stdout.write(
        [
            "",
            `[dev] app      ${url}${appReady ? "" : "  (not answering yet)"}`,
            `[dev] studio   ${url}/__lunora  (mails sent locally show up in its Mail tab)`,
            `[dev] engine   ${ENGINE_URL}${engineReady ? "" : "  (not answering yet)"}`,
            "[dev] Ctrl-C stops both. Engine code reloads by itself; a .dev.vars change needs a restart.",
            "",
        ].join("\n"),
    );
}
