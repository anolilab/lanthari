import { afterAll, beforeAll, describe, it } from "vitest";

import { findLocalBrowser } from "@/lib/local-browser";
import { endsWithinLimit, FIXTURE_SITES } from "@/lib/site-check/reference/fixture-sites";
import type { FullCheck } from "@/lib/site-check/reference/full-check";
import { runFullCheck } from "@/lib/site-check/reference/full-check";
import type { RootSite } from "@/lib/site-check/reference/root-site";
import { startRootSite } from "@/lib/site-check/reference/root-site";

/**
 * Runs the full check, browsers included, against each site of `fixture-sites.ts` (slow, hanging, looping, rate limiting, challenging) and holds the report
 * to what is right for it. Every site must end inside `CHECK_LIMIT_MS`. A check that the engine does not meet is listed as `unmet`: it is expected to fail,
 * so the test goes red the day the engine meets it. Skipped when no browser is found, unless `REFERENCE_REQUIRE_BROWSER=1`. Each check takes up to two minutes.
 */

const chromiumPath = findLocalBrowser();

describe.skipIf(!chromiumPath)("the time and deadline paths of a full check", () => {
    describe.each(FIXTURE_SITES)("$name", (site) => {
        let outcome: FullCheck;
        let server: RootSite;

        beforeAll(async () => {
            server = await startRootSite(site.handler);
            outcome = await runFullCheck(server.origin, { budget: site.sample, policy: server.policy, requests: server.requests });
        }, 300_000);

        afterAll(async () => {
            await server.close();
        });

        it("ends inside the limit the service gives the engine", () => {
            endsWithinLimit(outcome);
        });

        for (const check of site.checks) {
            const run = check.unmet === undefined ? it : it.fails;

            run(check.unmet === undefined ? check.name : `${check.name} (unmet: ${check.unmet})`, () => {
                check.run(outcome);
            });
        }
    });
});
