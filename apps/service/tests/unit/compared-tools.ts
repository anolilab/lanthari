import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const DIRECTORY = fileURLToPath(new URL("../../content/vergleich/", import.meta.url));

const names = readdirSync(DIRECTORY)
    .filter((name) => name.endsWith(".mdx"))
    .map((name) => readFileSync(`${DIRECTORY}${name}`, "utf8"))
    .filter((page) => !/^draft: true$/mu.test(page))
    .map((page) => /^tool: "(.+)"$/mu.exec(page)?.[1])
    .filter((tool) => tool !== undefined);

/** The tools the published comparison pages are about, which no other public page names. */
export const COMPARED_TOOLS = new RegExp([...new Set(names)].map((name) => name.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`)).join("|"), "iu");
