import { describe, expect, it } from "vitest";

import { MAX_BATCH_PAGES, MAX_SHOT_BYTES, MAX_SHOTS_PER_SCAN } from "@/lib/site-check/a11y/types";
import { MAX_SHOT_BYTES as SERVICE_MAX_SHOT_BYTES, MAX_SHOTS_PER_RUN } from "../../../../apps/service/lunora/lib/shot-image";
import { PLANS } from "../../../../apps/service/lunora/plans";

/**
 * The service keeps its own copy of each limit the engine enforces: the two must say the same, or one side refuses what the other sends. The batch
 * size and the number of tabs are held equal in the service's tests (`apps/service/tests/unit/engine-limits.test.ts`): the modules that name them
 * reach the Worker's runtime, which the engine's type check does not know.
 */
describe("the limits of the accessibility scan, in the engine and in the service", () => {
    it("takes the pages of batches of the largest plan's rotation, and no fewer", () => {
        expect(Math.max(...PLANS.map((plan) => plan.limits.a11yPages))).toBe(MAX_BATCH_PAGES);
    });

    it("takes as many pictures, of as many bytes, as the service stores", () => {
        expect(MAX_SHOTS_PER_RUN).toBe(MAX_SHOTS_PER_SCAN);
        expect(SERVICE_MAX_SHOT_BYTES).toBe(MAX_SHOT_BYTES);
    });
});
