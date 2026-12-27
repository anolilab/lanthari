/**
 * Draws the pictures of the README from `docs/brand/pictures.html` into `docs/images/readme/`, each one wide (838 px, GitHub's column) and narrow
 * (375 px, a phone), at twice the size.
 *
 *     node scripts/readme-pictures.mjs [picture ...]      (default: every picture)
 *
 * Needs `cwebp` (Homebrew and Debian: the package `webp`) and a Chrome on the machine, or `CHROMIUM` with the path of another Chromium.
 */
import { spawnSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

import { chromium } from "playwright-core";

import { BODY, EYES, FLAME, LANTERN_VIEWBOX } from "../apps/service/src/components/app/lantern-shapes.ts";

const WIDTHS = { "": 838, "-narrow": 375 };
const page = pathToFileURL(fileURLToPath(new URL("../docs/brand/pictures.html", import.meta.url))).href;
const out = new URL("../docs/images/readme/", import.meta.url);

await mkdir(out, { recursive: true });

const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: "chrome" });

try {
    const draw = async ([suffix, width]) => {
        const tab = await browser.newPage({ deviceScaleFactor: 2, viewport: { height: 900, width } });

        await tab.addInitScript((shapes) => Object.assign(globalThis, { LANTERN: shapes }), { body: BODY, eyes: EYES, flame: FLAME, viewBox: LANTERN_VIEWBOX });
        await tab.goto(page);
        await tab.evaluate(() => globalThis.drawn);

        for (const picture of await tab.locator("section").all()) {
            const name = await picture.getAttribute("id");

            if (process.argv.length > 2 && !process.argv.includes(name)) {
                continue;
            }

            // Lossless: flat colours and dithered dots stay exact, and are smaller than as a lossy picture.
            const target = fileURLToPath(new URL(`${name}${suffix}.webp`, out));
            const encoder = spawnSync("cwebp", ["-quiet", "-lossless", "-z", "6", "-o", target, "--", "-"], { input: await picture.screenshot() });

            if (encoder.status !== 0) {
                throw new Error(`cwebp failed for ${name}${suffix}: ${encoder.error?.message ?? encoder.stderr}`);
            }
        }
    };

    await Promise.all(Object.entries(WIDTHS).map(draw));
} finally {
    await browser.close();
}
