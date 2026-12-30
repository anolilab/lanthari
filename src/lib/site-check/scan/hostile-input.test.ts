import { readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { robotsAllows, robotsDirectives } from "@/lib/site-check/discover/robots";
import * as keywords from "@/lib/site-check/legal/keywords";
import { findLegalPages } from "@/lib/site-check/legal/pages";
import { pageAt } from "@/lib/site-check/rules/seo/fixtures";
import { formsInHtml } from "@/lib/site-check/scan/forms";
import { parseHtml } from "@/lib/site-check/scan/html";
import { pageLines } from "@/lib/site-check/scan/page-text";
import { parseSitemap, parseSitemapAlternates, parseSitemapEntries, robotsSitemaps } from "@/lib/site-check/scan/sitemap";
import { DELIVERY_TIME, HEADED_INFORMATION } from "@/lib/site-check/shop/patterns";

/*
 * A scanned site is somebody else's page, and the engine runs one scan at a time on one thread: a parser that does quadratic work on a page
 * built for it holds every check behind it. Each parser that reads a page's text is fed the worst input of each shape (a hundred thousand
 * anchors, ten thousand robots groups, a megabyte on one line, tags that never close) and has to return within a fixed time. The
 * time is the processor time of the parse, not the wait for the machine, and far above what a quiet machine needs (the slowest pair takes
 * under a second) so a loaded runner does not fail it; a parser that goes quadratic on these inputs takes minutes. It is a time and not a
 * count of steps because a regular expression that backtracks does its work inside one call. A parser of a page that is new has to be
 * added here, or to `NOT_PARSERS` with the reason.
 */

const BUDGET_MS = 10_000;
/** The whole test, with every input: it may wait for the machine for much longer than the processor works. */
const TEST_TIMEOUT_MS = 120_000;
const MEGABYTE = 1_000_000;
const many = (piece: string, count: number): string => piece.repeat(count);
const processorMs = (): number => {
    const { system, user } = process.cpuUsage();

    return (system + user) / 1000;
};

const INPUTS: Record<string, string> = {
    "a chamber's name without an end": many("kammer", 400_000 / 6),
    "a hundred thousand postcodes": many("Weg 1 1010 Wien ", 400_000 / 16),
    "the word controller without an end": many("verantwortlich ", 400_000 / 15),
    "the word external without an end": many("extern", 400_000 / 6),
    "active and external without an end": many("tätigextern", 400_000 / 11),
    "third countries without a full stop": many("USA garantien auskunft ", 400_000 / 23),
    "withdrawal headings without an end": many("widerrufsbelehrung innerhalb 1 tagen ", 400_000 / 37),
    "imprint headings with an address each": many("Impressum Weg 1 80331 Musterstadt ", 400_000 / 34),
    "a hundred thousand buttons": many(`<button onclick="location.href='/p/1'">x</button>`, 100_000),
    "a hundred thousand anchors": `<html><body>${many('<a href="/p/1">x</a>', 100_000)}</body></html>`,
    "a hundred thousand divs that never close": many("<div>", 100_000),
    "a hundred thousand anchors that never end": many("<a ", 100_000),
    "a megabyte of words on one line": many("a ", MEGABYTE / 2),
    "an attribute that never closes": `<a href="${many('"', MEGABYTE)}`,
    "fifty thousand sitemap entries with alternates": `<urlset>${many('<url><loc>https://example.test/a</loc><xhtml:link rel="alternate" hreflang="de" href="https://example.test/b"/></url>', 50_000)}</urlset>`,
    "a hundred thousand sitemap entries that never close": many("<url><loc>", 100_000),
    "ten thousand robots groups": many("User-agent: a\nDisallow: /x*y*z\n", 10_000),
    "a robots line of a megabyte of wildcards": `Disallow: ${many("*a", MEGABYTE / 2)}`,
    "ten thousand forms": many('<form action="/a"><input name="x"></form>', 10_000),
    "a hundred thousand inputs in one form": `<form>${many('<input name="x" value="1">', 100_000)}</form>`,
    "a hundred thousand lines": many("line one\n", 100_000),
    "ten thousand JSON-LD blocks": many('<script type="application/ld+json">{"@type":"Thing","name":"x"}</script>', 10_000),
    "a JSON-LD block nested ten thousand deep": `<script type="application/ld+json">${many("[", 10_000)}${many("]", 10_000)}</script>`,
};

/** The parsers: each takes the text of a page, a sitemap or a robots file. */
const PARSERS: Record<string, (text: string) => unknown> = {
    disputeNotice: (text) => keywords.disputeNotice(text),
    hasAutomatedDecisionNote: (text) => keywords.hasAutomatedDecisionNote(text),
    hasComplaintRight: (text) => keywords.hasComplaintRight(text),
    hasController: (text) => keywords.hasController(text),
    hasDataProtectionOfficer: (text) => keywords.hasDataProtectionOfficer(text),
    hasLegalBasis: (text) => keywords.hasLegalBasis(text),
    hasPostalAddress: (text) => keywords.hasPostalAddress(text, { ...parseHtml(""), text }),
    hasProfessionDetails: (text) => keywords.hasProfessionDetails(text),
    hasRegisterNumber: (text) => keywords.hasRegisterNumber(text),
    hasRequiredNote: (text) => keywords.hasRequiredNote(text),
    hasTaxId: (text) => keywords.hasTaxId(text),
    missingRights: (text) => keywords.missingRights(text),
    transferWithoutSafeguard: (text) => keywords.transferWithoutSafeguard(text),
    findLegalPages: (text) => findLegalPages({ origin: "https://example.test", pages: [pageAt("/", text)] }),
    shopPatterns: (text) => [DELIVERY_TIME, HEADED_INFORMATION].map((pattern) => pattern.test(text)),
    followUpWordsIn: (text) => keywords.followUpWordsIn(text),
    formsInHtml: (text) => formsInHtml(text),
    hasPurpose: (text) => keywords.hasPurpose(text),
    hasRetention: (text) => keywords.hasRetention(text),
    legalFormsIn: (text) => keywords.legalFormsIn(text),
    pageLines: (text) => pageLines(text),
    ownText: (text) => keywords.ownText({ ...parseHtml(""), text }),
    parseHtml: (text) => parseHtml(text),
    parseSitemap: (text) => parseSitemap(text),
    parseSitemapAlternates: (text) => parseSitemapAlternates(text),
    parseSitemapEntries: (text) => parseSitemapEntries(text),
    robotsAllows: (text) => robotsAllows(text, "Googlebot")("/xaybz/q"),
    robotsDirectives: (text) => robotsDirectives(text),
    robotsSitemaps: (text) => robotsSitemaps(text),
};

/** Modules that read the text of a page, a sitemap or a robots file, and are in the table above. */
const PARSER_MODULES = new Set([
    "discover/robots.ts",
    "legal/keywords.ts",
    "legal/pages.ts",
    "scan/forms.ts",
    "scan/html.ts",
    "scan/page-text.ts",
    "scan/sitemap.ts",
]);

/** Modules of the three folders that parse no text of their own: they work on what the parsers returned, or do the requests. */
const NOT_PARSERS = new Map([
    ["scan/entities.ts", "a table of character references"],
    ["discover/inventory.ts", "builds the page list from the sitemap readers' results"],
    ["discover/limits.ts", "constants"],
    ["discover/links.ts", "follows the links the parsers found, with requests"],
    ["discover/page-facts.ts", "reads the parsed pages of a scan"],
    ["discover/robots-fixture.ts", "a fixture of the tests"],
    ["discover/robots-gate.server.ts", "asks for robots.txt and judges with `robotsAllows`"],
    ["discover/sample.ts", "picks pages from the page list"],
    ["discover/scan-site.server.ts", "runs the scan; it reads pages through the parsers above"],
    ["discover/sections.ts", "groups addresses"],
    ["discover/sitemaps.server.ts", "reads a sitemap file with requests and hands the text to the sitemap readers"],
    ["discover/sitemaps.ts", "walks the sitemap files with the readers above"],
    ["legal/claims.ts", "reads the parsed pages of a scan"],
    ["legal/hosts.ts", "a list of services and a host normaliser"],
    ["legal/input.ts", "types"],
    ["scan/hreflang.ts", "reads the pages parsed already (`alternatesOf(scan, page)`)"],
    ["scan/icon.ts", "reads the parsed page"],
    ["scan/refusal.ts", "words a refusal"],
    ["scan/scan.ts", "runs the scan; it reads pages through the parsers above"],
    ["scan/structured-data.ts", "is fed by `parseHtml`, with the two JSON-LD inputs above"],
]);
const FOLDERS = ["discover", "legal", "scan"];

describe("a parser of a scanned page does bounded work on hostile input", () => {
    for (const [name, parse] of Object.entries(PARSERS)) {
        it(`${name} answers within ${String(BUDGET_MS)} ms of processor time for every hostile input`, { timeout: TEST_TIMEOUT_MS }, () => {
            const slow: string[] = [];

            for (const [shape, input] of Object.entries(INPUTS)) {
                const started = processorMs();

                try {
                    parse(input);
                } catch {
                    // A parser may refuse hostile input; it may not take long to do it.
                }

                const took = Math.round(processorMs() - started);

                if (took > BUDGET_MS) {
                    slow.push(`${shape}: ${String(took)} ms`);
                }
            }

            expect(slow).toStrictEqual([]);
        });
    }

    it("has an entry for every module of the folders that parse page text", () => {
        const here = join(import.meta.dirname, "..");
        const modules = FOLDERS.flatMap((folder) =>
            readdirSync(join(here, folder))
                .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
                .map((file) => `${folder}/${file}`),
        ).sort();
        const unlisted = modules.filter((file) => !PARSER_MODULES.has(file) && !NOT_PARSERS.has(file));
        const gone = [...PARSER_MODULES, ...NOT_PARSERS.keys()].filter((file) => !modules.includes(file));

        expect({ gone, unlisted }).toStrictEqual({ gone: [], unlisted: [] });
    });
});
