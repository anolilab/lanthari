/**
 * Checks that `lunora/.lunora-schema.json` was committed with the schema change it belongs to.
 *
 * `lunora prepare` compares the schema with this file and moves the file on. If the committed file is behind, a fresh checkout
 * takes columns that are already deployed for new ones.
 *
 * node scripts/check-schema-baseline.mjs            fail when the file is behind; changes nothing
 * node scripts/check-schema-baseline.mjs --update   write the file
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const SERVICE = resolve(import.meta.dirname, "..");
const BASELINE = join(SERVICE, "lunora/.lunora-schema.json");
const CONFIG = join(SERVICE, "wrangler.jsonc");

const baseline = readFileSync(BASELINE, "utf8");
const config = readFileSync(CONFIG, "utf8");

// `prepare` stops at the placeholder id of `wrangler.jsonc` and writes the id it is given there. It never connects to the database.
const { status } = spawnSync("pnpm", ["exec", "lunora", "prepare", "--no-smoke-load"], {
    cwd: SERVICE,
    env: { ...process.env, LUNORA_D1_ID_DB: "11111111-2222-4333-8444-555555555555" },
    stdio: "inherit",
});

writeFileSync(CONFIG, config);

const isBehind = readFileSync(BASELINE, "utf8") !== baseline;

if (!process.argv.includes("--update")) {
    writeFileSync(BASELINE, baseline);

    if (isBehind) {
        console.error("\nlunora/schema.ts changed without its baseline. Run `pnpm --filter service run check:schema-baseline --update` and commit lunora/.lunora-schema.json.");
        process.exit(1);
    }
}

if (status !== 0) {
    console.error("\nlunora prepare failed, see above.");
    process.exit(status ?? 1);
}
