import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { findLocalBrowser } from "@/lib/local-browser";
import { createBrowserSource } from "@/lib/site-check/capture/browser-source";
import { captureState, STATE_BUDGET_MS } from "@/lib/site-check/capture/capture-state";
import { consentCaptureOf } from "@/lib/site-check/capture/state-result";
import type { ReferenceServer } from "@/lib/site-check/reference/server";
import { startReferenceServer } from "@/lib/site-check/reference/server";
import { VARIANTS } from "@/lib/site-check/reference/variants";
import askedAgainAfterReject from "@/lib/site-check/rules/consent/asked-again-after-reject";

/**
 * The reference suite gives a state 60 seconds; a deployment gives it `STATE_BUDGET_MS`. A page on a remote server takes seconds to
 * load, which one on this machine does not. This runs one late-banner site at the budget a deployment has, with a slow server,
 * and checks that a late-banner search that had no time left reads as "not tested" and not as clean.
 */

const chromiumPath = findLocalBrowser();
/** How long the start page takes to arrive, on each of the two loads. */
const SERVER_DELAY_MS = 5000;
const SITE = "very-late-banner-asks-again";
const SLOW_SITE = VARIANTS.find((variant) => variant.name === SITE);

const isLoopback = (hostname: string): boolean => hostname === "127.0.0.1" || hostname === "localhost" || hostname.endsWith(".localhost");

describe.skipIf(!chromiumPath)("a state at the budget a deployment gives it", () => {
    let server: ReferenceServer;

    beforeAll(async () => {
        if (SLOW_SITE === undefined) {
            throw new Error(`The reference site ${SITE} is gone.`);
        }

        server = await startReferenceServer([{ ...SLOW_SITE, delayMs: SERVER_DELAY_MS }]);
    });

    afterAll(async () => {
        await server.close();
    });

    it("does not read a skipped search for a banner that comes back as a clean result", async () => {
        const origin = `${server.origin}/${SITE}/`;
        // The browser is started before the clock starts, so a slow launch on a busy machine cannot end the state as `deadline`.
        const warm = await createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 }).open();
        const source = { open: async () => warm };
        const result = await captureState(origin, "reject", { allow: isLoopback, budgetMs: STATE_BUDGET_MS, refuseFrames: true, source });

        expect(result.capture.status).toBe("captured");

        const results = askedAgainAfterReject.evaluate(consentCaptureOf(origin, { reject: result }));

        expect(results.map((entry) => [entry.state, entry.values.reason])).toStrictEqual([["not-tested", "banner-wait-skipped"]]);
    }, 120_000);
});
