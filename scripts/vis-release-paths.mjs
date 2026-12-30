/**
 * Makes `vis release` 6.8.0 count the commits under `additionalPaths` (vis.config.ts). It assigns a commit to the package whose folder it touches and
 * nothing else, so a change of the engine (`src`, outside of every package) would never be released. The release job runs this on its own copy of vis;
 * a patch of pnpm would reach the engine's image, whose build has no `patches` folder. Delete it once vis reads `additionalPaths` there.
 */
import { readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const folder = join(import.meta.dirname, "../node_modules/@visulima/vis/dist/packem_shared");

const EDITS = [
    ['{join:F}=Y("node:path")', '{join:F,matchesGlob:matchesPath}=Y("node:path")'],
    [
        "if(e.startsWith(`${l}/`)||e===`${l}/package.json`)return t}",
        "if(e.startsWith(`${l}/`)||e===`${l}/package.json`)return t;for(const[l,t]of s.perPackageConfig)if(t.additionalPaths?.some(o=>matchesPath(e,o)))return l}",
    ],
];

const files = readdirSync(folder).filter(
    (name) => name.endsWith(".js") && readFileSync(join(folder, name), "utf8").includes("No commits affected workspace packages"),
);

if (files.length !== 1) {
    throw new Error(`expected one file of vis that assigns commits to packages, found ${files.length}: vis has changed, see the comment in this script`);
}

const path = join(folder, files[0]);
let source = readFileSync(path, "utf8");

for (const [before, after] of EDITS) {
    if (source.split(before).length !== 2) {
        throw new Error(`"${before}" is not in ${files[0]} once: vis has changed, see the comment in this script`);
    }

    source = source.replace(before, () => after);
}

// A new file and not a write into the old one, which pnpm links to its store.
rmSync(path);
writeFileSync(path, source);
