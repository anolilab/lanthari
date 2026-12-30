import { describe, expect, it } from "vitest";

import { areaContext } from "@/lib/site-check/legal-area";
import type { AiFilesProbe, AiProbedFile, HttpScan } from "@/lib/site-check/http-types";
import crawlerVisit from "@/lib/site-check/rules/ai/crawler-visit";
import llmsTxt from "@/lib/site-check/rules/ai/llms-txt";
import markdownAnswer from "@/lib/site-check/rules/ai/markdown-answer";
import pageNotQuotable from "@/lib/site-check/rules/ai/page-not-quotable";
import aiRules from "@/lib/site-check/rules/ai/registry";
import rightsContradiction from "@/lib/site-check/rules/ai/rights-contradiction";
import rightsSignals from "@/lib/site-check/rules/ai/rights-signals";
import textNeedsScript from "@/lib/site-check/rules/ai/text-needs-script";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { goodHtml, ORIGIN, page, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";

const probe = (entries: Partial<Record<AiProbedFile["kind"], Partial<AiProbedFile>>> = {}): AiFilesProbe => {
    return {
        entries: (["llms-txt", "markdown", "tdmrep"] as const).map((kind): AiProbedFile => {
            return {
                kind,
                outcome: "absent",
                path: kind === "markdown" ? `${ORIGIN}/` : `${ORIGIN}${kind === "llms-txt" ? "/llms.txt" : "/.well-known/tdmrep.json"}`,
                ...entries[kind],
            };
        }),
        origin: ORIGIN,
    };
};

const robots = (body: string, status = 200) =>
    page(body, { finalUrl: `${ORIGIN}/robots.txt`, headers: { "content-type": "text/plain" }, role: "robots", status, url: `${ORIGIN}/robots.txt` });

const verified = (pages = [pageAt("/", goodHtml())], extra: Partial<HttpScan> = {}): HttpScan =>
    scan(pages, { aiFiles: probe(), browserText: { page: `${ORIGIN}/`, textLength: 100 }, ...extra });

const run = <T extends (typeof aiRules)[number]>(rule: T, input: HttpScan, context = areaContext()) => runRules([rule], input, context);

describe("the rules of the group ai", () => {
    it("have texts in both languages whose placeholders are filled, and name the group", () => {
        const samples: Record<string, Record<string, number | string>[]> = {
            "ai-agent-file-invalid": [
                { field: "issuer", member: 1, name: "n", url: ORIGIN },
                { field: "", member: 0, name: "n", url: ORIGIN },
            ],
            "ai-agent-file-secret": [{ kind: "GitHub token", url: ORIGIN }],
            "ai-agent-files-disagree": [{ member: "issuer", name: "n", origin: ORIGIN, url: ORIGIN }],
            "ai-agent-interfaces": [
                { files: "", moved: 0, none: 1, redirects: "" },
                { files: " a.", moved: 1, none: 0, redirects: " b." },
            ],
            "ai-crawler-visit": [
                {
                    allIn: 1,
                    dateDe: "23.12.2026",
                    dateEn: "23 December 2026",
                    hasLetIn: 1,
                    hasNotAsked: 0,
                    hasTurned: 0,
                    hasUnjudged: 0,
                    letIn: "OAI-SearchBot, PerplexityBot",
                    notAsked: "",
                    turned: 0,
                    turnedAway: "",
                    undecided: 0,
                    unjudged: "",
                },
                {
                    allIn: 0,
                    dateDe: "1.1.2027",
                    dateEn: "1 January 2027",
                    hasLetIn: 1,
                    hasNotAsked: 1,
                    hasTurned: 1,
                    hasUnjudged: 1,
                    letIn: "a",
                    notAsked: "b",
                    turned: 1,
                    turnedAway: "c",
                    undecided: 0,
                    unjudged: "d",
                },
            ],
            "ai-skill-digest-mismatch": [{ url: ORIGIN }],
            "ai-llms-txt": [
                { broken: 1, present: 1, url: `${ORIGIN}/llms.txt` },
                { broken: 0, present: 0, url: `${ORIGIN}/llms.txt` },
            ],
            "ai-markdown-answer": [
                { error: 1, offered: 0, status: "406", url: ORIGIN },
                { error: 0, offered: 1, status: "–", url: ORIGIN },
            ],
            "ai-page-not-quotable": [{ directive: "noindex", url: ORIGIN }],
            "ai-rights-contradiction": [{ allow: "a", deny: "b" }],
            "ai-rights-signals": [{ blocked: "GPTBot", signals: "tdmrep.json" }],
            "ai-text-needs-script": [{ browserLength: 2000, htmlLength: 10, url: ORIGIN }],
        };

        for (const rule of aiRules) {
            expect(rule.group).toBe("ai");
            expect(rule.id.startsWith("ai-")).toBe(true);
            expect(catalogProblems(rule, samples[rule.id] ?? []), rule.id).toStrictEqual([]);
        }
    });

    it("do not address the reader with du or Sie, as the neighbouring rules do not", () => {
        for (const rule of aiRules) {
            for (const field of ["observation", "recommendation", "title"] as const) {
                expect(rule.messages.de[field], `${rule.id} ${field}`).not.toMatch(/\b(?:du|dein\w*|Sie|Ihr\w*|Ihnen)\b/);
            }
        }
    });

    it("mark only the rights rules and the key in a public file for legal review, and have them say a person decides", () => {
        expect(
            aiRules
                .filter((rule) => rule.needsLegalReview)
                .map((rule) => rule.id)
                .sort(),
        ).toStrictEqual(["ai-agent-file-secret", "ai-rights-contradiction", "ai-rights-signals"]);
        expect(rightsContradiction.fix?.requiresHumanReview).toBe(true);
    });

    it("never say whether a reservation of rights is valid, and name the referral of the Bundesgerichtshof", () => {
        for (const rule of [rightsSignals, rightsContradiction]) {
            expect(rule.messages.de.observation).toContain("I ZR 281/25");
            expect(rule.messages.en.observation).toContain("I ZR 281/25");
            expect(rule.messages.de.observation + rule.messages.en.observation).not.toMatch(
                /unwirksam|nicht wirksam|rechtswidrig|ist gültig|is invalid|is unlawful|is legally valid/,
            );
            expect(rule.basis.some((entry) => entry.kind === "statute")).toBe(false);
        }
    });

    it("say nothing in a scan the probe did not run for (the free check)", () => {
        const free = scan([pageAt("/", goodHtml())]);

        for (const rule of aiRules) {
            expect(run(rule, free), rule.id).toStrictEqual([]);
        }
    });
});

describe("ai-llms-txt", () => {
    it("says a missing file is information and no finding", () => {
        expect(run(llmsTxt, verified())).toMatchObject([{ severity: "ok", state: "ok", values: { broken: 0, present: 0, url: `${ORIGIN}/llms.txt` } }]);
    });

    it("says a file that is there is information", () => {
        expect(run(llmsTxt, verified([pageAt("/", goodHtml())], { aiFiles: probe({ "llms-txt": { outcome: "found" } }) }))).toMatchObject([
            { severity: "ok", state: "ok", values: { present: 1 } },
        ]);
    });

    it("is low only for a file that exists and is broken", () => {
        expect(
            run(llmsTxt, verified([pageAt("/", goodHtml())], { aiFiles: probe({ "llms-txt": { facts: { broken: true }, outcome: "found" } }) })),
        ).toMatchObject([{ severity: "low", state: "found", values: { broken: 1, present: 1 } }]);
    });

    it("carries the row of a probe that did not run, and the rows of the requests it could not judge, naming their addresses", () => {
        expect(run(llmsTxt, verified([pageAt("/", goodHtml())], { aiFiles: { reason: "deadline" } }))).toMatchObject([
            { state: "not-tested", values: { reason: "deadline" } },
        ]);

        expect(
            run(llmsTxt, verified([pageAt("/", goodHtml())], { aiFiles: probe({ "llms-txt": { outcome: "not-tested", reason: "rate-limited" } }) })),
        ).toMatchObject([{ state: "not-tested", values: { addresses: `${ORIGIN}/llms.txt`, reason: "rate-limited" } }]);
        // The request of another rule is that rule's row.
        expect(
            run(llmsTxt, verified([pageAt("/", goodHtml())], { aiFiles: probe({ tdmrep: { outcome: "not-tested", reason: "rate-limited" } }) })),
        ).toMatchObject([{ state: "ok" }]);
    });

    it("is judged the same in every legal area", () => {
        for (const area of ["de", "at", "ch"] as const) {
            expect(
                run(llmsTxt, verified(), areaContext({ area })).map((result) => result.state),
                area,
            ).toStrictEqual(["ok"]);
        }
    });
});

describe("ai-markdown-answer", () => {
    it("is information when Markdown is offered or not", () => {
        expect(run(markdownAnswer, verified([pageAt("/", goodHtml())], { aiFiles: probe({ markdown: { outcome: "found" } }) }))).toMatchObject([
            { severity: "ok", values: { offered: 1 } },
        ]);
        expect(run(markdownAnswer, verified())).toMatchObject([{ severity: "ok", values: { offered: 0 } }]);
    });

    it("is low when the request is turned down with an error while the page works, and does not call that a violation", () => {
        expect(
            run(markdownAnswer, verified([pageAt("/", goodHtml())], { aiFiles: probe({ markdown: { facts: { status: 406 }, outcome: "found" } }) })),
        ).toMatchObject([{ severity: "low", state: "found", values: { error: 1, status: "406" } }]);
        expect(markdownAnswer.messages.de.observation + markdownAnswer.messages.en.observation).not.toMatch(/Verstoß|violation/i);
    });

    it("says not tested, with its own address, when the request could not be judged", () => {
        expect(
            run(markdownAnswer, verified([pageAt("/", goodHtml())], { aiFiles: probe({ markdown: { outcome: "not-tested", reason: "challenge-page" } }) })),
        ).toMatchObject([{ state: "not-tested", values: { addresses: `${ORIGIN}/`, reason: "challenge-page" } }]);
    });
});

describe("ai-page-not-quotable", () => {
    const noindex = '<meta name="robots" content="noindex">';

    it("is medium for the start page and low for a page of the navigation", () => {
        const input = verified([pageAt("/", goodHtml(noindex)), pageAt("/leistungen", goodHtml('<meta name="robots" content="nosnippet">'))]);

        expect(run(pageNotQuotable, input)).toMatchObject([
            { page: `${ORIGIN}/`, severity: "medium", values: { directive: "noindex" } },
            { page: `${ORIGIN}/leistungen`, severity: "low", values: { directive: "nosnippet" } },
        ]);
    });

    it("says nothing of a noindex on a page of the navigation, which a sign-in or cart page carries on purpose", () => {
        expect(
            run(pageNotQuotable, verified([pageAt("/", goodHtml()), pageAt("/login", goodHtml(noindex)), pageAt("/warenkorb", goodHtml(noindex))])),
        ).toStrictEqual([]);
    });

    it("reads max-snippet:0 and an X-Robots-Tag header, and not a header for another crawler", () => {
        expect(
            run(pageNotQuotable, verified([pageAt("/", goodHtml('<meta name="robots" content="max-snippet:0">'))])).map((result) => result.values.directive),
        ).toStrictEqual(["nosnippet"]);
        expect(
            run(pageNotQuotable, verified([pageAt("/", goodHtml(), { headers: { "content-type": "text/html", "x-robots-tag": "nosnippet" } })])).map(
                (result) => result.values.directive,
            ),
        ).toStrictEqual(["nosnippet"]);
        expect(
            run(pageNotQuotable, verified([pageAt("/", goodHtml(), { headers: { "content-type": "text/html", "x-robots-tag": "bingbot: noindex" } })])),
        ).toStrictEqual([]);
        expect(run(pageNotQuotable, verified([pageAt("/", goodHtml('<meta name="robots" content="max-snippet:50">'))]))).toStrictEqual([]);
    });

    it("leaves a noindex page the sitemap lists to seo-noindex-in-sitemap, and still speaks of a nosnippet one", () => {
        const listed = { sitemapUrls: [`${ORIGIN}/`] };

        expect(run(pageNotQuotable, verified([pageAt("/", goodHtml(noindex))], listed))).toStrictEqual([]);
        expect(
            run(pageNotQuotable, verified([pageAt("/", goodHtml('<meta name="robots" content="noindex, nosnippet">'))], listed)).map(
                (result) => result.values.directive,
            ),
        ).toStrictEqual(["nosnippet"]);
    });

    it("leaves legal pages and pages that were not read out", () => {
        const legal = pageAt("/impressum", goodHtml(noindex), { role: "legal" });
        const gone = pageAt("/weg", goodHtml(noindex), { status: 404 });

        expect(run(pageNotQuotable, verified([pageAt("/", goodHtml()), legal, gone]))).toStrictEqual([]);
        // The same address read as a navigation page and as a legal page is a legal page.
        expect(run(pageNotQuotable, verified([pageAt("/", goodHtml()), pageAt("/impressum", goodHtml(noindex)), legal]))).toStrictEqual([]);
    });
});

describe("ai-text-needs-script", () => {
    const shell = '<!doctype html><html lang="de"><head><title>App</title><script src="/app.js"></script></head><body><div id="root"></div></body></html>';
    const browser = (textLength: number) => ({ page: `${ORIGIN}/`, textLength });

    it("finds a start page with an empty mount point, a script and much more text in the browser", () => {
        const results = run(textNeedsScript, verified([pageAt("/", shell)], { browserText: browser(3000) }));

        expect(results).toMatchObject([{ page: `${ORIGIN}/`, state: "found", values: { browserLength: 3000, url: `${ORIGIN}/` } }]);
        expect(textNeedsScript.kind).toBe("heuristic");
        expect(textNeedsScript.severity).toBe("low");
    });

    it("finds nothing when the HTML holds the text, the browser shows little, or no script builds the page", () => {
        const withText =
            '<!doctype html><html lang="de"><head><title>App</title><script src="/app.js"></script></head><body><div id="root"><h1>Willkommen</h1></div></body></html>';
        const noScript = '<!doctype html><html lang="de"><head><title>App</title></head><body><div id="root"></div></body></html>';

        expect(run(textNeedsScript, verified([pageAt("/", withText)], { browserText: browser(3000) }))).toStrictEqual([]);
        expect(run(textNeedsScript, verified([pageAt("/", shell)], { browserText: browser(300) }))).toStrictEqual([]);
        expect(run(textNeedsScript, verified([pageAt("/", noScript)], { browserText: browser(3000) }))).toStrictEqual([]);
    });

    it("is not tested, never silent, without a usable browser result", () => {
        expect(run(textNeedsScript, verified([pageAt("/", shell)], { browserText: { reason: "browser-unavailable" } }))).toMatchObject([
            { state: "not-tested", values: { reason: "browser-unavailable" } },
        ]);
        expect(run(textNeedsScript, verified([pageAt("/", shell)], { browserText: undefined }))).toMatchObject([
            { state: "not-tested", values: { reason: "browser-unavailable" } },
        ]);
        expect(run(textNeedsScript, verified([], {}))).toMatchObject([{ state: "not-tested", values: { reason: "start-page" } }]);
    });

    it("says that the operators do not document it, and gives the measurement of December 2024 as a measurement", () => {
        const text = textNeedsScript.messages.de.observation + textNeedsScript.messages.en.observation;

        expect(text).toContain("dokumentieren ihre Betreiber nicht");
        expect(text).toContain("December 2024");
        expect(text).toContain("keine Zusage");
        expect(textNeedsScript.basis.map((entry) => entry.url)).toContain("https://vercel.com/blog/the-rise-of-the-ai-crawler");
    });
});

const withTdm = (rules: { location: string; reservation: 0 | 1 }[]) =>
    probe({ tdmrep: { facts: { reservation: rules.find((rule) => rule.location === "/")?.reservation }, outcome: "found" } });

describe("ai-rights-signals", () => {
    it("lists the explicit signals of the robots.txt, the headers and the reservation file", () => {
        const input = verified(
            [
                pageAt("/", goodHtml(), { headers: { "content-type": "text/html", "content-usage": "train-ai=n", "tdm-reservation": "1" } }),
                robots("User-agent: *\nContent-Signal: ai-train=no, search=yes\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n"),
            ],
            { aiFiles: withTdm([{ location: "/", reservation: 1 }]) },
        );
        const [result] = run(rightsSignals, input);

        expect(result).toMatchObject({ severity: "ok", state: "ok" });
        expect(String(result?.values.signals)).toContain("Content-Signal (robots.txt)");
        expect(String(result?.values.signals)).toContain("Content-Usage (Header)");
        expect(String(result?.values.signals)).toContain("tdm-reservation (Header)");
        expect(String(result?.values.signals)).toContain("tdmrep.json");
        expect(result?.values.blocked).toBe("GPTBot");
    });

    it("says there is nothing when the site states nothing, and counts neither a missing signal nor a robots.txt that blocks nobody as a statement", () => {
        expect(run(rightsSignals, verified([pageAt("/", goodHtml()), robots("User-agent: *\nDisallow:\n")])).map((result) => result.values)).toStrictEqual([
            { blocked: "–", signals: "–" },
        ]);
    });

    it("says not tested when the reservation file could not be judged, and when the robots.txt cannot be read", () => {
        const untested = verified([pageAt("/", goodHtml())], { aiFiles: probe({ tdmrep: { outcome: "not-tested", reason: "rate-limited" } }) });

        expect(run(rightsSignals, untested)).toMatchObject([
            { state: "not-tested", values: { addresses: `${ORIGIN}/.well-known/tdmrep.json`, reason: "rate-limited" } },
        ]);
        expect(run(rightsContradiction, untested)).toStrictEqual([]);
        expect(run(rightsSignals, verified([pageAt("/", goodHtml()), robots("", 503)]))).toMatchObject([{ state: "not-tested", values: { reason: "error" } }]);
    });
});

describe("ai-rights-contradiction", () => {
    it("finds a Content-Signal that says yes against a Content-Usage header that says no", () => {
        const input = verified([
            pageAt("/", goodHtml(), { headers: { "content-type": "text/html", "content-usage": "train-ai=n" } }),
            robots("User-agent: *\nContent-Signal: ai-train=yes\nAllow: /\n"),
        ]);

        expect(run(rightsContradiction, input)).toMatchObject([
            { state: "found", values: { allow: "Content-Signal (robots.txt): ai-train=yes", deny: "Content-Usage (Header): train-ai=n" } },
        ]);
    });

    it("does not take the block of a named crawler next to a signal for every crawler as a contradiction, and lists the block in the signals", () => {
        const input = verified([pageAt("/", goodHtml()), robots("User-agent: *\nContent-Signal: ai-train=yes\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n")]);

        expect(run(rightsContradiction, input)).toStrictEqual([]);
        expect(run(rightsSignals, input)[0]?.values.blocked).toBe("GPTBot");
    });

    it("finds Content-Usage in the robots.txt against a reservation, and a reservation of 0 against a Content-Signal that says no", () => {
        const reserved = verified([pageAt("/", goodHtml()), robots("User-agent: *\nContent-Usage: train-ai=y\n")], {
            aiFiles: withTdm([{ location: "/", reservation: 1 }]),
        });
        const free = verified([pageAt("/", goodHtml()), robots("User-agent: *\nContent-Signal: ai-train=no\n")], {
            aiFiles: withTdm([{ location: "/", reservation: 0 }]),
        });

        expect(run(rightsContradiction, reserved).map((result) => result.values)).toStrictEqual([
            { allow: "Content-Usage (robots.txt): train-ai=y", deny: "tdm-reservation: 1" },
        ]);
        expect(run(rightsContradiction, free).map((result) => result.values)).toStrictEqual([
            { allow: "tdm-reservation: 0", deny: "Content-Signal (robots.txt): ai-train=no" },
        ]);
    });

    it("lets the header of the reservation override the file, and the meta tag override both: only the winner is a statement", () => {
        const header = verified(
            [
                pageAt("/", goodHtml(), { headers: { "content-type": "text/html", "tdm-reservation": "0" } }),
                robots("User-agent: *\nContent-Signal: ai-train=no\n"),
            ],
            { aiFiles: withTdm([{ location: "/", reservation: 1 }]) },
        );
        const meta = verified(
            [
                pageAt("/", goodHtml('<meta name="tdm-reservation" content="1">'), { headers: { "content-type": "text/html", "tdm-reservation": "0" } }),
                robots("User-agent: *\nContent-Signal: ai-train=yes\n"),
            ],
            { aiFiles: withTdm([{ location: "/", reservation: 0 }]) },
        );

        // The header says 0 over the file's 1, so the statement is "not reserved": it contradicts the Content-Signal that says no.
        expect(run(rightsContradiction, header).map((result) => result.values.allow)).toStrictEqual(["tdm-reservation: 0"]);
        // The meta tag says 1 over both, so the statement is "reserved": it contradicts the Content-Signal that says yes.
        expect(run(rightsContradiction, meta).map((result) => result.values.deny)).toStrictEqual(["tdm-reservation: 1"]);
    });

    it("names a contradiction once, however often the file repeats its lines", () => {
        const input = verified([
            pageAt("/", goodHtml()),
            robots("User-agent: *\nContent-Signal: ai-train=yes\nContent-Usage: train-ai=n\nAllow: /\n".repeat(50)),
        ]);

        expect(run(rightsContradiction, input)).toHaveLength(1);
    });

    it("finds nothing in what is no explicit statement", () => {
        // The group for every crawler, an allow by default, a missing signal and a reservation file without a matching rule.
        const quiet = verified([pageAt("/", goodHtml()), robots("User-agent: *\nDisallow: /\n")], {
            aiFiles: withTdm([{ location: "/blog/", reservation: 1 }]),
        });
        const onlyOne = verified([pageAt("/", goodHtml()), robots("User-agent: *\nContent-Signal: ai-train=yes\nAllow: /\n")]);

        expect(run(rightsContradiction, quiet)).toStrictEqual([]);
        expect(run(rightsContradiction, onlyOne)).toStrictEqual([]);
    });

    it("takes a Content-Usage line for another path as no statement about the whole site", () => {
        const input = verified([pageAt("/", goodHtml()), robots("User-agent: *\nContent-Usage: /archiv train-ai=y\n\nUser-agent: GPTBot\nDisallow: /\n")]);

        expect(run(rightsContradiction, input)).toStrictEqual([]);
    });

    it("runs in Germany and Austria and is left out for Switzerland, whose law was not read", () => {
        const input = verified([
            pageAt("/", goodHtml(), { headers: { "content-type": "text/html", "content-usage": "train-ai=n" } }),
            robots("User-agent: *\nContent-Signal: ai-train=yes\n"),
        ]);

        for (const [area, state] of [
            ["de", "found"],
            ["at", "found"],
            ["ch", "not-applicable"],
        ] as const) {
            expect(
                run(rightsContradiction, input, areaContext({ area })).map((result) => result.state),
                area,
            ).toStrictEqual([state]);
        }
    });
});

describe("ai-crawler-visit", () => {
    const AT = Date.UTC(2026, 11, 23, 10);
    const withVisit = (outcomes: { crawler: string; outcome: "let-in" | "not-asked" | "turned-away" | "unjudged" }[]) =>
        verified(undefined, { crawlerVisit: { at: AT, outcomes } });

    it("gives no row before a visit was made, and none in a scan without the group (the free check)", () => {
        expect(run(crawlerVisit, verified())).toStrictEqual([]);
        expect(run(crawlerVisit, scan([pageAt("/", goodHtml())]))).toStrictEqual([]);
    });

    it("is one row with the severity ok and the date of the visit, for a visit that let both in", () => {
        const results = run(
            crawlerVisit,
            withVisit([
                { crawler: "OAI-SearchBot", outcome: "let-in" },
                { crawler: "PerplexityBot", outcome: "let-in" },
            ]),
        );

        expect(results).toMatchObject([
            {
                severity: "ok",
                state: "ok",
                values: { allIn: 1, dateDe: "23.12.2026", dateEn: "23 December 2026", letIn: "OAI-SearchBot, PerplexityBot", turned: 0, undecided: 0 },
            },
        ]);
    });

    it("is one row with the severity ok when a crawler was turned away, and names it", () => {
        const results = run(
            crawlerVisit,
            withVisit([
                { crawler: "OAI-SearchBot", outcome: "turned-away" },
                { crawler: "PerplexityBot", outcome: "let-in" },
            ]),
        );

        expect(results).toMatchObject([
            { severity: "ok", state: "ok", values: { allIn: 0, hasTurned: 1, turned: 1, turnedAway: "OAI-SearchBot", letIn: "PerplexityBot" } },
        ]);
    });

    it("is one row with the severity ok when the visit could not be judged, never a not tested row", () => {
        const results = run(
            crawlerVisit,
            withVisit([
                { crawler: "OAI-SearchBot", outcome: "unjudged" },
                { crawler: "PerplexityBot", outcome: "unjudged" },
            ]),
        );

        expect(results).toMatchObject([
            { severity: "ok", state: "ok", values: { allIn: 0, turned: 0, undecided: 1, unjudged: "OAI-SearchBot, PerplexityBot" } },
        ]);
    });

    it("names a crawler the robots.txt closes, and counts the rest as asked", () => {
        const results = run(
            crawlerVisit,
            withVisit([
                { crawler: "OAI-SearchBot", outcome: "not-asked" },
                { crawler: "PerplexityBot", outcome: "let-in" },
            ]),
        );

        expect(results).toMatchObject([{ values: { allIn: 1, hasNotAsked: 1, notAsked: "OAI-SearchBot" } }]);
    });

    it("is never a finding and never a gap, in every area, and says what the visit is and is not", () => {
        expect(crawlerVisit.severity).toBe("ok");
        expect(crawlerVisit.kind).toBe("heuristic");
        expect(crawlerVisit.fix).toBeUndefined();

        for (const area of ["at", "ch", "de"] as const) {
            const states = run(crawlerVisit, withVisit([{ crawler: "OAI-SearchBot", outcome: "turned-away" }]), areaContext({ area })).map((result) => [
                result.state,
                result.severity,
            ]);

            expect(states, area).toStrictEqual([["ok", "ok"]]);
        }

        const de = crawlerVisit.messages.de.observation;
        const en = crawlerVisit.messages.en.observation;

        expect(de).toContain("eigenen Adresse");
        expect(de).toContain("kein Beweis");
        expect(de).toContain("normal");
        expect(en).toContain("own address");
        expect(en).toContain("no proof");
        expect(`${crawlerVisit.messages.de.recommendation} ${crawlerVisit.messages.en.recommendation}`).toContain("https://openai.com/searchbot.json");
        expect(`${crawlerVisit.messages.de.recommendation} ${crawlerVisit.messages.en.recommendation}`).toContain(
            "https://www.perplexity.ai/perplexitybot.json",
        );
    });
});
