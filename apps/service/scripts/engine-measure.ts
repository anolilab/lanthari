/**
 * Measures where a check's time goes: runs the engine's check over one address a few times and prints the table the engine's own `diagnostics`
 * make (total, the four consent states, the accessibility scan, page speed, the steps after the browsers, the time left of the limit, the reasons).
 *
 *   ENGINE_URL=http://127.0.0.1:8090 pnpm engine:measure https://example.com [--runs 3] [--pause 10]
 *
 * `ENGINE_URL` must be set: there is no default engine, and the app's own development port is refused. The engine makes real requests to the address (a
 * check sends a site some 600), so name a site that is yours or whose owner agreed, and keep the pause between runs. Nothing is stored.
 */
import type { EngineInput, Fetch } from "../lunora/lib/engine";
import { callHttpEngine } from "../lunora/lib/engine";
import { engineSecret } from "./dev-vars";
import type { Measurement } from "./engine-measure-table";
import { engineUrlRefusal, measurementOf, tableOf } from "./engine-measure-table";

const MAX_RUNS = 10;

const valueAfter = (flag: string): string | undefined => {
    const at = process.argv.indexOf(flag);

    return at === -1 ? undefined : process.argv[at + 1];
};

const fail = (message: string): never => {
    console.error(message);

    return process.exit(1);
};

const engineUrl = process.env["ENGINE_URL"];
const refusal = engineUrlRefusal(engineUrl);

if (refusal !== undefined) {
    fail(refusal);
}

const origin = process.argv.slice(2).find((argument) => !argument.startsWith("--") && !/^\d+$/.test(argument));
const runs = Number(valueAfter("--runs") ?? 3);
const pauseSeconds = Number(valueAfter("--pause") ?? 10);

if (origin === undefined || !URL.canParse(origin)) {
    fail("Usage: ENGINE_URL=<engine> pnpm engine:measure <address> [--runs N] [--pause SECONDS]");
}

if (!Number.isInteger(runs) || runs < 1 || runs > MAX_RUNS || !Number.isFinite(pauseSeconds) || pauseSeconds < 0) {
    fail(`--runs is a whole number from 1 to ${String(MAX_RUNS)} and --pause is seconds, 0 or more.`);
}

/** The engine's answer carries `diagnostics`, which the service's client does not read: keep it from a copy of the response on its way past. */
let diagnostics: unknown;
const keepingDiagnostics: Fetch = async (url, init) => {
    const response = await fetch(url, init);

    diagnostics = await response
        .clone()
        .json()
        .then((body: unknown) => (typeof body === "object" && body !== null && "diagnostics" in body ? body.diagnostics : undefined))
        .catch(() => undefined);

    return response;
};

const input: EngineInput = { locale: "de", origin: origin as string, pinned: [] };
const measurements: Measurement[] = [];

for (let run = 1; run <= runs; run += 1) {
    diagnostics = undefined;

    // eslint-disable-next-line no-await-in-loop -- one check after the other: the runs are the measurement, and the site is not hit with them at once
    await callHttpEngine(keepingDiagnostics, engineUrl, input, engineSecret());

    const measurement = measurementOf(diagnostics);

    if (measurement === undefined) {
        fail("The engine's answer holds no diagnostics: it is an engine from before them. Start the current one (pnpm engine:start).");
    } else {
        measurements.push(measurement);
        console.log(`run ${String(run)} of ${String(runs)}: ${(measurement.totalMs / 1000).toFixed(1)} s`);
    }

    if (run < runs && pauseSeconds > 0) {
        // eslint-disable-next-line no-await-in-loop -- a pause between two checks of the same site
        await new Promise((resolve) => {
            setTimeout(resolve, pauseSeconds * 1000);
        });
    }
}

console.log(`\n${tableOf(measurements)}`);
