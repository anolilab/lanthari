/* eslint-disable no-secrets/no-secrets -- the long strings are hand-written HTML, not secrets */
import type { Server } from "node:http";
import { createServer } from "node:http";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { findLocalBrowser } from "@/lib/local-browser";
import { createBrowserSource } from "@/lib/site-check/capture/browser-source";
import { captureState } from "@/lib/site-check/capture/capture-state";
import consentCaptureFromTickets from "@/lib/site-check/capture/from-tickets";
import type { StateResult } from "@/lib/site-check/capture/state-result";
import { sealTicket } from "@/lib/site-check/capture/ticket";
import { buildReport } from "@/lib/site-check/report/model";
import consentRules from "@/lib/site-check/rules/consent/registry";
import { startPageHosts } from "@/lib/site-check/rules/consent/shared";
import legalRules from "@/lib/site-check/rules/legal/registry";
import { pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import { CONSENT_STATES } from "@/lib/site-check/snapshot";
import { runRules } from "@/lib/site-check/rules/run-rules";

/**
 * The browser path of the site check end to end, without the server function: four real captures of a hand-written page
 * with a cookie banner and a third-party image, sealed into tickets, put together again, judged by the consent and legal
 * rules and built into a report. It proves that what the server function wires together fits.
 */

const chromiumPath = findLocalBrowser();
const SECRET = "test-secret-with-more-than-thirty-two-characters";

const isLoopback = (hostname: string): boolean => hostname === "127.0.0.1" || hostname === "localhost";

const SETS = (name: string, value: string) => `document.cookie='${name}=${value};path=/'`;
const REMOVE_BAR = "document.getElementById('cookie-bar').remove()";

const page = (origin: string): string => `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Start</title></head>
<body style="margin:0"><h1>Start</h1><p>Die Seite selbst.</p>
<img src="${origin.replace("127.0.0.1", "localhost")}/pixel.gif" width="1" height="1" alt="">
<script>document.cookie="uid=abc123;path=/"</script>
<div id="cookie-bar"><div class="cookie-bar-frame" style="position:fixed;bottom:0;left:0;right:0;background:#222;color:#fff;padding:16px;z-index:50">
<p>Wir verwenden Cookies.</p>
<button id="decline" style="background:#ccc;color:#555;font-size:12px" onclick="${SETS("cookies-state", "decline")};${SETS("cmplz_consent_status", "deny")};${REMOVE_BAR}">Ablehnen</button>
<button id="accept-all" style="background:#0a0;color:#fff;font-size:18px;font-weight:700" onclick="${SETS("cookies-state", "accept")};${SETS("cmplz_consent_status", "allow")};${REMOVE_BAR}">Akzeptieren</button>
<a href="/impressum">Impressum</a></div></div></body></html>`;

describe.skipIf(!chromiumPath)("the browser path of the site check", () => {
    let server: Server;
    let origin: string;

    beforeAll(async () => {
        server = createServer((request, response) => {
            if (request.url === "/pixel.gif") {
                response.writeHead(200, { "Content-Type": "image/gif" }).end(Buffer.from("R0lGODlhAQABAAAAACw=", "base64"));

                return;
            }

            response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(page(origin));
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
        await new Promise<void>((resolve) => {
            server.close(() => {
                resolve();
            });
        });
    });

    it("captures four states, seals them, puts them together and builds a report from the rules", async () => {
        const source = createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 });
        const tickets: Record<string, string> = {};

        for (const state of CONSENT_STATES) {
            // eslint-disable-next-line no-await-in-loop -- one browser session after the other, as the route does
            const result: StateResult = await captureState(origin, state, { allow: isLoopback, budgetMs: 60_000, loadSettleMs: 300, settleMs: 300, source });

            tickets[state] = sealTicket(SECRET, origin, result) ?? "";
        }

        const capture = consentCaptureFromTickets(SECRET, origin, tickets, `${origin}/`);

        expect(CONSENT_STATES.map((state) => capture.states[state].status)).toStrictEqual(["captured", "captured", "captured", "captured"]);
        expect(capture.banner.isRecognised).toBe(true);
        expect(startPageHosts(capture)).toStrictEqual(["localhost"]);

        const http = scan([pageAt("/", "<main>x</main>")]);
        const findings = [...runRules(legalRules, { hosts: startPageHosts(capture), http }), ...runRules(consentRules, capture)];
        const report = buildReport(findings, {
            locale: "de",
            rules: [...legalRules, ...consentRules],
            scannedOn: "2026-11-28",
            site: "example.test",
        });

        expect(report.coveredGroups).toStrictEqual(expect.arrayContaining(["consent", "legal-pages"]));
        expect(report.groups.flatMap((entry) => entry.findings).map((finding) => finding.ruleId)).toContain("consent-third-party-before-click");
        expect(report.notes.length).toBeGreaterThan(0);
    }, 240_000);
});
