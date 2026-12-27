import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const SERVICE = fileURLToPath(new URL("../..", import.meta.url));

/** The addresses of the app's pages, as the generated route tree lists them (`/sites/$siteId/changes`). */
const routes = (): RegExp[] => {
    const tree = readFileSync(join(SERVICE, "src/routeTree.gen.ts"), "utf8");

    return [...tree.matchAll(/fullPath: '(\/[^']*)'/g)].map(
        (match) =>
            new RegExp(
                `^${(match[1] as string)
                    .replace(/(?<=.)\/$/, "")
                    .replaceAll(".", String.raw`\.`)
                    .replaceAll(/\$\w+/g, "[^/]+")}/?$`,
            ),
    );
};

const sources = (directory: string): string[] =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);

        if (entry.isDirectory()) {
            return entry.name === "_generated" || entry.name === "auth-ui" || entry.name === "node_modules" ? [] : sources(path);
        }

        return entry.name.endsWith(".ts") ? [path] : [];
    });

/** A page address a mail or notification builder writes: `${appUrl}/sites/${id}/changes`, `${appOrigin()}/settings/billing`, or the invitation's `new URL("/invitation", origin)`. */
const BUILT = /(?:\$\{[^}]*(?:appUrl|appOrigin\(\))\}|new URL\(")(\/[^`"?#]*)/g;

describe("the page addresses that mails and notifications build", () => {
    const patterns = routes();
    const built = sources(join(SERVICE, "lunora"))
        .filter((file) => !file.endsWith("lib/engine.ts") && !file.includes("/payment/dev-provider"))
        .flatMap((file) =>
            [...readFileSync(file, "utf8").matchAll(BUILT)].map((match) => ({
                file: file.replace(`${SERVICE}/`, ""),
                path: (match[1] as string).replace(/(?<!\/)\$\{.*$/, "").replaceAll(/\$\{[^}]*\}/g, "x"),
            })),
        );

    it("finds the addresses the code builds, so the check below is not empty", () => {
        expect(built.map((entry) => entry.path)).toEqual(
            expect.arrayContaining(["/sites/x/changes", "/settings/notifications", "/settings/billing", "/invitation"]),
        );
    });

    it("are all pages of the app", () => {
        const unknown = built.filter((entry) => !patterns.some((pattern) => pattern.test(entry.path)));

        expect(unknown).toStrictEqual([]);
    });

    it("name only a tab the site page knows", () => {
        const tabs = [...readFileSync(join(SERVICE, "lunora/lib/login-run.ts"), "utf8").matchAll(/\/sites\/\$\{[^}]*\}\?tab=(\w+)/g)].map((match) => match[1]);

        expect(readFileSync(join(SERVICE, "src/routes/_app.sites.$siteId.index.tsx"), "utf8")).toContain(`search["tab"] === "${tabs[0]}"`);
    });
});
