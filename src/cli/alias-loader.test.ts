import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { describe, expect, it } from "vitest";

const run = promisify(execFile);
const root = fileURLToPath(new URL("../../", import.meta.url));

describe("the command-line loader", () => {
    it("loads the cookie data, which is a JSON file behind the `@/` alias", async () => {
        const directory = await mkdtemp(join(tmpdir(), "alias-loader-"));
        const script = join(directory, "probe.mjs");

        try {
            await writeFile(script, `import { classifyCookie } from "@/lib/site-check/vendors/cookies";\nconsole.log(classifyCookie("_ga")?.category);\n`);

            // The same flags as `pnpm rule-counts`.
            const { stdout } = await run(process.execPath, ["--import", "./src/cli/register.mjs", script], { cwd: root });

            expect(stdout.trim()).toBe("Analytics");
        } finally {
            await rm(directory, { force: true, recursive: true });
        }
    }, 30_000);
});
