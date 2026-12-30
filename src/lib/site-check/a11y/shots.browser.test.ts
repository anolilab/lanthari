/* eslint-disable no-secrets/no-secrets -- the long strings are hand-written HTML, not secrets */
import type { Server } from "node:http";
import { createServer } from "node:http";

import type { Browser, Page } from "playwright-core";
import { chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { findLocalBrowser } from "@/lib/local-browser";
import { scanPage } from "@/lib/site-check/a11y/run.server";
import { scanBatch } from "@/lib/site-check/a11y/scan-site.server";
import { addShots, clipOf, createShotCounter, MASK_COLOR, MAX_SHOT_BYTES, MAX_SHOTS_PER_SCAN } from "@/lib/site-check/a11y/shots.server";
import type { A11yNode, A11yShot, AccessibilityScan } from "@/lib/site-check/a11y/types";
import { createBrowserSource } from "@/lib/site-check/capture/browser-source";

/**
 * The pictures of the accessibility scan in a real browser, on hand-written pages served from 127.0.0.1: one picture for a rule with a known
 * colour-contrast failure, the page's markup and scroll positions the same before and after, a form field with a value masked, the limit of 30 for a scan
 * read three pages at a time, and no picture unless the scan asks for it.
 */

const chromiumPath = findLocalBrowser();
const PIXEL = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";

/**
 * Pale text in a box that scrolls, far below the top of the page, followed by a field with a value. The pale text has an inline style of its own, the
 * field's value is the thing that must never be pictured, and the box scrolls so that the picture has positions to put back.
 */
const CONTRAST = `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Kontrast</title>
<style>body{margin:0;background:#fff;color:#000;font:16px sans-serif} .spacer{height:1800px} #box{height:220px;width:500px;overflow:auto;border:1px solid #000} .inner{height:600px} .pale{color:#bbb}</style></head>
<body><main><h1>Seite mit schwachem Kontrast</h1><div class="spacer"></div>
<div id="box" tabindex="0"><div style="height:100px"></div>
<p class="pale" style="margin:0 0 10px">Blasser Text auf weißem Grund.</p>
<input type="text" id="name" aria-label="Name" value="Maria Beispiel" style="width:200px;height:28px">
<div class="inner"></div></div></main>
<script>document.getElementById("box").scrollTop = 40;</script></body></html>`;

/** A page with two failing rules, for the limit: the contrast of one paragraph and an image without alternative text. */
const SMALL = `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Klein</title></head><body><main><h1>Klein</h1>
<p style="color:#bbb">Blasser Text.</p><img src="${PIXEL}"></main></body></html>`;

/** A pale paragraph taller than the window, 20 px from the left: the picture must show its top left corner, where the outline is. */
const TALL = `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Hoch</title></head><body style="margin:0;background:#fff">
<main><h1>Hoch</h1><p style="color:#bbb;height:3000px;margin:0 0 0 20px">Blasser Text, höher als das Fenster.</p></main></body></html>`;

/** The text sits straight in a body that has an id, so a rule names `#top`, which is the page itself and not an element of it. */
const WHOLE = `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Ganz</title></head><body id="top" style="margin:0;background:#fff;color:#bbb">Blasser Text direkt im Körper.</body></html>`;

const PAGES = 18;

const isLoopback = (hostname: string): boolean => hostname === "127.0.0.1" || hostname === "localhost";

interface Decoded {
    height: number;
    pixels: Array<[number, number, number]>;
    width: number;
}

const shotsOf = (scan: AccessibilityScan): Array<{ node: A11yNode; rule: string; shot: A11yShot }> =>
    scan.pages.flatMap((page) =>
        [...page.baseline.violations, ...page.wcag22.violations].flatMap((rule) =>
            rule.nodes.flatMap((node) => (node.shot === undefined ? [] : [{ node, rule: rule.id, shot: node.shot }])),
        ),
    );

describe.skipIf(chromiumPath === undefined)("the pictures of the accessibility scan", () => {
    const state: { browser?: Browser; origin: string; server?: Server } = { origin: "" };

    const open = async (path: string): Promise<{ close: () => Promise<void>; page: Page }> => {
        const context = await state.browser?.newContext({ viewport: { height: 800, width: 1280 } });

        if (context === undefined) {
            throw new Error("no browser");
        }

        const page = await context.newPage();

        await page.goto(`${state.origin}${path}`);

        return { close: async () => context.close(), page };
    };

    /** The pixels of a JPEG at the given points, read the way a viewer would read them: decoded by the browser into a canvas. */
    const decode = async (shot: A11yShot, points: ReadonlyArray<readonly [number, number]>): Promise<Decoded> => {
        const { close, page } = await open("/blank");

        try {
            return await page.evaluate(
                async ({ data, wanted }) => {
                    const image = new Image();

                    image.src = `data:image/jpeg;base64,${data}`;
                    await image.decode();

                    const canvas = document.createElement("canvas");

                    canvas.width = image.naturalWidth;
                    canvas.height = image.naturalHeight;

                    const context = canvas.getContext("2d");

                    context?.drawImage(image, 0, 0);

                    return {
                        height: image.naturalHeight,
                        pixels: wanted.map(({ x, y }): [number, number, number] => {
                            const [red = 0, green = 0, blue = 0] = context?.getImageData(x, y, 1, 1).data ?? [];

                            return [red, green, blue];
                        }),
                        width: image.naturalWidth,
                    };
                },
                { data: shot.base64, wanted: points.map(([x, y]) => ({ x, y })) },
            );
        } finally {
            await close();
        }
    };

    const scan = async (pages: string[], options: { screenshots?: true; tabs?: number } = {}): Promise<AccessibilityScan> => {
        const source = createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 });
        const outcome = await scanBatch(state.origin, pages, options, {
            allow: isLoopback,
            budgetMs: 120_000,
            probes: false,
            robots: async () => () => true,
            settleMs: 200,
            source,
        });

        if (!outcome.ok) {
            throw new Error(outcome.error);
        }

        return outcome.scan;
    };

    beforeAll(async () => {
        const server = createServer((request, response) => {
            const path = request.url ?? "";
            const body =
                path === "/contrast"
                    ? CONTRAST
                    : path === "/tall"
                      ? TALL
                      : path === "/whole"
                        ? WHOLE
                        : path.startsWith("/small/")
                          ? SMALL
                          : "<!doctype html><title>x</title>";

            response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
            response.end(body);
        });

        await new Promise<void>((resolve) => {
            server.listen(0, "127.0.0.1", resolve);
        });

        const address = server.address();

        state.origin = `http://127.0.0.1:${String(typeof address === "object" && address !== null ? address.port : 0)}`;
        state.server = server;
        state.browser = await chromium.launch({ args: ["--no-sandbox"], headless: true, ...(chromiumPath !== undefined && { executablePath: chromiumPath }) });
    }, 120_000);

    afterAll(async () => {
        await state.browser?.close();
        await new Promise<void>((resolve) => {
            state.server?.close(() => {
                resolve();
            });
            state.server?.closeAllConnections();
        });
    }, 60_000);

    it("takes one picture for the colour-contrast rule: at most 150 KB and 600 by 400 pixels, and the size it says is the size it has", async () => {
        const result = await scan([`${state.origin}/contrast`], { screenshots: true });
        const [page] = result.pages;
        const contrast = page?.baseline.violations.find((rule) => rule.id === "color-contrast");
        const shot = contrast?.nodes[0]?.shot;

        expect(shot?.mime).toBe("image/jpeg");

        if (shot === undefined) {
            return;
        }

        const bytes = Buffer.from(shot.base64, "base64").length;
        const decoded = await decode(shot, []);

        expect(bytes).toBeLessThanOrEqual(MAX_SHOT_BYTES);
        expect(bytes).toBeGreaterThan(0);
        expect(shot.width).toBeLessThanOrEqual(600);
        expect(shot.height).toBeLessThanOrEqual(400);
        expect([decoded.width, decoded.height]).toStrictEqual([shot.width, shot.height]);
        // Only the first element of the rule has one.
        expect(shotsOf(result).filter((entry) => entry.rule === "color-contrast")).toHaveLength(1);
        // The scan sits in the output as plain JSON, and the picture is a part of it.
        expect(JSON.stringify(result)).toContain('"shot"');
    }, 240_000);

    it("takes no picture unless the scan asks for it", async () => {
        const result = await scan([`${state.origin}/contrast`]);

        expect(result.pages[0]?.baseline.violations.length).toBeGreaterThan(0);
        expect(JSON.stringify(result)).not.toContain("shot");
    }, 240_000);

    it("leaves the page as it found it: the markup, every scroll position and the style attributes are the same, and the field's value is masked", async () => {
        const { close, page } = await open("/contrast");

        try {
            const positions = async (): Promise<unknown> =>
                page.evaluate(() => ({ box: document.getElementById("box")?.scrollTop, x: window.scrollX, y: window.scrollY }));
            const before = {
                html: await page.content(),
                positions: await positions(),
                style: await page.evaluate(() => document.querySelector(".pale")?.getAttribute("style")),
            };
            const scanned = await scanPage(page, "start");

            expect(await page.content()).toBe(before.html);

            const { clean, page: pictured } = await addShots(page, scanned, { budgetMs: 20_000, counter: createShotCounter() });
            const after = {
                html: await page.content(),
                positions: await positions(),
                style: await page.evaluate(() => document.querySelector(".pale")?.getAttribute("style")),
            };

            expect(clean).toBe(true);
            expect(before.positions).toStrictEqual({ box: 40, x: 0, y: 0 });
            expect(after).toStrictEqual(before);
            expect(after.style).toBe("margin:0 0 10px");
            // Nothing of the capture is left on the window either.
            expect(await page.evaluate(() => Object.getOwnPropertyNames(window).filter((key) => key.startsWith("__lanthari")))).toStrictEqual([]);

            const shot = pictured.baseline.violations.find((rule) => rule.id === "color-contrast")?.nodes[0]?.shot;

            expect(shot).toBeDefined();

            if (shot === undefined) {
                return;
            }

            // Where the field and the pale text are in the picture: the clip is the box of the pale text with its margin, scrolled to the middle of the window.
            const geometry = await page.evaluate(() => {
                const pale = document.querySelector(".pale");
                const field = document.querySelector("#name");

                pale?.scrollIntoView({ behavior: "instant", block: "center", inline: "center" });

                const paleBox = pale?.getBoundingClientRect();
                const fieldBox = field?.getBoundingClientRect();

                return { field: fieldBox, pale: paleBox, viewport: { height: window.innerHeight, width: window.innerWidth } };
            });
            const clip = clipOf(
                { height: geometry.pale?.height ?? 0, width: geometry.pale?.width ?? 0, x: geometry.pale?.x ?? 0, y: geometry.pale?.y ?? 0 },
                geometry.viewport,
            );
            const fieldX = (geometry.field?.x ?? 0) + (geometry.field?.width ?? 0) / 2 - (clip?.x ?? 0);
            const fieldY = (geometry.field?.y ?? 0) + (geometry.field?.height ?? 0) / 2 - (clip?.y ?? 0);
            const [red = 0, green = 0, blue = 0] = MASK_COLOR.match(/[\da-f]{2}/g)?.map((hex) => Number.parseInt(hex, 16)) ?? [];
            // The middle of the field is where its text would be, and the field's border and background are around it.
            const decoded = await decode(shot, [
                [Math.round(fieldX), Math.round(fieldY)],
                [Math.round(fieldX - 40), Math.round(fieldY)],
                [Math.round(fieldX + 40), Math.round(fieldY)],
            ]);

            expect(decoded.pixels).toHaveLength(3);

            for (const [r, g, b] of decoded.pixels) {
                expect(Math.abs(r - red)).toBeLessThan(16);
                expect(Math.abs(g - green)).toBeLessThan(16);
                expect(Math.abs(b - blue)).toBeLessThan(16);
            }
        } finally {
            await close();
        }
    }, 240_000);

    it("shows an element taller than the window from its top left corner, with the outline, and puts the scroll position back", async () => {
        const { close, page } = await open("/tall");

        try {
            const scanned = await scanPage(page, "start");
            const { clean, page: pictured } = await addShots(page, scanned, { budgetMs: 20_000, counter: createShotCounter() });
            const shot = pictured.baseline.violations.find((rule) => rule.id === "color-contrast")?.nodes[0]?.shot;

            expect(clean).toBe(true);
            expect(await page.evaluate(() => window.scrollY)).toBe(0);
            expect(shot).toBeDefined();

            if (shot === undefined) {
                return;
            }

            // The element starts at the top of the window, 20 px from the left: its outline is the three pixels left of it, and its inside is white.
            const decoded = await decode(shot, [
                [18, 100],
                [100, 100],
            ]);
            const [outline = [0, 0, 0], inside = [0, 0, 0]] = decoded.pixels;

            expect(outline[0] - outline[1]).toBeGreaterThan(60);
            expect(inside.every((channel) => channel > 230)).toBe(true);
            expect(shot.height).toBeLessThanOrEqual(400);
        } finally {
            await close();
        }
    }, 240_000);

    it("takes no picture of the page itself, whatever its selector is", async () => {
        const { close, page } = await open("/whole");

        try {
            const scanned = await scanPage(page, "start");
            const named = [...scanned.baseline.violations, ...scanned.wcag22.violations].flatMap((rule) => rule.nodes.map((node) => node.selector));
            const { clean, page: pictured } = await addShots(page, scanned, { budgetMs: 20_000, counter: createShotCounter() });

            expect(named).toContain("#top");
            expect(clean).toBe(true);
            expect(shotsOf({ pages: [pictured] } as unknown as AccessibilityScan)).toHaveLength(0);
        } finally {
            await close();
        }
    }, 240_000);

    it("takes at most 30 pictures for a scan, with the pages read three at a time", async () => {
        const result = await scan(
            Array.from({ length: PAGES }, (_value, index) => `${state.origin}/small/${String(index)}`),
            { screenshots: true, tabs: 3 },
        );
        const shots = shotsOf(result);

        expect(result.pages.filter((page) => page.state === "scanned")).toHaveLength(PAGES);
        // Two failing rules a page: more than the limit, and the limit is all that is taken.
        expect(shots).toHaveLength(MAX_SHOTS_PER_SCAN);
        expect(shots.every((entry) => Buffer.from(entry.shot.base64, "base64").length <= MAX_SHOT_BYTES)).toBe(true);
    }, 240_000);
});
