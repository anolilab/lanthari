/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import { describe, expect, it } from "vitest";

import type { PageResponse } from "@/lib/site-check/http-types";
import type { LegalInput } from "@/lib/site-check/legal/input";
import { FILLER } from "@/lib/site-check/rules/legal/fixtures";
import imprintLinkMissingOnPages from "@/lib/site-check/rules/legal/imprint-link-missing-on-pages";
import privacyLinkMissingOnPages from "@/lib/site-check/rules/legal/privacy-link-missing-on-pages";
import { anchorOf } from "@/lib/site-check/report/anchor";
import { formatMessage } from "@/lib/site-check/message";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";

/**
 * The reach of the imprint and the privacy policy over the pages that were read: a page that links them with a language switch in the query
 * (`/imprint?locale=de`) links the page that is at `/imprint`, and many pages that do not are one finding, not one for each.
 */

const RULES = [imprintLinkMissingOnPages, privacyLinkMissingOnPages];

const html = (body: string): string => `<html><body><main><h1>Seite</h1><p>${FILLER}</p></main>${body}</body></html>`;

const START = html('<footer><a href="/imprint">Impressum</a> <a href="/privacy">Datenschutzerklärung</a></footer>');

const footerWith = (suffix: string): string =>
    html(`<footer><a href="/imprint${suffix}">Impressum</a> <a href="/privacy${suffix}">Datenschutzerklärung</a></footer>`);

const site = (samples: PageResponse[]): LegalInput => {
    return {
        http: scan([pageAt("/", START), pageAt("/imprint", START, { role: "legal" }), pageAt("/privacy", START, { role: "legal" }), ...samples]),
    };
};

const sample = (path: string, body: string): PageResponse => pageAt(path, body, { role: "sample" });

const foundOf = (input: LegalInput) => runRules(RULES, input).filter((finding) => finding.state === "found");

describe("the reach of the legal pages", () => {
    it("counts a link with a language switch as a link to the page, and a page that is its own language variant as one page", () => {
        const input = site([
            sample("/services/a?locale=de", footerWith("?locale=de")),
            sample("/services/a", footerWith("?locale=de")),
            sample("/blog/b?lang=en", footerWith("?hl=en")),
        ]);

        expect(foundOf(input)).toStrictEqual([]);
    });

    it("still names a page whose link goes to another page, and does not mistake a content query for a language switch", () => {
        const input = site([sample("/lose", html('<a href="/imprint?page=2">Impressum</a>'))]);
        const findings = foundOf(input).filter((finding) => finding.ruleId === "legal-imprint-link-missing-on-pages");

        expect(findings).toHaveLength(1);
        expect(findings[0]?.values).toMatchObject({ count: 1, listedDe: "/lose", target: "https://example.test/imprint" });
    });

    it("counts a page as the imprint's page when its canonical address names the page, though the query is no language switch it knows", () => {
        const canonical = '<link rel="canonical" href="/imprint">';
        const input = {
            http: scan([
                pageAt("/", START),
                pageAt("/imprint?sprache=de", START.replace("<html>", `<html><head>${canonical}</head>`), { role: "legal" }),
                pageAt("/privacy", START, { role: "legal" }),
                sample("/a", html('<a href="/imprint?sprache=de">Impressum</a><a href="/privacy">Datenschutz</a>')),
            ]),
        };

        expect(foundOf(input).filter((finding) => finding.ruleId === "legal-imprint-link-missing-on-pages")).toStrictEqual([]);
    });

    it("reports many pages without the link as one finding that names ten of them and counts the rest", () => {
        const pages = Array.from({ length: 35 }, (_value, index) => sample(`/s/p${String(index).padStart(2, "0")}`, html("<p>ohne Links</p>")));
        const findings = foundOf(site(pages));
        const imprint = findings.filter((finding) => finding.ruleId === "legal-imprint-link-missing-on-pages");
        const privacy = findings.filter((finding) => finding.ruleId === "legal-privacy-link-missing-on-pages");

        expect(imprint).toHaveLength(1);
        expect(privacy).toHaveLength(1);
        expect(imprint[0]?.severity).toBe("medium");
        expect(imprint[0]?.values).toMatchObject({ count: 35, target: "https://example.test/imprint" });
        expect(imprint[0]?.values.listedDe).toBe("/s/p00, /s/p01, /s/p02, /s/p03, /s/p04, /s/p05, /s/p06, /s/p07, /s/p08, /s/p09 und 25 weitere");
        expect(imprint[0]?.values.listedEn).toBe("/s/p00, /s/p01, /s/p02, /s/p03, /s/p04, /s/p05, /s/p06, /s/p07, /s/p08, /s/p09 and 25 more");
        expect(imprint[0]?.page).toBe("https://example.test/s/p00");
    });

    it("keeps one anchor for the finding, whichever pages a check read", () => {
        const anchorFor = (input: LegalInput): string | undefined => {
            const [finding] = foundOf(input).filter((entry) => entry.ruleId === "legal-imprint-link-missing-on-pages");

            return finding === undefined
                ? undefined
                : anchorOf(
                      finding.ruleId,
                      formatMessage(imprintLinkMissingOnPages.messages.de.observation, finding.values)
                          .map((segment) => (segment.kind === "code" ? `\`${segment.value}\`` : segment.value))
                          .join(""),
                  );
        };

        const some = site([sample("/a", html("<p>x</p>")), sample("/b", html("<p>x</p>"))]);
        const others = site([sample("/c", html("<p>x</p>"))]);

        expect(anchorFor(some)).toBe("legal-imprint-link-missing-on-pages|https://example.test/imprint");
        expect(anchorFor(others)).toBe(anchorFor(some));
    });

    it("says nothing when every page links to the imprint and the privacy policy", () => {
        expect(foundOf(site([sample("/a", footerWith("")), sample("/b", footerWith(""))]))).toStrictEqual([]);
    });
});
