import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { engine } from "../../lunora/containers";
import { ENGINE_INSTANCES } from "../../lunora/lib/engine-link";

/*
 * What the engine container is started with. The peer-address check is switched by `ENGINE_PEER_CHECK` (`src/lib/site-check/capture/browser-session.ts`), and the container gets it
 * from this definition: without it here a deployed engine can only run in the default mode, and the owner has no way to switch it.
 */

describe("the engine container's environment", () => {
    it("passes ENGINE_PEER_CHECK=enforce, a mode the engine knows", () => {
        expect(["count", "enforce", "off"]).toContain(engine.env?.ENGINE_PEER_CHECK);
        expect(engine.env?.ENGINE_PEER_CHECK).toBe("enforce");
    });

    it("still forwards the signing secret as a Worker secret, not as a plain value", () => {
        expect(engine.secrets).toContain("ENGINE_SECRET");
        expect(Object.keys(engine.env ?? {})).not.toContain("ENGINE_SECRET");
    });
});

/*
 * The free check and the runs are two named instances of this one container (`lunora/lib/engine-link.ts`). The cap that lets both start is wrangler's `max_instances`, not the package's
 * `maxInstances` (which only sizes a pool): with 1 there, the second name finds no instance and every call to it fails, and nothing else would show it.
 */
describe("the engine container's instance cap", () => {
    it("allows one instance per kind of call, and wrangler's cap is the same number", () => {
        const wrangler = readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8");
        const [declared] = [...wrangler.matchAll(/^\s*"max_instances":\s*(\d+)/gmu)].map((match) => Number(match[1]));

        expect(engine.maxInstances).toBe(Object.keys(ENGINE_INSTANCES).length);
        expect(declared).toBe(engine.maxInstances);
    });
});
