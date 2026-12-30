import { scanPage } from "@/lib/site-check/a11y/run.server";
import { CONTEXT_OPTIONS, openBrowser } from "@/lib/site-check/capture/browser-session";
import { createBrowserSource } from "@/lib/site-check/capture/browser-source";

/**
 * Measures how long the accessibility passes take for the same pages with 1, 2, 3 and 4 browser contexts at once, as a Markdown table
 * (plan 036). Run by hand: `node --import ./src/cli/register.mjs src/cli/measure-a11y-contexts.ts [origin] [pages]`, or with the
 * workflow "Accessibility contexts" on a GitHub runner. The pages are the first addresses of the site's sitemap without a query. It measures
 * the load, the settle wait and the two axe passes of each page, without the request guard, the challenge check and the probes, so it
 * compares the contexts with each other and does not give the time of a real check. The runs follow each other over the same pages, so the site's own
 * caches are warm for the later ones and the gain of more contexts reads a little high. Use it only on a site whose owner agreed to be scanned.
 */

const LOAD_TIMEOUT_MS = 9000;
const SETTLE_MS = 800;
const PAGE_TIMEOUT_MS = 15_000;
const CONTEXT_COUNTS = [1, 2, 3, 4];

const origin = new URL(process.argv[2] ?? "https://anolilab.com/").origin;
const count = Number(process.argv[3] ?? 18);
const sitemap = await (await fetch(`${origin}/sitemap.xml`)).text();
const urls = [...new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1] ?? ""))]
    .filter((url) => url !== "" && !url.includes("?"))
    .slice(0, count);
const browser = await openBrowser(createBrowserSource());

if (browser === undefined) {
    throw new Error("No browser could be opened");
}

/** One page in a context of its own: the time it took, or undefined when the page did not load. */
const scanOne = async (url: string): Promise<number | undefined> => {
    const started = Date.now();
    const context = await browser.newContext(CONTEXT_OPTIONS);

    try {
        const page = await context.newPage();

        await page.goto(url, { timeout: LOAD_TIMEOUT_MS, waitUntil: "load" });
        await page.waitForTimeout(SETTLE_MS);
        await scanPage(page, "layout", { timeoutMs: PAGE_TIMEOUT_MS });

        return Date.now() - started;
    } catch {
        return undefined;
    } finally {
        await context.close();
    }
};

const seconds = (ms: number): string => (ms / 1000).toFixed(1);
const rows: string[] = [];
let single = 0;

for (const contexts of CONTEXT_COUNTS) {
    const queue = [...urls];
    const times: number[] = [];
    let failed = 0;
    const started = Date.now();

    await Promise.all(
        Array.from({ length: contexts }, async () => {
            for (let url = queue.shift(); url !== undefined; url = queue.shift()) {
                // eslint-disable-next-line no-await-in-loop -- a worker takes its pages one after the other
                const time = await scanOne(url);

                if (time === undefined) {
                    failed += 1;
                } else {
                    times.push(time);
                }
            }
        }),
    );

    const total = Date.now() - started;

    single = contexts === 1 ? total : single;
    rows.push(
        `| ${String(contexts)} | ${String(urls.length - failed)} of ${String(urls.length)} | ${seconds(total)} s | ${seconds(total / urls.length)} s | ${seconds(Math.max(0, ...times))} s | ${(single / total).toFixed(1)}x |`,
    );
}

await browser.close();

process.stdout.write(
    [
        `Accessibility passes on ${origin}, ${String(urls.length)} pages, a context for each page.`,
        "",
        "| Contexts at once | Pages scanned | Total | Per page | Slowest page | Faster than one |",
        "| --- | --- | --- | --- | --- | --- |",
        ...rows,
        "",
    ].join("\n"),
);
