import { describe, expect, it } from "vitest";

import { anchorOf } from "@/lib/site-check/report/anchor";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { goodHtml, ORIGIN, page, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import hreflangInvalid from "@/lib/site-check/rules/seo/hreflang-invalid";
import hreflangNoReturn from "@/lib/site-check/rules/seo/hreflang-no-return";
import hreflangNoSelf from "@/lib/site-check/rules/seo/hreflang-no-self";
import hreflangXDefaultMissing from "@/lib/site-check/rules/seo/hreflang-x-default-missing";
import { isValidHreflang } from "@/lib/site-check/scan/hreflang";
import { judgedAddresses } from "@/lib/site-check/summary.server";
import { runRules } from "@/lib/site-check/rules/run-rules";

const PLACEHOLDER = /\{(\w+)\}/g;

const anchorFor = (values: Record<string, number | string>): string =>
    anchorOf(
        hreflangNoReturn.id,
        hreflangNoReturn.messages.en.observation.replaceAll(PLACEHOLDER, (_match, name: string) => String(values[name])),
    );

/** The service settles a finding about a page when the page and every page it was compared with were judged (`isSettled` in the service's findings module). */
const isSettledBy = (finding: { comparedWith: string[]; page: string }, judged: Set<string>): boolean =>
    judged.has(finding.page) && finding.comparedWith.every((other) => judged.has(other));

const alt = (code: string, path: string): string => `<link rel="alternate" hreflang="${code}" href="${ORIGIN}${path}">`;

const withAlternates = (path: string, ...links: string[]) => pageAt(path, goodHtml(links.join("")));

const sitemap = (body: string) =>
    page(body, { finalUrl: `${ORIGIN}/sitemap.xml`, headers: { "content-type": "application/xml" }, role: "sitemap", url: `${ORIGIN}/sitemap.xml` });

describe("isValidHreflang", () => {
    it("accepts a language, a script, a region and x-default", () => {
        for (const code of ["de", "de-AT", "en-gb", "zh-Hant", "zh-Hant-TW", "x-default", "X-Default"]) {
            expect(isValidHreflang(code), code).toBe(true);
        }
    });

    it("refuses what Google does not support", () => {
        for (const code of ["en-UK", "en-EU", "us", "xx", "deu", "en_US", "de-", "", "en-XX"]) {
            expect(isValidHreflang(code), code).toBe(false);
        }
    });
});

describe("hreflang reading limits", () => {
    it("keeps at most 200 alternates for one page, so a page that names thousands costs no more", () => {
        const links = Array.from({ length: 1000 }, (_value, index) => alt("de", `/v${String(index)}`)).join("");
        const [finding] = runRules([hreflangNoSelf], scan([pageAt("/", goodHtml(links))]));

        expect(finding?.values.count).toBe(200);
    });
});

describe("seo-hreflang-invalid", () => {
    it("reports a page with invalid codes once, naming the first ones", () => {
        const findings = runRules(
            [hreflangInvalid],
            scan([withAlternates("/", alt("de", "/"), alt("en-UK", "/en"), alt("us", "/us")), withAlternates("/b", alt("de", "/b"))]),
        );

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({ page: `${ORIGIN}/`, values: { codes: "en-UK, us", count: 2, url: `${ORIGIN}/` } });
    });

    it("reads codes from the sitemap too, and keeps a backtick in a code out of the message", () => {
        const body = `<urlset xmlns:xhtml="http://www.w3.org/1999/xhtml"><url><loc>${ORIGIN}/</loc><xhtml:link rel="alternate" hreflang="e\`n" href="${ORIGIN}/en"/></url></urlset>`;
        const [finding] = runRules([hreflangInvalid], scan([pageAt("/", goodHtml()), sitemap(body)]));

        expect(finding?.values.codes).toBe("e'n");
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(hreflangInvalid, [{ codes: "en-UK", count: 1, url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});

describe("seo-hreflang-no-self", () => {
    it("reports a page that names other versions but not itself", () => {
        const findings = runRules(
            [hreflangNoSelf],
            scan([withAlternates("/", alt("en", "/en")), withAlternates("/en", alt("en", "/en"), alt("de", "/")), pageAt("/x", goodHtml())]),
        );

        expect(findings.map((finding) => finding.page)).toStrictEqual([`${ORIGIN}/`]);
        expect(findings[0]?.values).toMatchObject({ count: 1 });
    });

    it("counts the sitemap's entry as naming the page", () => {
        const body = `<urlset xmlns:xhtml="http://www.w3.org/1999/xhtml"><url><loc>${ORIGIN}/</loc><xhtml:link rel="alternate" hreflang="de" href="${ORIGIN}/"/></url></urlset>`;

        expect(runRules([hreflangNoSelf], scan([withAlternates("/", alt("en", "/en")), sitemap(body)]))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(hreflangNoSelf, [{ count: 1, url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});

describe("seo-hreflang-no-return", () => {
    const de = withAlternates("/", alt("de", "/"), alt("en", "/en"));
    const enBack = withAlternates("/en", alt("en", "/en"), alt("de", "/"));
    const enNoBack = withAlternates("/en", alt("en", "/en"));

    it("reports a page whose named version does not name it back, with the pages it compared", () => {
        const findings = runRules([hreflangNoReturn], scan([de, enNoBack]));

        expect(findings).toHaveLength(1);
        expect(findings[0]).toMatchObject({ comparedWith: [`${ORIGIN}/en`], page: `${ORIGIN}/`, values: { count: 1, others: "/en", url: `${ORIGIN}/` } });
    });

    it("stays silent when the named version names the page back", () => {
        expect(runRules([hreflangNoReturn], scan([de, enBack]))).toStrictEqual([]);
    });

    it("says nothing about a version that was not read, so the finding is neither raised nor closed", () => {
        expect(runRules([hreflangNoReturn], scan([de]))).toStrictEqual([]);

        const [finding] = runRules([hreflangNoReturn], scan([de, enNoBack]));
        const stored = { comparedWith: finding?.comparedWith ?? [], page: finding?.page ?? "" };
        const judgedWithout = new Set(judgedAddresses(scan([de])));
        const judgedWith = new Set(judgedAddresses(scan([de, enBack])));

        expect(isSettledBy(stored, judgedWithout)).toBe(false);
        expect(isSettledBy(stored, judgedWith)).toBe(true);
    });

    it("finds the return in the sitemap and matches a version by its final address", () => {
        const body = `<urlset xmlns:xhtml="http://www.w3.org/1999/xhtml"><url><loc>${ORIGIN}/en</loc><xhtml:link rel="alternate" hreflang="de" href="${ORIGIN}/"/></url></urlset>`;

        expect(runRules([hreflangNoReturn], scan([de, enNoBack, sitemap(body)]))).toStrictEqual([]);

        const moved = pageAt("/en-old", goodHtml(alt("en", "/en")), { finalUrl: `${ORIGIN}/en` });

        expect(runRules([hreflangNoReturn], scan([de, moved])).map((finding) => finding.comparedWith)).toStrictEqual([[`${ORIGIN}/en`]]);
    });

    it("gives a page the same anchor values whatever other versions were read", () => {
        const fr = withAlternates("/fr", alt("fr", "/fr"));
        const three = withAlternates("/", alt("de", "/"), alt("en", "/en"), alt("fr", "/fr"));
        const [one] = runRules([hreflangNoReturn], scan([de, enNoBack]));
        const [other] = runRules([hreflangNoReturn], scan([three, enNoBack, fr]));

        expect(one?.page).toBe(other?.page);
        expect(anchorFor(one?.values ?? {})).toBe(anchorFor(other?.values ?? {}));
        expect(anchorFor(one?.values ?? {})).toBe(`seo-hreflang-no-return|hreflang|${ORIGIN}/`);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(hreflangNoReturn, [{ count: 1, others: "/en", url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});

describe("seo-hreflang-x-default-missing", () => {
    it("asks about a fallback when the pages name several languages and none names x-default", () => {
        const [finding] = runRules(
            [hreflangXDefaultMissing],
            scan([withAlternates("/", alt("de", "/"), alt("en", "/en")), withAlternates("/en", alt("de", "/"), alt("en", "/en"))]),
        );

        expect(finding).toMatchObject({ severity: "low", state: "owner-question", values: { count: 2, url: `${ORIGIN}/` } });
        expect(finding?.page).toBeUndefined();
    });

    it("stays silent with x-default, with one language, or without annotations", () => {
        expect(runRules([hreflangXDefaultMissing], scan([withAlternates("/", alt("de", "/"), alt("en", "/en"), alt("x-default", "/"))]))).toStrictEqual([]);
        expect(runRules([hreflangXDefaultMissing], scan([withAlternates("/", alt("de", "/"), alt("de-AT", "/at"))]))).toStrictEqual([]);
        expect(runRules([hreflangXDefaultMissing], scan([pageAt("/", goodHtml())]))).toStrictEqual([]);
    });

    it("does not change with the sample pages a check picked", () => {
        const sample = pageAt("/s", goodHtml(alt("de", "/s") + alt("en", "/s-en")), { role: "sample" });

        expect(runRules([hreflangXDefaultMissing], scan([pageAt("/", goodHtml()), sample]))).toStrictEqual([]);
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(hreflangXDefaultMissing, [{ count: 2, url: `${ORIGIN}/` }])).toStrictEqual([]);
    });
});

describe("language versions that differ by a language switch in the query", () => {
    const pages = (): ReturnType<typeof pageAt>[] => [
        pageAt("/p", goodHtml(alt("en", "/p") + alt("de", "/p?locale=de"))),
        pageAt("/p?locale=de", goodHtml(alt("en", "/p") + alt("de", "/p?locale=de")), { role: "sample" }),
    ];

    it("keeps `/p` and `/p?locale=de` as two addresses, so a page that names itself and its variant is not reported as missing itself", () => {
        expect(runRules([hreflangNoSelf], scan([pageAt("/p", goodHtml(alt("en", "/p") + alt("de", "/p?locale=de")))]))).toStrictEqual([]);
        expect(runRules([hreflangNoSelf], scan([pageAt("/p", goodHtml(alt("de", "/p?locale=de")))]))).toHaveLength(1);
    });

    it("does not report a variant that names the page back as one that does not", () => {
        expect(runRules([hreflangNoReturn], scan(pages()))).toStrictEqual([]);
    });
});
