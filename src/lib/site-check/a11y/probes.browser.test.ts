/* eslint-disable no-secrets/no-secrets -- the long strings are hand-written HTML, not secrets */
import type { Server } from "node:http";
import { createServer } from "node:http";

import type { Browser } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { findLocalBrowser } from "@/lib/local-browser";
import { runProbes } from "@/lib/site-check/a11y/probes.server";
import { scanSample } from "@/lib/site-check/a11y/scan-site.server";
import type { A11yFocusFacts, A11yProbes, A11yReflowFacts, A11yTextSpacingFacts, AccessibilityScan } from "@/lib/site-check/a11y/types";
import { CONTEXT_OPTIONS } from "@/lib/site-check/capture/browser-session";
import { createBrowserSource } from "@/lib/site-check/capture/browser-source";
import type { HttpScan } from "@/lib/site-check/http-types";
import { judgedByRule } from "@/lib/site-check/rules/a11y/probe-shared";
import accessibilityRules from "@/lib/site-check/rules/a11y/registry";
import { HTML_HEADERS } from "@/lib/site-check/rules/seo/fixtures";
import { runRules } from "@/lib/site-check/rules/run-rules";

/**
 * The three probes against hand-written pages, served from memory to a real Chromium: each failing and each passing case, a page
 * whose Content-Security-Policy refuses inline styles, a probe that runs out of time (and leaves what axe found), and the cap on
 * how many pages are probed.
 */

const chromiumPath = findLocalBrowser();
const LOREM = "Lorem ipsum dolor sit amet consectetur";

/** A page with the given body and style, with the language axe wants. */
const page = (body: string, style = ""): string =>
    `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Seite</title><style>${style}</style></head><body><main>${body}</main></body></html>`;

/** Links that are all reached in order and show the browser's own focus ring. */
const LINKS = Array.from({ length: 6 }, (_, index) => `<p><a href="#a${String(index)}">Link ${String(index)}</a></p>`).join("");

const FIXTURES: Record<string, { body: string; headers?: Record<string, string> }> = {
    "/": { body: page(`<h1>Start</h1><p><a href="#unten">Zum Ende</a></p>`) },
    "/css/spacing.css": { body: `.box { width: 300px; height: 40px; overflow: hidden; } .box p { margin: 0; }` },
    // The same loop in a dialog, which is its purpose.
    "/focus-dialog": {
        body: page(
            `<a href="#x">Davor</a><div role="dialog" aria-modal="true" aria-label="Hinweis"><button id="one" type="button">Eins</button><button id="two" type="button">Zwei</button><button id="three" type="button" onkeydown="if (event.key === 'Tab' &amp;&amp; !event.shiftKey) { event.preventDefault(); document.getElementById('one').focus(); }">Drei</button></div>`,
        ),
    },
    // Nothing but a dialog that keeps focus: the page behind it is not walked.
    "/focus-dialog-only": {
        body: page(
            `<div role="dialog" aria-modal="true" aria-label="Hinweis"><button id="one" type="button">Eins</button><button id="two" type="button" onkeydown="if (event.key === 'Tab' &amp;&amp; !event.shiftKey) { event.preventDefault(); document.getElementById('one').focus(); }">Zwei</button></div>`,
        ),
    },
    "/focus-hidden": {
        body: page(
            `<a class="skip" href="#main">Zum Inhalt</a><a class="off" href="#x">Unsichtbar</a><button class="tiny" type="button">Winzig</button><h1>Titel</h1>`,
            `.skip, .off { position: absolute; left: -9999px; } .skip:focus { left: 0; background: #fff; outline: 2px solid #00f; } .tiny { position: absolute; width: 1px; height: 1px; padding: 0; border: 0; overflow: hidden; clip: rect(0 0 0 0); }`,
        ),
    },
    "/focus-jump": {
        body: page(
            `<div style="height:4000px"></div><a tabindex="1" style="position:absolute;top:3000px;left:0" href="#a">Unten</a><a tabindex="2" style="position:absolute;top:10px;left:0" href="#b">Oben</a>`,
        ),
    },
    // A loop of three controls that does not hold the first element, in an ordinary region.
    "/focus-loop": {
        body: page(
            `<a href="#x">Davor</a><div id="box"><button id="one" type="button">Eins</button><button id="two" type="button">Zwei</button><button id="three" type="button" onkeydown="if (event.key === 'Tab' &amp;&amp; !event.shiftKey) { event.preventDefault(); document.getElementById('one').focus(); }">Drei</button></div>`,
        ),
    },
    "/focus-nostyle": { body: page(`<h1>Titel</h1><a href="#a">Ohne Fokus</a><button type="button">Auch ohne</button>`, "a, button { outline: none; }") },
    "/focus-pass": { body: page(`<h1>Titel</h1>${LINKS}<button type="button">Knopf</button>`) },
    // The same in a closed root: the page cannot look in, and three presses on one host are no trap.
    "/focus-shadow-closed": {
        body: page(
            `<a href="#x">Davor</a><x-chat></x-chat><a href="#y">Danach</a><script>customElements.define("x-chat", class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: "closed" }).innerHTML = '<style>button { outline: none; }</style><button type="button">Eins</button><button type="button">Zwei</button><button type="button">Drei</button>'; } });</script>`,
        ),
    },
    // Controls inside an open shadow root: focus is on them, not on the host.
    "/focus-shadow-open": {
        body: page(
            `<a href="#x">Davor</a><div id="host"></div><a href="#y">Danach</a><script>const root = document.getElementById("host").attachShadow({ mode: "open" }); root.innerHTML = '<style>button { outline: none; }</style><button type="button">Eins</button><button type="button">Zwei</button><button type="button">Drei</button>';</script>`,
        ),
    },
    "/focus-short": { body: page(`<button type="button">Einzig</button>`) },
    "/focus-styled": {
        body: page(
            `<h1>Titel</h1><a href="#a">Mit Fokus</a><button type="button">Auch mit</button>`,
            "a, button { outline: none; } a:focus-visible, button:focus-visible { background: #ff0; box-shadow: 0 0 0 3px #00f; }",
        ),
    },
    // Tab is caught on the field, so focus never leaves it.
    "/focus-trap": {
        body: page(`<a href="#x">Davor</a><input id="stuck" aria-label="Feld" onkeydown="if (event.key === 'Tab') { event.preventDefault(); }">`),
    },
    // CSS puts the first link at the right: Tab goes right to left along the row, against the way the page reads.
    "/focus-order-css": {
        body: page(
            `<h1>Titel</h1><nav class="row"><a href="#a">Erster</a><a href="#b">Zweiter</a><a href="#c">Dritter</a></nav>`,
            ".row { display: flex; flex-direction: row-reverse; justify-content: flex-end; } .row a { display: block; width: 200px; padding: 10px; }",
        ),
    },
    // Everything is reached and shows focus: a header row, a sidebar beside the main column, a form, a footer in columns, and the parts a person leaves out of the order on purpose.
    "/keyboard-clean": {
        body: page(
            `<div class="bar"><a href="#start">Start</a><a href="#produkte">Produkte</a><a href="#kontakt">Kontakt</a></div>
<div class="cols">
<aside><a href="#s1">Eins</a><a href="#s2">Zwei</a><a href="#s3">Drei</a><a href="#s4">Vier</a><a href="#s5">Fünf</a><a href="#s6">Sechs</a><a href="#s7">Sieben</a></aside>
<div class="main"><h1>Titel</h1><p>${LOREM}</p>
<form onsubmit="return false"><label>Name <input type="text"></label> <label><input type="checkbox"> Merken</label>
<label><input type="radio" name="r" checked> Eins</label> <label><input type="radio" name="r"> Zwei</label>
<select aria-label="Auswahl"><option>A</option><option>B</option></select> <button type="button">Senden</button> <button type="button" disabled>Aus</button></form>
<details><summary>Mehr</summary><a href="#d">Im geschlossenen Bereich</a></details>
<div role="tablist"><div role="tab" tabindex="0">Eins</div><div role="tab" tabindex="-1">Zwei</div></div>
<button type="button" aria-hidden="true" tabindex="-1">Versteckt</button><div hidden><button type="button">Weg</button></div><div role="button" aria-disabled="true">Gesperrt</div>
</div></div>
<div class="foot"><div><a href="#f1">Eins</a><a href="#f2">Zwei</a><a href="#f3">Drei</a><a href="#f4">Vier</a></div><div><a href="#g1">Fünf</a><a href="#g2">Sechs</a></div><div><a href="#h1">Sieben</a></div></div>`,
            `.bar a { margin-right: 40px; } .cols { display: flex; } aside { width: 240px; } aside a, .foot a { display: block; padding: 10px; } .main { flex: 1; } .foot { display: flex; gap: 80px; } .foot div { width: 200px; }`,
        ),
    },
    // More controls than one walk of 60 presses can take: what comes after the cap is not judged.
    "/keyboard-long": {
        body: page(
            `${Array.from({ length: 70 }, (_value, index) => `<p><a href="#a${String(index)}">Link ${String(index)}</a></p>`).join("")}<div id="late" role="button" onclick="void 0">Spät</div>`,
        ),
    },
    // A control that is a `div` and a link without a target: no way to reach them, and a button next to them that is reached.
    "/keyboard-unreachable": {
        body: page(
            `<h1>Titel</h1><button type="button">Echt</button><div id="menu" role="button" onclick="void 0">Menü</div><p><a class="close" onclick="void 0">Schließen</a></p><div class="card" onclick="void 0"><a href="#in">Innen</a></div>`,
        ),
    },
    "/reflow-1200": { body: page(`<h1>Titel</h1><div class="fixed">${LOREM}</div>`, ".fixed { width: 1200px; background: #eee; }") },
    "/reflow-fail": { body: page(`<h1>Titel</h1><div class="wide">${LOREM}</div>`, ".wide { width: 600px; background: #eee; }") },
    "/reflow-pass": {
        body: page(
            `<h1>Titel</h1><p>${LOREM}</p>
<table class="data"><tr><td>Eins</td><td>Zwei</td></tr></table>
<pre>${"x".repeat(200)}</pre>
<div class="clip"><div class="inner">${LOREM}</div></div>`,
            `.data { width: 900px; } .clip { overflow-x: auto; width: 100%; } .inner { width: 700px; }`,
        ),
    },
    // A word wider than the window does not widen its box, but the page scrolls all the same.
    "/reflow-text": { body: page(`<h1 class="long">${"W".repeat(60)}</h1><p>${LOREM}</p>`, ".long { font-size: 24px; }") },
    // Every control takes 150 ms to take focus: sixty of them cannot be tabbed through in a short budget.
    "/slow": {
        body: page(
            Array.from(
                { length: 40 },
                (_, index) => `<button type="button" onfocus="const end = Date.now() + 150; while (Date.now() < end) {}">B${String(index)}</button>`,
            ).join(""),
        ),
    },
    "/spacing-csp": {
        body: `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Seite</title><link rel="stylesheet" href="/css/spacing.css"></head><body><main><h1>Titel</h1><div class="box"><p>${LOREM}</p></div></main></body></html>`,
        headers: { "Content-Security-Policy": "default-src 'none'; style-src 'self'" },
    },
    // A fixed-height box that holds two lines until the spacing is raised.
    "/spacing-fail": {
        body: page(`<h1>Titel</h1><div class="box"><p style="margin:0">${LOREM}</p></div>`, ".box { width: 300px; height: 40px; overflow: hidden; }"),
    },
    "/spacing-pass": {
        body: page(
            `<h1>Titel</h1><p>${LOREM}</p>
<span class="sr-only">Nur für Screenreader</span>
<div class="ellipsis">Ein sehr langer Text, der bereits abgeschnitten dargestellt wird und eine Auslassung zeigt</div>
<div class="scroll">${LOREM} ${LOREM} ${LOREM}</div>`,
            `.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.ellipsis { width: 100px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.scroll { width: 300px; height: 40px; overflow: auto; }`,
        ),
    },
};

describe.skipIf(!chromiumPath)("the accessibility probes", () => {
    let server: Server;
    let origin: string;
    let browser: Browser;

    const scanOf = (outcome: Awaited<ReturnType<typeof scanSample>>): AccessibilityScan => {
        if (!outcome.ok) {
            throw new Error(outcome.error);
        }

        return outcome.scan;
    };

    const probesOf = async (path: string, budgetMs = 8000): Promise<A11yProbes> => {
        const context = await browser.newContext(CONTEXT_OPTIONS);

        try {
            const tab = await context.newPage();

            await tab.goto(`${origin}${path}`, { waitUntil: "load" });

            return await runProbes(tab, { budgetMs });
        } finally {
            await context.close();
        }
    };

    const focusOf = async (path: string): Promise<A11yFocusFacts> => {
        const { focus } = await probesOf(path);

        if (focus.state !== "done") {
            throw new Error(`The focus probe did not finish: ${focus.reason}`);
        }

        return focus;
    };
    const reflowOf = async (path: string): Promise<A11yReflowFacts> => {
        const { reflow } = await probesOf(path);

        if (reflow.state !== "done") {
            throw new Error(`The reflow probe did not finish: ${reflow.reason}`);
        }

        return reflow;
    };
    const spacingOf = async (path: string): Promise<A11yTextSpacingFacts> => {
        const { spacing } = await probesOf(path);

        if (spacing.state !== "done") {
            throw new Error(`The spacing probe did not finish: ${spacing.reason}`);
        }

        return spacing;
    };

    beforeAll(async () => {
        server = createServer((request, response) => {
            const fixture = FIXTURES[request.url ?? ""];

            if (fixture === undefined) {
                response.writeHead(404).end();

                return;
            }

            const type = request.url?.endsWith(".css") === true ? "text/css" : "text/html; charset=utf-8";

            response.writeHead(200, { "Content-Type": type, ...fixture.headers }).end(fixture.body);
        });
        await new Promise<void>((resolve) => {
            server.listen(0, "127.0.0.1", resolve);
        });

        const address = server.address();

        if (!address || typeof address === "string") {
            throw new Error("The test server has no port.");
        }

        origin = `http://127.0.0.1:${String(address.port)}`;
        browser = await createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 }).open();
    }, 60_000);

    afterAll(async () => {
        await browser.close();
        await new Promise<void>((resolve) => {
            server.close(() => {
                resolve();
            });
        });
    });

    describe("reflow at 320 pixels", () => {
        it("reports a page that scrolls sideways and names the element that is too wide", async () => {
            const facts = await reflowOf("/reflow-fail");

            expect(facts.overflows).toBe(true);
            expect(facts.elements.count).toBe(1);
            expect(facts.elements.selectors).toStrictEqual(["body > main > div.wide"]);
        });

        it("names the box that holds text wider than the window", async () => {
            const facts = await reflowOf("/reflow-text");

            expect(facts.overflows).toBe(true);
            expect(facts.elements.selectors).toStrictEqual(["body > main > h1.long"]);
        });

        it("passes a page whose only wide parts are a data table, code, and a box that scrolls on its own", async () => {
            const facts = await reflowOf("/reflow-pass");

            expect(facts.overflows).toBe(false);
            expect(facts.elements.selectors).toStrictEqual([]);
        });

        it("reports fixed-width content of 1200 pixels", async () => {
            const facts = await reflowOf("/reflow-1200");

            expect(facts.overflows).toBe(true);
            expect(facts.elements.selectors).toStrictEqual(["body > main > div.fixed"]);
        });

        it("passes a plain page", async () => {
            const facts = await reflowOf("/focus-pass");

            expect(facts.overflows).toBe(false);
        });
    });

    describe("text spacing", () => {
        it("reports text that is cut off once the spacing is raised, and was not before", async () => {
            const facts = await spacingOf("/spacing-fail");

            expect(facts.clipped.count).toBe(1);
            expect(facts.clipped.selectors).toStrictEqual(["body > main > div.box"]);
        });

        it("leaves out text for screen readers, text with an ellipsis and a box that scrolls", async () => {
            const facts = await spacingOf("/spacing-pass");

            expect(facts.clipped.count).toBe(0);
        });

        it("works on a page whose policy refuses inline styles, and puts the page back as it was", async () => {
            const facts = await spacingOf("/spacing-csp");

            expect(facts.clipped.count).toBe(1);
        });
    });

    describe("keyboard focus", () => {
        it("passes a page with the browser's own focus ring and no trap", async () => {
            const facts = await focusOf("/focus-pass");

            expect(facts.trap).toBeUndefined();
            expect(facts.hidden.count).toBe(0);
            expect(facts.notVisible.count).toBe(0);
            expect(facts.jumps.count).toBe(0);
            expect(facts.presses).toBeGreaterThanOrEqual(7);
        });

        it("does not call it a trap when Tab wraps to the first element of a short page", async () => {
            const facts = await focusOf("/focus-short");

            expect(facts.trap).toBeUndefined();
            expect(facts.presses).toBeLessThan(60);
        });

        it("reports focus that Tab cannot move on", async () => {
            const facts = await focusOf("/focus-trap");

            expect(facts.trap).toBe("#stuck");
        });

        it("reports a loop outside a dialog, and none inside one", async () => {
            const loop = await focusOf("/focus-loop");
            const dialog = await focusOf("/focus-dialog");

            expect(loop.trap).toBeDefined();
            expect(dialog.trap).toBeUndefined();
        });

        it("follows focus into an open shadow root, and does not take three presses on a closed one for a trap", async () => {
            const open = await focusOf("/focus-shadow-open");
            const closed = await focusOf("/focus-shadow-closed");

            expect(open.trap).toBeUndefined();
            // The three controls inside the root are reached and none of them shows focus.
            expect(open.notVisible.count).toBe(3);
            expect(closed.trap).toBeUndefined();
            expect(closed.notVisible.count).toBe(0);
            expect(closed.hidden.count).toBe(0);
        });

        it("does not judge a page whose only focus is held by a dialog, and says why", async () => {
            const probes = await probesOf("/focus-dialog-only");

            expect(probes.focus).toStrictEqual({ reason: "dialog-open", state: "not-tested" });
            expect(probes.reflow.state).toBe("done");
            expect(probes.spacing.state).toBe("done");
        });

        it("reports controls whose look does not change with focus, and passes ones that do", async () => {
            const bare = await focusOf("/focus-nostyle");
            const styled = await focusOf("/focus-styled");

            expect(bare.notVisible.count).toBe(2);
            expect(styled.notVisible.count).toBe(0);
        });

        it("reports focus on an element that cannot be seen, and passes a skip link that moves into view", async () => {
            const facts = await focusOf("/focus-hidden");

            expect(facts.hidden.count).toBe(2);
            expect(facts.hidden.selectors.join(" ")).not.toContain("skip");
        });

        it("reports focus that jumps back up by more than a screen", async () => {
            const facts = await focusOf("/focus-jump");

            expect(facts.jumps.count).toBe(1);
        });
    });

    describe("what Tab does not reach, and the order against the way the page reads", () => {
        it("finds nothing on a page where everything is reached: a header row, a sidebar, a form, footer columns, and what is left out of the order on purpose", async () => {
            const facts = await focusOf("/keyboard-clean");

            expect(facts.unreachable).toStrictEqual({ count: 0, selectors: [] });
            expect(facts.visualOrder).toStrictEqual({ count: 0, selectors: [] });
            expect(facts.jumps.count).toBe(0);
            expect(facts.hidden.count).toBe(0);
            expect(facts.notVisible.count).toBe(0);
            expect(facts.trap).toBeUndefined();
        });

        it("names a div that acts as a button and a link without a target, and not a control that is reached or a card around a link", async () => {
            const facts = await focusOf("/keyboard-unreachable");

            expect(facts.unreachable?.count).toBe(2);
            expect(facts.unreachable?.selectors).toStrictEqual(["#menu", "body > main > p > a.close"]);
        });

        it("does not judge what Tab did not reach when the walk was cut off, or held by a dialog or a loop", async () => {
            expect((await focusOf("/keyboard-long")).unreachable).toBeUndefined();
            expect((await focusOf("/focus-dialog")).unreachable).toBeUndefined();
            expect((await focusOf("/focus-loop")).unreachable).toBeUndefined();
            expect((await focusOf("/focus-trap")).unreachable).toBeUndefined();
        });

        it("names the elements that CSS puts against the order of the HTML, and leaves a plain page alone", async () => {
            const facts = await focusOf("/focus-order-css");

            expect(facts.visualOrder?.count).toBe(2);
            expect((await focusOf("/focus-pass")).visualOrder?.count).toBe(0);
        });
    });

    describe("time", () => {
        it("gives timeout for the probe that ran out, never an empty result, and keeps what the quick probes found", async () => {
            const probes = await probesOf("/slow", 1500);

            expect(probes.focus).toStrictEqual({ reason: "timeout", state: "not-tested" });
            expect(probes.spacing.state).toBe("done");
            expect(probes.reflow.state).toBe("done");
        }, 60_000);

        it("keeps what axe found, leaves the page out of the probe's judged list and reports it as not tested", async () => {
            const httpScan = (): HttpScan => {
                return {
                    origin,
                    pages: [
                        {
                            body: FIXTURES["/slow"]?.body ?? "",
                            finalUrl: `${origin}/slow`,
                            headers: { ...HTML_HEADERS },
                            role: "start",
                            status: 200,
                            url: `${origin}/slow`,
                        },
                    ],
                };
            };
            const source = createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 });
            const outcome = await scanSample(
                origin,
                {},
                {
                    allow: (host) => host === "127.0.0.1",
                    budgetMs: 60_000,
                    load: async () => httpScan(),
                    probeCapMs: 1200,
                    settleMs: 100,
                    source,
                },
            );

            const scan = scanOf(outcome);
            const scanned = scan.pages[0];

            expect(scanned?.state).toBe("scanned");
            expect(scanned?.baseline.ruleIds.length).toBeGreaterThan(10);
            expect(scanned?.probes?.focus).toMatchObject({ reason: "timeout", state: "not-tested" });
            expect(scanned?.probes?.spacing.state).toBe("done");

            const findings = runRules(accessibilityRules, scan);

            expect(findings.filter((finding) => finding.ruleId.startsWith("a11y-focus") || finding.ruleId === "a11y-reflow-horizontal-scroll")).toStrictEqual(
                [],
            );
            expect(
                findings.filter((finding) => finding.ruleId === "a11y-probe-not-run").map((finding) => [finding.state, finding.values.reason]),
            ).toStrictEqual([["not-tested", "timeout"]]);
            // The quick probes finished on the page, so their findings settle there; the focus probe's do not.
            expect(judgedByRule(scan)).toStrictEqual({
                "a11y-focus-hidden-element": [],
                "a11y-focus-not-visible": [],
                "a11y-focus-order-jump": [],
                "a11y-focus-order-visual": [],
                "a11y-focus-trap": [],
                "a11y-keyboard-unreachable": [],
                "a11y-reflow-horizontal-scroll": [`${origin}/slow`],
                "a11y-text-spacing-clipped": [`${origin}/slow`],
            });
        }, 120_000);

        it("runs the probes on the start page by default, and none when they are off", async () => {
            const httpScan = (): HttpScan => {
                return {
                    origin,
                    pages: [
                        {
                            body: FIXTURES["/"]?.body ?? "",
                            finalUrl: `${origin}/`,
                            headers: { ...HTML_HEADERS },
                            role: "start",
                            status: 200,
                            url: `${origin}/`,
                        },
                    ],
                };
            };
            const source = createBrowserSource({ env: {}, findBrowser: () => chromiumPath, isProd: false, timeoutMs: 25_000 });
            const options = { allow: (host: string): boolean => host === "127.0.0.1", budgetMs: 90_000, load: async () => httpScan(), settleMs: 100, source };
            const on = await scanSample(origin, {}, options);
            const off = await scanSample(origin, {}, { ...options, probes: false });
            const none = await scanSample(origin, {}, { ...options, probePages: 0 });

            expect(
                on.ok && on.scan.pages.map((entry) => [entry.state, entry.probes?.focus.state, entry.probes?.reflow.state, entry.probes?.spacing.state]),
            ).toStrictEqual([["scanned", "done", "done", "done"]]);
            expect(off.ok && off.scan.pages.map((entry) => entry.probes)).toStrictEqual([undefined]);
            expect(none.ok && none.scan.pages.map((entry) => entry.probes)).toStrictEqual([undefined]);
        }, 240_000);
    });
});
