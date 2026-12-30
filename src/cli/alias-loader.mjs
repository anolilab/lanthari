import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * Lets Node run the command-line check straight from the TypeScript sources: it maps the `@/` alias to `src/` and adds
 * the file extension that the sources leave out, except on a `.json` data file, which names itself. Node itself removes the types.
 */

const SOURCE = fileURLToPath(new URL("../", import.meta.url));
const SUFFIXES = [".ts", ".tsx", "/index.ts"];

// eslint-disable-next-line import/prefer-default-export -- Node loader hooks are named exports
export const resolve = async (specifier, context, next) => {
    if (!specifier.startsWith("@/")) {
        return next(specifier, context);
    }

    const base = `${SOURCE}${specifier.slice(2)}`;
    const candidates = base.endsWith(".json") ? [base] : SUFFIXES.map((suffix) => `${base}${suffix}`);
    const file = candidates.find((candidate) => existsSync(candidate));

    return next(file ? pathToFileURL(file).href : specifier, context);
};
