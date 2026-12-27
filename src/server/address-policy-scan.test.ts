import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * The hosted engine and the service must never let a private address through. They use the default policy, which is the same as none: the only way
 * to a policy that lets an address through is `addressPolicyOf`, so no source file of the engine's server or of the service may call it. A local
 * entry that is not part of either may.
 */
const here = (path: string): string => fileURLToPath(new URL(path, import.meta.url));
const ROOTS = ["../server", "../../apps/service/lunora", "../../apps/service/src", "../../apps/service/scripts"];
const SKIPPED_FOLDERS = /^(?:node_modules|_generated|dist|\.output)$/u;
const SOURCE = /\.[cm]?[jt]sx?$/u;
const TEST_OR_DECLARATION = /\.(?:test|d)\.[cm]?[jt]sx?$/u;
const CONSTRUCTION = /\baddressPolicyOf\b/u;

const sourcesUnder = (path: string): string[] => {
    if (!statSync(path).isDirectory()) {
        return SOURCE.test(path) && !TEST_OR_DECLARATION.test(path) ? [path] : [];
    }

    return readdirSync(path).flatMap((entry) => (SKIPPED_FOLDERS.test(entry) ? [] : sourcesUnder(`${path}/${entry}`)));
};

describe("the address policy", () => {
    const files = ROOTS.flatMap((root) => sourcesUnder(here(root)));

    it("looks at the engine's server and the service", () => {
        expect(files.some((file) => file.endsWith("src/server/engine-server.ts"))).toBe(true);
        expect(files.some((file) => file.endsWith("apps/service/lunora/runs.ts"))).toBe(true);
    });

    it("is built by no source of the engine's server or of the service", () => {
        expect(files.filter((file) => CONSTRUCTION.test(readFileSync(file, "utf8")))).toStrictEqual([]);
    });

    it("recognises a construction when there is one", () => {
        expect(CONSTRUCTION.test('const policy = addressPolicyOf(["localhost:3000"]);')).toBe(true);
        expect(CONSTRUCTION.test('import { addressPolicyOf as make } from "@/lib/public-url/url";')).toBe(true);
        expect(CONSTRUCTION.test("policy: NO_ADDRESS_POLICY")).toBe(false);
    });
});
