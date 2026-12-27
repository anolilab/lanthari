import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { parseSync } from "vite";
import { describe, expect, it } from "vitest";

const SERVICE = fileURLToPath(new URL("../..", import.meta.url));
const SUFFIXES = ["", ".ts", ".tsx", "/index.ts"];

const fileOf = (base: string): string | undefined => {
    const withoutJs = base.replace(/\.js$/, "");

    return [base, withoutJs].flatMap((stem) => SUFFIXES.map((suffix) => `${stem}${suffix}`)).find((path) => /\.(?:ts|tsx)$/.test(path) && existsSync(path));
};

/** The files that `entry` loads at run time: the value imports and re-exports, followed through the `#lunora/*` and relative addresses. */
const loadedFiles = (entry: string): Set<string> => {
    const loaded = new Set<string>();
    const queue = [entry];

    while (queue.length > 0) {
        const file = queue.pop() as string;

        if (loaded.has(file)) {
            continue;
        }

        loaded.add(file);

        for (const statement of parseSync(file, readFileSync(file, "utf8")).program.body) {
            const declaration =
                statement.type === "ImportDeclaration" || statement.type === "ExportNamedDeclaration" || statement.type === "ExportAllDeclaration" ? statement : undefined;

            if (!declaration?.source) {
                continue;
            }

            const typeOnly =
                declaration.type === "ImportDeclaration"
                    ? declaration.importKind === "type" ||
                      (declaration.specifiers.length > 0 && declaration.specifiers.every((element) => element.type === "ImportSpecifier" && element.importKind === "type"))
                    : declaration.exportKind === "type";

            if (typeOnly) {
                continue;
            }

            const address = declaration.source.value;
            const base = address.startsWith("#lunora/")
                ? resolve(SERVICE, "lunora", address.slice("#lunora/".length))
                : address.startsWith(".")
                  ? resolve(dirname(file), address)
                  : undefined;
            const next = base === undefined ? undefined : fileOf(base);

            if (next === undefined && base !== undefined) {
                loaded.add(`${address} (unresolved from ${file})`);
            } else if (next !== undefined) {
                queue.push(next);
            }
        }
    }

    return loaded;
};

describe("the canary's imports", () => {
    it("load no file that `lunora codegen` writes, because the workflow runs the canary on a fresh checkout", () => {
        const files = [...loadedFiles(resolve(SERVICE, "scripts/canary.ts"))].map((file) => file.replace(SERVICE, ""));

        expect(files.filter((file) => file.includes("_generated"))).toStrictEqual([]);
        expect(files.filter((file) => file.includes("unresolved"))).toStrictEqual([]);
        expect(files).toContain("lunora/lib/engine.ts");
    });
});
