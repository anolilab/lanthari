import { statSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * Lets Node run the service scripts straight from the TypeScript sources: it maps the `~/` alias to `src/`, adds the file
 * extension that the sources leave out, resolves the `#lunora/*` imports of package.json by the same rule, and reads a
 * `./x.js` specifier as `./x.ts` when there is no `x.js`. Node itself removes the types.
 */

const SOURCE = new URL("../src/", import.meta.url);
const LUNORA = new URL("../lunora/", import.meta.url);
const SUFFIXES = [".ts", ".tsx", "/index.ts"];

const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile() === true;

// eslint-disable-next-line import/prefer-default-export -- Node resolve hooks are named exports
export const resolve = (specifier, context, next) => {
    const alias = specifier.startsWith("~/");
    const lunora = specifier.startsWith("#lunora/");
    const relative = (specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:");

    if (!alias && !lunora && !relative) {
        return next(specifier, context);
    }

    let url;

    if (alias) {
        url = new URL(specifier.slice(2), SOURCE);
    } else if (lunora) {
        url = new URL(specifier.slice("#lunora/".length), LUNORA);
    } else {
        url = new URL(specifier, context.parentURL);
    }

    const base = fileURLToPath(url);

    if (isFile(base)) {
        return next(url.href, context);
    }

    const stem = base.endsWith(".js") ? base.slice(0, -3) : base;
    const file = SUFFIXES.map((suffix) => `${stem}${suffix}`).find((candidate) => isFile(candidate));

    return next(file ? pathToFileURL(file).href : url.href, context);
};
