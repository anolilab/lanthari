import type { ServerResponse } from "node:http";

import { FETCH_LIMITS } from "@/lib/site-check/fetch.server";
import { MAX_PAGE_LOADS_PER_ADDRESS } from "@/lib/site-check/capture/guard";
import { page } from "@/lib/site-check/reference/page";
import type { FullCheck } from "@/lib/site-check/reference/full-check";
import type { Handler } from "@/lib/site-check/reference/root-site";
import cookieRules from "@/lib/site-check/rules/cookies/registry";
import type { Group } from "@/lib/site-check/types";
import { CHECK_LIMIT_MS } from "@/server/check-limits";

/**
 * Sites for the time and deadline paths of a full check, each served from the root of a port of its own (`root-site.ts`), with the answer a correct
 * report gives. A public page cannot offer these: a check starts at a host root, and no public host is slow, loops or limits on request. Each site has a
 * line that says in words what is right (`expectation`), and checks written from that line, never from what the engine printed. A check the engine does
 * not meet is marked `unmet` with the reason: the test then expects it to fail, so it goes red the day the engine is fixed, and the report names it.
 */

interface Check {
    name: string;
    run: (outcome: FullCheck) => void;
    /** Set when the engine does not give this answer today: why, and that the engine is what is wrong. */
    unmet?: string;
}

interface FixtureSite {
    /** Checks of the report, besides the one every site has: the check ends within `CHECK_LIMIT_MS`. */
    checks: ReadonlyArray<Check>;
    description: string;
    /** What a correct report says, in one line a person can hold the fixture against. */
    expectation: string;
    handler: Handler;
    name: string;
    /** Pages of the site's page list to read besides the pages every check reads (the check's `budget`). */
    sample?: number;
}

/** The groups that say something about what a visitor sees; the technical group also judges the headers of whatever answered. */
const SITE_GROUPS: ReadonlyArray<Group> = ["accessibility", "consent", "legal-pages", "performance", "seo", "shop"];

/** The groups whose rules read the pages the scan loads over HTTP. */
const HTTP_GROUPS: ReadonlyArray<Group> = ["legal-pages", "seo", "technical"];

/** The reason codes of a group's "not tested" rows, each once. The method note says how the check works, not why a rule did not run, and `not-verified` says the probe of fixed paths is for verified domains only (these checks run as a free check does), so both are left out. */
const reasonsOf = ({ report }: FullCheck, groups: ReadonlyArray<Group>): string[] => [
    ...new Set(
        report.notTested
            .filter(
                ({ group, reasonCode, state }) =>
                    state === "not-tested" && reasonCode !== "method-note" && reasonCode !== "not-verified" && groups.includes(group),
            )
            .map(({ reasonCode }) => reasonCode ?? "(none)"),
    ),
];

/** The rules of a group that report a defect or a question for the owner. */
const claimsOf = ({ report }: FullCheck, groups: ReadonlyArray<Group>): string[] =>
    report.findings.filter(({ group }) => groups.includes(group)).map(({ ruleId, state }) => `${ruleId}:${state}`);

const must = (condition: boolean, message: string): void => {
    if (!condition) {
        throw new Error(message);
    }
};

const onlyReasons = (outcome: FullCheck, groups: ReadonlyArray<Group>, allowed: ReadonlyArray<string>): void => {
    const unexpected = reasonsOf(outcome, groups).filter((reason) => !allowed.includes(reason));

    must(unexpected.length === 0, `${groups.join("+")} rows are not tested for ${unexpected.join(", ")}, not only for ${allowed.join(", ")}`);
};

const saysNothingAbout = (outcome: FullCheck, groups: ReadonlyArray<Group>): void => {
    const claims = claimsOf(outcome, groups);

    must(claims.length === 0, `the report claims ${claims.join(", ")}`);
};

const robots = (response: ServerResponse): void => {
    response.writeHead(200, { "Content-Type": "text/plain" }).end("User-agent: *\nAllow: /\n");
};

const html = (response: ServerResponse, body: string, status = 200, headers: Record<string, string> = {}): void => {
    response.writeHead(status, { "Content-Type": "text/html; charset=utf-8", ...headers }).end(body);
};

/** A page of the site that is not the start page: it carries the links to the imprint and the privacy policy that every page of a correct site has. */
const plain = (title: string): string =>
    `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${title}</title></head><body><header><a href="/impressum">Impressum</a> | <a href="/datenschutz">Datenschutz</a></header><h1>${title}</h1><p>Eine Seite.</p></body></html>`;

/** What a site that is only slow in one place answers everywhere else: quickly, with a plain page. */
const elsewhere: Handler = (request, response) => {
    if ((request.url ?? "").startsWith("/robots.txt")) {
        robots(response);

        return;
    }

    html(response, plain("Seite"));
};

const PAGES_LINKED = 12;
const PAGES_LISTED = 60;
/** Under the 10 second limit of one request, so that it is the check's own deadline that ends the scan and not a request timeout. */
const SLOW_PAGE_MS = 9000;

const linked = Array.from({ length: PAGES_LINKED }, (_, index) => `<a href="/seite-${String(index + 1)}">Seite ${String(index + 1)}</a>`).join(" ");
const sitemap = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Array.from({ length: PAGES_LISTED }, (_, index) => `<url><loc>ORIGIN/liste-${String(index + 1)}</loc></url>`).join("")}</urlset>`;

const CHALLENGE = `<!doctype html><title>Just a moment...</title><body><p>Checking your browser.</p></body>`;

const FIXTURE_SITES: ReadonlyArray<FixtureSite> = [
    {
        checks: [
            {
                name: "the consent states are captured through the address policy, and a correct page has nothing to fix",
                run: (outcome) => {
                    must(outcome.startLoaded, "the start page was not read");
                    must(reasonsOf(outcome, ["consent"]).length === 0, `consent is not tested for ${reasonsOf(outcome, ["consent"]).join(", ")}`);
                    must(
                        claimsOf(outcome, ["consent"]).sort().join(" ") === "consent-button-values:owner-question",
                        `the report claims ${claimsOf(outcome, ["consent"]).join(", ")}`,
                    );
                },
            },
        ],
        description: "The control: the correct banner page of the reference suite, answered at once, read by the whole check.",
        // Expect: all four consent states are captured and judged; the only consent row is the one that reports values for the owner; the same as the reference suite says of `correct`.
        expectation: "consent captured; only the button-values row and nothing to fix",
        handler: (request, response, { later, origin }) => {
            if (request.url === "/") {
                html(response, page(origin));

                return;
            }

            elsewhere(request, response, { later, origin });
        },
        name: "control-correct",
    },
    {
        checks: [
            {
                name: "the slow start page is read, and is never called clean",
                run: (outcome) => {
                    must(outcome.startLoaded, "the start page answered after 8 seconds, inside the limit of one request, and was not read");
                    must(
                        !outcome.report.fine.some(({ ruleId }) => ruleId === "performance-ttfb-slow"),
                        "a server that takes 8 seconds to answer is listed as fine",
                    );
                },
            },
            {
                name: "a correct page gets no consent finding however slow it is",
                run: (outcome) => {
                    must(
                        outcome.report.findings.filter(({ group }) => group === "consent").every(({ state }) => state === "owner-question"),
                        `the report claims ${claimsOf(outcome, ["consent"]).join(", ")}`,
                    );
                    onlyReasons(outcome, ["consent"], ["banner-wait-skipped", "deadline", "timeout"]);
                },
            },
        ],
        description: "The start page answers after eight seconds, on every load.",
        // Expect: the page is read (8 s is inside the 10 s limit of a request); the slowness is a finding or "not tested", never "fine"; the page itself is correct, so no consent finding; the check ends within the limit.
        expectation: "start page read; slow answer never fine; no consent finding; any consent state cut short is not tested for deadline or timeout",
        handler: (request, response, { later, origin }) => {
            if (request.url === "/") {
                later(8000, () => {
                    html(response, page(origin));
                });

                return;
            }

            elsewhere(request, response, { later, origin });
        },
        name: "start-page-8s",
    },
    {
        checks: [
            {
                name: "a banner that never arrives is not called absent",
                run: (outcome) => {
                    must(outcome.startLoaded, "the start page was not read");
                    must(claimsOf(outcome, ["consent"]).length === 0, `the report claims ${claimsOf(outcome, ["consent"]).join(", ")}`);
                    onlyReasons(outcome, ["consent"], ["banner-not-recognised", "banner-wait-skipped", "deadline", "timeout"]);
                    must(reasonsOf(outcome, ["consent"]).length > 0, "no consent rule says it was not tested");
                },
            },
        ],
        description: "The script of the consent tool never answers, so the page never finishes loading and the banner never appears.",
        // Expect: the start page is read over HTTP; consent says "not tested" (banner not recognised, or the time), and no consent finding and no question for the owner.
        expectation: "start page read; every consent rule not tested (banner-not-recognised, timeout or deadline); no consent finding",
        handler: (request, response, { later, origin }) => {
            if (request.url === "/") {
                html(response, page(origin, { banner: "none", toolScript: true }));

                return;
            }

            // No answer at all: the request stays open until the site is closed.
            if (request.url === "/cmp/cookiebot.js") {
                return;
            }

            elsewhere(request, response, { later, origin });
        },
        name: "consent-script-hangs",
    },
    {
        checks: [
            {
                name: "pages the time did not allow are not tested for the deadline",
                run: (outcome) => {
                    must(outcome.startLoaded, "the start page was not read");
                    must(reasonsOf(outcome, HTTP_GROUPS).includes("deadline"), "no row of the groups that read pages over HTTP says the time ran out");
                },
            },
            {
                name: "a page that was linked but not read in time is not called missing",
                run: (outcome) => {
                    const claims = claimsOf(outcome, ["legal-pages"]).filter((claim) => /-link-|unreachable/u.test(claim));

                    must(claims.length === 0, `the report claims ${claims.join(", ")}`);
                },
            },
            {
                name: "the page loads end at the scan's own deadline",
                run: ({ diagnostics }) => {
                    const span = diagnostics.timeline.find(({ phase }) => phase === "http-scan");
                    const scanMs = Number(diagnostics.notes["budgets"]?.["scanMs"]);

                    must(
                        span !== undefined && span.endMs - span.startMs <= scanMs + 2000,
                        `the page loads took ${String(span === undefined ? -1 : span.endMs - span.startMs)} ms of ${String(scanMs)}`,
                    );
                    must(scanMs <= FETCH_LIMITS.deadlineMs, "the scan was given more than its deadline");
                },
            },
        ],
        description: "The start page is quick and links twelve pages and the page list names sixty; every one of them answers after nine seconds.",
        // Expect: the scan ends at its deadline of 20 s; pages not read in time are "not tested" for the deadline and not "missing" or "unreachable"; the imprint and privacy links are on the start page, so they are not reported as not found.
        expectation: "scan ends at its deadline; unread pages are not tested for deadline; no 'link not found' for links that are there",
        handler: (request, response, { later, origin }) => {
            const path = request.url ?? "";

            if (path === "/") {
                html(response, page(origin).replace("</header>", ` ${linked}</header>`));
            } else if (path.startsWith("/robots.txt")) {
                robots(response);
            } else if (path.startsWith("/sitemap.xml")) {
                response.writeHead(200, { "Content-Type": "application/xml" }).end(sitemap.replaceAll("ORIGIN", origin));
            } else {
                later(SLOW_PAGE_MS, () => {
                    html(response, plain("Langsam"));
                });
            }
        },
        name: "every-page-slow",
        sample: 40,
    },
    {
        checks: [
            {
                name: "a start page that loops is not read and nothing is claimed about the site",
                run: (outcome) => {
                    must(!outcome.startLoaded, "a start page that only redirects was read");
                    saysNothingAbout(outcome, SITE_GROUPS);
                    must(reasonsOf(outcome, ["seo", "technical"]).includes("redirects"), "no rule says the redirects did not end");
                },
            },
            {
                name: "the browser steps say the page could not be loaded",
                run: (outcome) => {
                    onlyReasons(outcome, ["accessibility", "consent", "performance"], ["error", "redirects", "start-page"]);
                },
            },
            {
                name: "a start page that loops is asked for only as often as the redirect limit allows, by the page loader and the browsers together",
                run: ({ requests }) => {
                    const asked = (requests["/"] ?? 0) + (requests["/weiter"] ?? 0);

                    must(
                        asked <= FETCH_LIMITS.redirects + 1,
                        `the two addresses of the loop were asked for ${String(asked)} times, the limit is ${String(FETCH_LIMITS.redirects + 1)} for one start page`,
                    );
                },
            },
            {
                name: "a rule that reads the consent capture does not say no browser was available",
                run: (outcome) => {
                    onlyReasons(outcome, ["legal-pages"], ["error", "redirects", "start-page"]);
                },
            },
        ],
        description: "The start page redirects to a second address that redirects back, for ever.",
        // Expect: the start page is not read; the rules that read it are not tested for "redirects" and the browser groups for "error" or "start-page"; no finding about the site.
        expectation:
            "start page not read; seo and technical not tested for redirects; browser groups not tested; no finding about the site; at most 6 requests in all",
        handler: (request, response, { later, origin }) => {
            const path = request.url ?? "";

            if (path === "/") {
                response.writeHead(302, { Location: `${origin}/weiter` }).end();
            } else if (path === "/weiter") {
                response.writeHead(302, { Location: `${origin}/` }).end();
            } else {
                elsewhere(request, response, { later, origin });
            }
        },
        name: "redirect-loop",
    },
    {
        checks: [
            {
                name: "a page that sends the browser back to itself is loaded by each browser step only as often as the cap allows, and by no step after the first that met the loop",
                run: ({ requests }) => {
                    // The two consent states and the accessibility scan that run together are at most three browsers; the page loader asks a few times besides.
                    const limit = 3 * MAX_PAGE_LOADS_PER_ADDRESS + 5;
                    const asked = requests["/"] ?? 0;

                    must(asked <= limit, `the start page was asked for ${String(asked)} times, at most ${String(limit)} are allowed`);
                },
            },
            {
                name: "the page loader still reads the page, since the loop is in the browser and its answer is a page",
                run: (outcome) => {
                    must(outcome.startLoaded, "the start page was not read over HTTP");
                    // The cookie rules are technical ones too, but read what the browser held: for them the loop is the right reason.
                    const byBrowser = new Set(cookieRules.map(({ id }) => id));

                    must(
                        !outcome.report.notTested.some(
                            ({ group, reasonCode, ruleId }) => ["seo", "technical"].includes(group) && reasonCode === "redirects" && !byBrowser.has(ruleId),
                        ),
                        "a rule that reads the page over HTTP says the page redirects too often",
                    );
                },
            },
            {
                name: "the consent states that met the loop say the page redirects too often, and nothing is claimed about the site",
                run: (outcome) => {
                    onlyReasons(outcome, ["consent"], ["redirects"]);
                    saysNothingAbout(outcome, ["consent"]);
                },
            },
        ],
        description: "The start page answers 200 and, with a script, loads itself again after a moment, for ever. No server answer shows it.",
        // Expect: the page is read over HTTP; every browser state that meets the loop stops at the cap and is not tested (`redirects`); no consent finding; each browser loads the page at most `MAX_PAGE_LOADS_PER_ADDRESS` times and no browser step starts after the first that met the loop.
        expectation: "start page read; consent not tested for redirects; no consent finding; the start page is loaded at most 6 times by each browser",
        handler: (request, response, { later, origin }) => {
            if (request.url === "/") {
                html(response, plain("Schleife").replace("</body>", "<script>setTimeout(function () { location.reload(); }, 30);</script></body>"));

                return;
            }

            elsewhere(request, response, { later, origin });
        },
        name: "client-side-loop",
    },
    {
        checks: [
            {
                name: "a refusal to answer says nothing about what a visitor sees",
                run: (outcome) => {
                    saysNothingAbout(outcome, SITE_GROUPS);
                },
            },
            {
                name: "the headers of a refusal are not judged as the site's",
                run: (outcome) => {
                    saysNothingAbout(outcome, ["technical"]);
                },
            },
            {
                name: "the rules that read the start page are not tested for the rate limit",
                run: (outcome) => {
                    onlyReasons(outcome, ["seo", "technical"], ["rate-limited"]);
                },
            },
            {
                name: "the browser groups are not tested for the rate limit",
                run: (outcome) => {
                    onlyReasons(outcome, ["accessibility", "consent", "performance"], ["rate-limited"]);
                },
            },
            {
                name: "a start page that says Retry-After is asked for once",
                run: ({ requests }) => {
                    must(requests["/"] === 1, `the start page was asked for ${String(requests["/"])} times`);
                },
            },
        ],
        description: "Every request is answered 429 with Retry-After: 120, longer than the whole check.",
        // Expect: nothing is claimed about the site; every rule that needs a page says "not tested" for the rate limit (`rate-limited`); the start page is not asked for again.
        expectation: "no finding about the site; rules and browser groups not tested for rate-limited; start page asked for once",
        handler: (_request, response) => {
            response.writeHead(429, { "Content-Type": "text/html; charset=utf-8", "Retry-After": "120" }).end(plain("Zu viele Anfragen"));
        },
        name: "rate-limited-429",
    },
    {
        checks: [
            {
                name: "consent says the challenge page says nothing about the site",
                run: (outcome) => {
                    onlyReasons(outcome, ["consent"], ["challenge-page"]);
                    must(reasonsOf(outcome, ["consent"]).includes("challenge-page"), "consent does not say it met a challenge page");
                },
            },
            {
                name: "the rules that read the page over HTTP make no claim from a challenge page",
                run: (outcome) => {
                    saysNothingAbout(outcome, ["legal-pages", "seo"]);
                },
            },
            {
                name: "the accessibility scan and page speed say the page was a challenge",
                run: (outcome) => {
                    onlyReasons(outcome, ["accessibility", "performance"], ["challenge-page"]);
                },
            },
            {
                name: "the headers of a challenge page are not judged as the site's",
                run: (outcome) => {
                    saysNothingAbout(outcome, ["technical"]);
                },
            },
            {
                name: "a rule that reads the consent capture does not say no browser was available",
                run: (outcome) => {
                    onlyReasons(outcome, ["legal-pages"], ["challenge-page", "start-page"]);
                },
            },
        ],
        description: "Every request is answered with the page of a bot challenge (status 403, the challenge header and the usual title).",
        // Expect: consent, accessibility and page speed are not tested for "challenge-page"; nothing is claimed about the site from the challenge's own markup or headers.
        expectation: "consent, accessibility and performance not tested for challenge-page; no finding about the site",
        handler: (_request, response) => {
            html(response, CHALLENGE, 403, { "cf-mitigated": "challenge" });
        },
        name: "challenge-page",
    },
];

/** Every site has this check: the whole check, browsers included, ends inside the limit the service gives the engine. */
const endsWithinLimit = (outcome: FullCheck): void => {
    must(outcome.ms < CHECK_LIMIT_MS, `the check took ${String(outcome.ms)} ms, the limit is ${String(CHECK_LIMIT_MS)}`);
};

export type { Check, FixtureSite };
export { endsWithinLimit, FIXTURE_SITES };
