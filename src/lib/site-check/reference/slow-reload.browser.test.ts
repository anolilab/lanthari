import type { Server, ServerResponse } from "node:http";
import { createServer } from "node:http";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { findLocalBrowser } from "@/lib/local-browser";
import { createBrowserSource } from "@/lib/site-check/capture/browser-source";
import { captureState } from "@/lib/site-check/capture/capture-state";
import { consentCaptureOf } from "@/lib/site-check/capture/state-result";
import { page } from "@/lib/site-check/reference/page";
import askedAgainAfterReject from "@/lib/site-check/rules/consent/asked-again-after-reject";
import { createTimeline, withTimeline } from "@/lib/site-check/timeline";

/**
 * A page that asks again after a reject, on a reload that does not finish: the script at the end of the page answers on the first load and
 * never on the loads after it, so the reload runs into its timeout and what is left of the state's time is less than the wait before the read.
 * The banner is on the page in that read, but a read that early cannot say it is the banner the visitor was asked again with. The check must say
 * "not tested" then, and must still find the banner when the reload finishes and the wait runs in full.
 *
 * The reject button holds the page for three seconds, so that the time between the click and the reload does not depend on how fast the
 * machine is; the budget below leaves the late-banner search no room (`AFTER_ANSWER_RESERVE_MS`) and cuts the wait after the reload.
 */

const chromiumPath = findLocalBrowser();
const BUDGET_MS = 21_500;
const HOLD_MS = 3000;

const isLoopback = (hostname: string): boolean => hostname === "127.0.0.1" || hostname === "localhost" || hostname.endsWith(".localhost");

describe.skipIf(!chromiumPath)("a reload that does not finish in a reject state", () => {
    let server: Server;
    let origin = "";
    let isSlow = true;
    const loads = { script: 0 };
    const held: ServerResponse[] = [];

    beforeAll(async () => {
        server = createServer((request, response) => {
            const path = (request.url ?? "").split("?")[0] ?? "";

            if (path === "/slow.js") {
                loads.script += 1;

                // The first answer is quick; the later ones are never sent, so the load event of a reload does not come.
                if (loads.script === 1 || !isSlow) {
                    response.writeHead(200, { "Cache-Control": "no-store", "Content-Type": "text/javascript" }).end("/* quick */");
                } else {
                    held.push(response);
                    response.writeHead(200, { "Cache-Control": "no-store", "Content-Type": "text/javascript" });
                    response.write("/* never done */");
                }

                return;
            }

            if (path === "/pixel.gif" || path === "/tracker.js") {
                response.writeHead(204).end();

                return;
            }

            const hold = `document.addEventListener("click",function(e){if(e.target&&e.target.id==="decline"){var t=Date.now();while(Date.now()-t<${String(HOLD_MS)});}},true)`;
            const html = page(origin, { asksAgain: true }).replace("</body>", `<script>${hold}</script><script src="/slow.js"></script></body>`);

            response.writeHead(200, { "Cache-Control": "no-store", "Content-Type": "text/html; charset=utf-8" }).end(html);
        });
        await new Promise<void>((resolve) => {
            server.listen(0, "127.0.0.1", resolve);
        });

        const address = server.address();

        if (!address || typeof address === "string") {
            throw new Error("The test server has no port.");
        }

        origin = `http://127.0.0.1:${String(address.port)}`;
    });

    afterAll(async () => {
        for (const response of held) {
            response.destroy();
        }

        await new Promise<void>((resolve) => {
            server.close(() => {
                resolve();
            });
            server.closeAllConnections();
        });
    });

    const capture = async (slow: boolean) => {
        isSlow = slow;
        loads.script = 0;

        const warm = await createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 }).open();
        const timeline = createTimeline({ rss: () => 0 });
        const result = await withTimeline(timeline, async () =>
            captureState(`${origin}/`, "reject", { allow: isLoopback, budgetMs: BUDGET_MS, refuseFrames: true, source: { open: async () => warm } }),
        );

        expect(result.capture.status).toBe("captured");

        return {
            cuts: timeline.read().counts["wait-cut:reject"] ?? 0,
            results: askedAgainAfterReject.evaluate(consentCaptureOf(`${origin}/`, { reject: result })),
        };
    };

    it("finds the banner that is back when the reload finishes and the wait runs in full", async () => {
        const { cuts, results } = await capture(false);

        expect(cuts).toBe(0);
        expect(results.map((entry) => entry.state)).toStrictEqual(["found"]);
    }, 90_000);

    it("does not call the banner asked again from a read that the slow reload cut short", async () => {
        const { cuts, results } = await capture(true);

        expect(cuts).toBeGreaterThanOrEqual(1);
        expect(results.map((entry) => [entry.state, entry.values.reason])).toStrictEqual([["not-tested", "banner-wait-skipped"]]);
    }, 90_000);
});
