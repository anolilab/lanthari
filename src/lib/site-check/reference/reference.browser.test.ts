import { writeFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { findLocalBrowser } from "@/lib/local-browser";
import { createBrowserSource } from "@/lib/site-check/capture/browser-source";
import type { Outcome } from "@/lib/site-check/reference/run";
import { runVariant } from "@/lib/site-check/reference/run";
import type { ReferenceServer } from "@/lib/site-check/reference/server";
import { startReferenceServer } from "@/lib/site-check/reference/server";
import { VARIANTS } from "@/lib/site-check/reference/variants";
import type { Finding } from "@/lib/site-check/types";

/**
 * Runs every reference site through four real captures and every consent rule, and compares the result with the one that
 * is right for it. Skipped when no browser is found, unless `REFERENCE_REQUIRE_BROWSER=1` (the workflow sets it): then a
 * missing browser fails the run, so it cannot pass having run nothing. `REFERENCE_DUMP=<file>` writes what each variant
 * produced, to settle an expectation by reading it.
 */

const chromiumPath = findLocalBrowser();
const dumpTo = process.env["REFERENCE_DUMP"];
const dump: Record<string, { findings: Array<Pick<Finding, "ruleId" | "state" | "values">>; results: Outcome["results"] }> = {};

it.runIf(process.env["REFERENCE_REQUIRE_BROWSER"] === "1")("has a browser to run on", () => {
    expect(chromiumPath).toBeDefined();
});

describe.skipIf(!chromiumPath)("the reference sites", () => {
    let server: ReferenceServer;

    beforeAll(async () => {
        server = await startReferenceServer(VARIANTS);
    });

    afterAll(async () => {
        await server.close();

        if (dumpTo !== undefined) {
            writeFileSync(dumpTo, `${JSON.stringify(dump, null, 2)}\n`);
        }
    });

    describe.each(VARIANTS)("$name", (variant) => {
        const check = async (): Promise<void> => {
            const source = createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 });
            const outcome = await runVariant(`${server.origin}/${variant.name}/`, source);

            dump[variant.name] = {
                findings: outcome.findings.map(({ ruleId, state, values }) => {
                    return { ruleId, state, values };
                }),
                results: outcome.results,
            };
            expect(outcome.results).toStrictEqual(variant.expect.disputed?.today ?? variant.expect.results);
            variant.expect.assertValues?.(outcome.findings);
        };

        it(variant.expect.disputed === undefined ? variant.description : `${variant.description} (disputed: ${variant.expect.disputed.note})`, check, 240_000);
    });
});
