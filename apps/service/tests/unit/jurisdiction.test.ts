import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { createShardClient, declareAppJurisdiction } from "lunorash/runtime";
import { describe, expect, it } from "vitest";

import { DO_JURISDICTION } from "../../lunora/lib/jurisdiction";

/**
 * The Durable Objects are pinned in `lunora/schema.ts` (`.jurisdiction("eu")`), and a hand-written `createShardClient` call reaches the same objects
 * only when it goes through the pinned namespace: a Durable Object name maps to a different id in each jurisdiction, so a call that misses the pin talks
 * to an empty, un-pinned object while every call still succeeds. The client follows the app's declaration; these tests keep the schema, `DO_JURISDICTION`
 * (still passed to `getContainer`) and the calls from drifting apart, and observe the namespace a call reaches.
 */
const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

const files = (path: string): string[] =>
    statSync(path).isDirectory()
        ? readdirSync(path).flatMap((entry) => (/^(node_modules|_generated)$/u.test(entry) ? [] : files(`${path}/${entry}`)))
        : /\.[cm]?[jt]sx?$/u.test(path) && !/\.(?:test|d)\.[jt]sx?$/u.test(path)
          ? [path]
          : [];

describe("the Durable Object jurisdiction", () => {
    it("is the one the schema declares", () => {
        const schema = readFileSync(here("../../lunora/schema.ts"), "utf8");
        const declared = [...schema.matchAll(/^\s*\.jurisdiction\(\s*"([a-z]+)"/gmu)].map((match) => match[1]);

        expect(declared).toStrictEqual([DO_JURISDICTION]);
    });

    it("is the one the committed schema baseline records", () => {
        const baseline = JSON.parse(readFileSync(here("../../lunora/.lunora-schema.json"), "utf8")) as { jurisdiction?: string };

        expect(baseline.jurisdiction).toBe(DO_JURISDICTION);
    });

    it("is followed by a createShardClient call that names none: it reaches the pinned namespace, not the default one", async () => {
        // The generated worker calls `declareAppJurisdiction("eu")` when it loads (a process-wide declaration); a client built with no jurisdiction
        // reads it. A call that left it out would reach an empty, un-pinned object while every call still succeeded, so this observes WHICH
        // namespace the call goes through instead of trusting the declaration.
        const slot = Symbol.for("lunora:app-jurisdiction");
        const world = globalThis as Record<symbol, unknown>;
        const before = world[slot];
        const reached: string[] = [];
        const reply = async (): Promise<Response> => Response.json({ result: null });
        const pinned = { get: () => ({ fetch: reply }), idFromName: (name: string) => (reached.push(`pinned:${name}`), name) };
        const base = {
            get: () => ({ fetch: reply }),
            idFromName: (name: string) => (reached.push(`default:${name}`), name),
            jurisdiction: (jurisdiction: string) => (reached.push(`jurisdiction:${jurisdiction}`), pinned),
        };

        try {
            world[slot] = undefined;
            declareAppJurisdiction(DO_JURISDICTION);

            await createShardClient(base as never, { shardKey: "org_1" }).call("ping:one" as never, {});

            expect(reached).toStrictEqual([`jurisdiction:${DO_JURISDICTION}`, "pinned:org_1"]);
        } finally {
            world[slot] = before;
        }
    });

    it("would reach the default namespace without the declaration, which is what makes the observation above meaningful", async () => {
        const slot = Symbol.for("lunora:app-jurisdiction");
        const world = globalThis as Record<symbol, unknown>;
        const before = world[slot];
        const reached: string[] = [];
        const base = { get: () => ({ fetch: async () => Response.json({ result: null }) }), idFromName: (name: string) => (reached.push(`default:${name}`), name), jurisdiction: () => ({}) };

        try {
            world[slot] = undefined;

            await createShardClient(base as never, { shardKey: "org_1" }).call("ping:one" as never, {});

            expect(reached).toStrictEqual(["default:org_1"]);
        } finally {
            world[slot] = before;
        }
    });

    it("is named by no hand-written createShardClient call, so the declaration is the one place it is set", () => {
        const calls = [here("../../lunora"), here("../../src")]
            .flatMap((path) => files(path))
            .flatMap((file) => [...readFileSync(file, "utf8").matchAll(/\bcreateShardClient\(([^)]*)\)/gu)].map((match) => ({ args: match[1] ?? "", file })));

        expect(calls.length).toBeGreaterThan(0);
        expect(calls.filter(({ args }) => /jurisdiction/u.test(args)).map(({ args, file }) => `${file}: ${args}`)).toStrictEqual([]);
    });

    it("is passed by every hand-written getContainer call", () => {
        // `ctx.containers` follows the schema's jurisdiction by itself; `getContainer` takes it as an option, and without it names the engine's instance in the un-pinned namespace.
        const calls = [here("../../lunora"), here("../../src")]
            .flatMap((path) => files(path))
            .flatMap((file) => [...readFileSync(file, "utf8").matchAll(/\bgetContainer\(([^)]*)\)/gu)].map((match) => ({ args: match[1] ?? "", file })));

        expect(calls.length).toBeGreaterThan(0);
        expect(calls.filter(({ args }) => !args.includes("jurisdiction: DO_JURISDICTION")).map(({ args, file }) => `${file}: ${args}`)).toStrictEqual([]);
    });
});
