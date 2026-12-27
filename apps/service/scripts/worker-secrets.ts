/**
 * Sets the Worker secrets from the environment of the deploy workflow (`vis run deploy:secrets`).
 *
 *   pnpm exec vis run deploy:secrets       reads the names of `worker-secrets-plan.ts` from the environment, pushes what the plan says
 *   ... --check                            only prints the plan (names, never values) and exits 1 when a required name has no value
 *
 * It never puts a value on a command line or into its output: the values go to `wrangler secret bulk` through a file that only this
 * user can read, deleted at once. It does not run `lunora env push` (that uploads `.dev.vars`, development-only names included).
 */
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { planSecrets } from "./worker-secrets-plan";

const wrangler = (args: string[]): string => execFileSync("pnpm", ["exec", "wrangler", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/** The names the Worker holds now. A Worker that does not exist yet (its first deploy) holds none. */
const existingNames = (): Set<string> => {
    try {
        return new Set((JSON.parse(wrangler(["secret", "list", "--format", "json"])) as { name: string }[]).map((entry) => entry.name));
    } catch (error) {
        const output = `${(error as { stderr?: string }).stderr ?? ""}${(error as { stdout?: string }).stdout ?? ""}`;

        if (/\b10007\b|could not be found|not found/iu.test(output)) {
            return new Set();
        }

        throw new Error("could not list the secrets of the Worker (is CLOUDFLARE_API_TOKEN set, and does it allow Workers Scripts: Edit?)");
    }
};

const plan = planSecrets(process.env, existingNames());

for (const entry of plan.skipped) {
    console.log(`skip ${entry.name}: ${entry.reason === "already-set" ? "already set on the Worker (it cannot be redone)" : "no value given"}`);
}

if (plan.missing.length > 0) {
    console.error(`::error::No value for ${plan.missing.join(", ")}. Set them as secrets of the production GitHub environment.`);
    process.exit(1);
}

if (process.argv.includes("--check")) {
    console.log(`would set: ${Object.keys(plan.push).join(", ") || "nothing"}`);
    process.exit(0);
}

if (Object.keys(plan.push).length === 0) {
    console.log("No secret to set.");
    process.exit(0);
}

const directory = mkdtempSync(join(tmpdir(), "worker-secrets-"));
const file = join(directory, "secrets.json");

try {
    writeFileSync(file, JSON.stringify(plan.push), { mode: 0o600 });
    chmodSync(file, 0o600);
    wrangler(["secret", "bulk", file]);
    console.log(`set: ${Object.keys(plan.push).join(", ")}`);
} catch (error) {
    // Wrangler's own message names no value; the file's content is never printed.
    console.error(`::error::wrangler could not set the secrets. ${String((error as { stderr?: string }).stderr ?? "").trim()}`);
    process.exit(1);
} finally {
    rmSync(directory, { force: true, recursive: true });
}
