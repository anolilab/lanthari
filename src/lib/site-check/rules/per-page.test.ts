/* eslint-disable no-secrets/no-secrets, unicorn/no-array-sort -- sample markup, not secrets; the lib target has no toSorted and the array sorted is a copy */
import { describe, expect, it } from "vitest";

import type { PageResponse } from "@/lib/site-check/http-types";
import type { LegalInput } from "@/lib/site-check/legal/input";
import { FILLER, site } from "@/lib/site-check/rules/legal/fixtures";
import imprintLinkMissingOnPages from "@/lib/site-check/rules/legal/imprint-link-missing-on-pages";
import privacyLinkMissingOnPages from "@/lib/site-check/rules/legal/privacy-link-missing-on-pages";
import { pageAt, statusPage } from "@/lib/site-check/rules/seo/fixtures";
import localBusinessSchemaMissing from "@/lib/site-check/rules/seo/local-business-schema-missing";
import metaDescriptionLong from "@/lib/site-check/rules/seo/meta-description-long";
import noindexInSitemap from "@/lib/site-check/rules/seo/noindex-in-sitemap";
import placeholderContent from "@/lib/site-check/rules/seo/placeholder-content";
import sitemapBrokenUrls from "@/lib/site-check/rules/seo/sitemap-broken-urls";
import titleDuplicate from "@/lib/site-check/rules/seo/title-duplicate";
import { judgedAddresses } from "@/lib/site-check/summary.server";
import type { Finding } from "@/lib/site-check/types";
import { runRules } from "@/lib/site-check/rules/run-rules";

/**
 * A finding that depends on which pages were read belongs to one page. The same site read twice, with sample pages that
 * overlap, gives the same findings for every page both reads judged.
 */

const LONG_DESCRIPTION = "x".repeat(200);

const html = (head: string, body = `<h1>Seite</h1><p>${FILLER}</p>`): string => `<html><head>${head}</head><body><main>${body}</main></body></html>`;
const bare = (head: string): string => html(head);
const withFooter = (head: string): string =>
    html(head, `<h1>Seite</h1><p>${FILLER}</p><a href="/impressum">Impressum</a><a href="/datenschutz">Datenschutz</a>`);

const sample = (path: string, body: string): PageResponse => pageAt(path, body, { role: "sample" });

/** Every page a site has: sample pages only appear in a check when it picked them. */
const PAGES: Record<string, PageResponse> = {
    direct: sample("/s/direct", withFooter("<title>Direkt</title>")),
    dup1: sample("/s/dup1", withFooter("<title>Gleich</title>")),
    dup2: sample("/s/dup2", withFooter("<title>Gleich</title>")),
    long: sample("/s/long", withFooter(`<title>Lang</title><meta name="description" content="${LONG_DESCRIPTION}">`)),
    lose: sample("/s/lose", bare("<title>Lose</title>")),
    // Links only to another sample page, never to the start page: not reached through a page every check reads.
    viaOther: sample("/s/via-other", html("<title>Via</title>", `<h1>Seite</h1><a href="/s/direct">weiter</a>`)),
    // Links to the start page, which every check reads and which links to the imprint.
    viaStart: sample("/s/via-start", html("<title>Start-Link</title>", `<h1>Seite</h1><a href="/">Start</a>`)),
};

const read = (...names: string[]): LegalInput => {
    const input = site();

    return { ...input, http: { ...input.http, pages: [...input.http.pages, ...names.flatMap((name) => (PAGES[name] === undefined ? [] : [PAGES[name]]))] } };
};

const RULES = [titleDuplicate, metaDescriptionLong];
const LEGAL_RULES = [imprintLinkMissingOnPages, privacyLinkMissingOnPages];

const findingsOf = (input: LegalInput): Finding[] =>
    [...runRules(RULES, input.http), ...runRules(LEGAL_RULES, input)].filter((finding) => finding.state === "found");

/** What a finding is, apart from the check it came from: its rule, its page and the values of its message. */
const identity = (finding: Finding): string => JSON.stringify([finding.ruleId, finding.page, finding.values]);

const onPage = (findings: Finding[], url: string): string[] => findings.filter((finding) => finding.page === url).map((finding) => identity(finding));

describe("findings that depend on which pages were read", () => {
    const first = read("dup1", "dup2", "lose", "long", "viaOther", "direct", "viaStart");
    const second = read("dup2", "lose", "long", "viaOther");
    const url = (name: string): string => PAGES[name]?.finalUrl ?? "";

    it("gives every page it reads both times the same findings", () => {
        const before = findingsOf(first);
        const after = findingsOf(second);

        for (const name of ["lose", "long", "viaOther"]) {
            expect(onPage(after, url(name))).toStrictEqual(onPage(before, url(name)));
        }

        expect(onPage(after, url("long")).length).toBeGreaterThan(0);
    });

    it("reports the missing links once for all the pages, judged on the first of them, with the target as the anchor", () => {
        const findings = findingsOf(first).filter((finding) => finding.ruleId === "legal-imprint-link-missing-on-pages");
        const [only] = findings;

        expect(findings).toHaveLength(1);
        expect(only?.page).toBe(url("lose"));
        expect(only?.values).toMatchObject({ count: 2, listedDe: "/s/lose, /s/via-other", target: "https://example.test/impressum" });
        // Both checks name the same two pages, so they give the same finding; a check that read only one of them names that one.
        expect(
            findingsOf(second)
                .filter((finding) => finding.ruleId === "legal-imprint-link-missing-on-pages")
                .map((finding) => identity(finding)),
        ).toStrictEqual(findings.map((finding) => identity(finding)));
    });

    it("does not reach the imprint through a sample page: the same page is judged alike whether or not that sample page was read", () => {
        const withDirect = findingsOf(read("viaOther", "direct"));
        const withoutDirect = findingsOf(read("viaOther"));

        expect(onPage(withDirect, url("viaOther"))).toStrictEqual(onPage(withoutDirect, url("viaOther")));
        expect(onPage(withoutDirect, url("viaOther")).length).toBeGreaterThan(0);
    });

    it("does reach the imprint in two clicks through the start page", () => {
        expect(onPage(findingsOf(read("viaStart")), url("viaStart"))).toStrictEqual([]);
    });

    it("lists a duplicate title once for the group, judged on its first page, and records the pages it was compared with", () => {
        const findings = runRules([titleDuplicate], first.http);

        expect(findings.map((finding) => finding.page)).toStrictEqual([url("dup1")]);
        expect(findings[0]?.comparedWith).toStrictEqual([url("dup2")]);
    });

    it("cannot tell a duplicate title when the page it shared it with was not read, and says which page that was", () => {
        const before = runRules([titleDuplicate], first.http).find((finding) => finding.page === url("dup1"));
        const after = runRules([titleDuplicate], second.http);
        const judged = new Set(judgedAddresses(second.http));

        expect(after).toStrictEqual([]);
        // The service withholds "fixed": the first page of the group is not among the pages the second check judged.
        expect(judged.has(url("dup2"))).toBe(true);
        expect([before?.page, ...(before?.comparedWith ?? [])].every((partner) => judged.has(partner ?? ""))).toBe(false);
    });

    it("names its page in every finding, and every such page is among the pages the check judged", () => {
        const input = read("dup1", "dup2", "lose", "long", "viaOther", "direct", "viaStart");
        const judged = new Set(judgedAddresses(input.http));

        for (const finding of findingsOf(input)) {
            expect(finding.page).toBeDefined();
            expect(judged.has(finding.page ?? "")).toBe(true);
        }
    });

    it("counts the address a page was also read under as judged, so a finding an earlier check made about that address can close", () => {
        const variant = sample("/s/lose?locale=de", bare("<title>Lose</title>"));
        const input = site({ extraPages: [sample("/s/lose", bare("<title>Lose</title>")), variant, sample("/s/lose?page=2", bare("<title>Seite 2</title>"))] });
        const judged = new Set(judgedAddresses(input.http));

        expect(judged.has(variant.finalUrl)).toBe(true);
        expect(judged.has(`${new URL(variant.finalUrl).origin}/s/lose?page=2`)).toBe(true);
    });

    it("judges a sample page that was cut at the size limit not at all, and a page that is gone as judged", () => {
        const cut = pageAt("/s/lose", bare("<title>Lose</title>"), { role: "sample", truncated: true });
        const gone = pageAt("/s/weg", "", { role: "sample", status: 404 });
        const input = site({ extraPages: [cut, gone] });
        const judged = new Set(judgedAddresses(input.http));

        expect(judged.has(cut.finalUrl)).toBe(false);
        expect(judged.has(gone.finalUrl)).toBe(true);
        expect(judged.has(`${new URL(cut.finalUrl).origin}/`)).toBe(true);
    });
});

describe("the other page-spanning rules", () => {
    it("judges the address without local-business data on the pages every check reads only", () => {
        const address = html("<title>Kontakt</title>", `<h1>Kontakt</h1><address>Beispielweg 12, 80331 Musterstadt</address>`);
        const withSample = site({ extraPages: [sample("/s/kontakt", address)] }).http;
        const withNavigation = site({ extraPages: [pageAt("/kontakt", address, { role: "navigation" })] }).http;

        expect(runRules([localBusinessSchemaMissing], withSample)).toStrictEqual([]);
        expect(runRules([localBusinessSchemaMissing], withNavigation).filter((finding) => finding.state === "found")).toHaveLength(1);
    });

    it("gives a noindex page that the sitemap lists its page, and a placeholder page that was read its own page", () => {
        const noindex = sample("/s/versteckt", html('<title>Versteckt</title><meta name="robots" content="noindex">'));
        const placeholder = sample("/s/platzhalter", html("<title>Sample Page</title>"));
        const input = site({ extraPages: [noindex, placeholder] }).http;
        const listed = { ...input, sitemapUrls: [noindex.url, "https://example.test/hello-world/"] };

        expect(runRules([noindexInSitemap], listed).map((finding) => finding.page)).toStrictEqual([noindex.finalUrl]);

        const found = runRules([placeholderContent], listed).filter((finding) => finding.state === "found");
        const byUrl = new Map(found.map((finding) => [String(finding.values.url), finding.page]));

        // The address the sitemap lists with a default path is found without reading the page, so it has no page. The page that was read has one.
        expect(byUrl.get("https://example.test/hello-world/")).toBeUndefined();
        expect(byUrl.get(placeholder.finalUrl)).toBe(placeholder.finalUrl);
    });

    it("keeps a broken sitemap address a finding about the site, and does not count an address that was only asked for its status as judged", () => {
        const input = { ...site().http, pages: [...site().http.pages, statusPage("/alt", 404)], sitemapUrls: [`https://example.test/alt`] };
        const found = runRules([sitemapBrokenUrls], input).filter((finding) => finding.state === "found");

        expect(found).toHaveLength(1);
        expect(found[0]?.page).toBeUndefined();
        expect(judgedAddresses(input)).not.toContain("https://example.test/alt");
    });
});
