import { describe, expect, it } from "vitest";

import { MAX_GIVEN_PAGES, MAX_TABS } from "@/lib/site-check/a11y/types";
import { BATCH_TABS } from "../../lunora/lib/a11y-rotation";
import { MAX_BATCH_ADDRESSES } from "../../lunora/lib/engine";

/** The engine refuses a batch larger than its own limits; the service sends batches of its own. The two must agree (the engine's side: `src/lib/site-check/a11y/limits.test.ts`). */
describe("the batches the service sends to the engine", () => {
    it("hold as many addresses as the engine takes", () => {
        expect(MAX_BATCH_ADDRESSES).toBe(MAX_GIVEN_PAGES);
    });

    it("ask for as many pages side by side as the engine allows", () => {
        expect(BATCH_TABS).toBe(MAX_TABS);
    });
});
