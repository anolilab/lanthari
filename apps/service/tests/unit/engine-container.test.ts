import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { engineDurable } from "../../lunora/containers";
import { ENGINE_INSTANCES } from "../../lunora/lib/engine-link";

/*
 * What the engine's durable-object-scheduled container is started with. The peer-address check is switched by `ENGINE_PEER_CHECK`
 * (`src/lib/site-check/capture/browser-session.ts`), and the container gets it from this definition: without it here a deployed engine can only run
 * in the default mode, and the owner has no way to switch it.
 */

describe("the durable engine container's environment", () => {
    it("passes ENGINE_PEER_CHECK=enforce, a mode the engine knows", () => {
        expect(["count", "enforce", "off"]).toContain(engineDurable.env?.ENGINE_PEER_CHECK);
        expect(engineDurable.env?.ENGINE_PEER_CHECK).toBe("enforce");
    });

    it("still forwards the signing secret as a Worker secret, not as a plain value", () => {
        expect(engineDurable.secrets).toContain("ENGINE_SECRET");
        expect(Object.keys(engineDurable.env ?? {})).not.toContain("ENGINE_SECRET");
    });
});

describe("the durable engine container's scheduling", () => {
    it("uses the Durable Object policy with a named Dockerfile image and the standard-4 default size", () => {
        expect(engineDurable.schedulingPolicy).toBe("durable_object");
        expect(engineDurable.name).toBe("lanthari-engine-durable");
        expect(engineDurable.image).toBe("engine");
        expect(engineDurable.images).toHaveProperty("engine");
        expect(engineDurable.instanceType).toBe("standard-4");
        expect(engineDurable.hardTimeout).toBe("2h");
        expect(engineDurable.sleepAfter).toBe("2m");
        expect(engineDurable.readyOn).toStrictEqual([{ path: "/health" }]);
        expect(engineDurable.defaultPort).toBe(8080);
        expect(engineDurable.enableInternet).toBe(true);
    });

    it("has no maxInstances: the two named instances free and runs are the only ones the Worker addresses", () => {
        expect(engineDurable.maxInstances).toBeUndefined();
        expect(Object.keys(ENGINE_INSTANCES)).toEqual(["free", "runs"]);
    });

    it("is declared in wrangler with its own class, binding and migration, beside the old application for rollback", () => {
        const wrangler = readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8");
        const durable = /"scheduling_policy": "durable_object"[\s\S]*?\n        \}/.exec(wrangler)?.[0] ?? "";

        expect(durable).toContain('"scheduling_policy": "durable_object"');
        expect(durable).toContain('"name": "lanthari-engine-durable"');
        expect(durable).toContain('"dockerfile": "../../Dockerfile.engine"');
        expect(durable).not.toContain('"constraints"');
        expect(durable).not.toContain('"max_instances"');
        expect(wrangler).toContain('"name": "CONTAINER_ENGINE_DURABLE"');
        expect(wrangler).toMatch(/"new_sqlite_classes": \[\s*"EngineDurableContainer"\s*\],\s*"tag": "v6"/u);
        // The old default-scheduled application stays until the replacement has run in production and the rollback period is over.
        expect(wrangler).toContain('"class_name": "EngineContainer"');
        expect(wrangler).toContain('"name": "CONTAINER_ENGINE"');
    });
});
