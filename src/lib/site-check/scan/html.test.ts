import { describe, expect, it } from "vitest";

import { decodeEntities, isNoindex, isNoindexForGoogle, isNosnippet, jsonLdTypes, linkHref, metaContent, parseHtml } from "@/lib/site-check/scan/html";

// eslint-disable-next-line no-secrets/no-secrets -- sample markup, not a secret
const document = `<!doctype html><html lang="de-DE"><head>
<title> Leistungen &amp; Preise </title>
<!-- <title>hidden</title> -->
<meta name="Description" content="Wir beraten &quot;vor Ort&quot; > online">
<meta property="og:title" content="Leistungen">
<link rel="canonical" href="https://example.test/leistungen/">
<link rel="stylesheet" href="/a.css">
<script type="application/ld+json">{"@graph":[{"@type":"LocalBusiness"},{"@type":["Article","WebPage"]}]}</script>
<script>var x = "<h1>not a heading</h1>";</script>
</head><body>
<header><nav><a href="/kontakt">Kontakt</a></nav></header>
<main><h1>Titel</h1><p>Text <b>fett</b></p><noscript>Bitte JavaScript</noscript><address>Hauptstraße 1</address>
<a href=/preise class=x>Preise</a><img src="/bild.png"></main></body></html>`;

describe("parseHtml", () => {
    const parsed = parseHtml(document);

    it("reads the title, the language and the meta tags", () => {
        expect(parsed.title).toBe("Leistungen & Preise");
        expect(parsed.lang).toBe("de-DE");
        expect(metaContent(parsed, "description")).toBe('Wir beraten "vor Ort" > online');
        expect(metaContent(parsed, "og:title")).toBe("Leistungen");
        expect(metaContent(parsed, "og:image")).toBeUndefined();
    });

    it("reads links, resources and anchors with their position", () => {
        expect(linkHref(parsed, "canonical")).toBe("https://example.test/leistungen/");
        expect(parsed.resources).toStrictEqual(["/a.css", "/bild.png"]);
        expect(parsed.anchors).toStrictEqual([
            { href: "/kontakt", isInFooter: false, isInHeader: true, isInNav: true, text: "Kontakt" },
            { href: "/preise", isInFooter: false, isInHeader: false, isInNav: false, text: "Preise" },
        ]);
    });

    it("reads the text of a link, its footer position and a label for a link without text", () => {
        const { anchors } = parseHtml(
            '<main><a href="/a">  Das <b>ist</b>\n ein Link &amp; mehr </a><a href="/b" aria-label="Zur Startseite"><img src="/l.png"></a><a href="/c"></a></main><footer><a href="/impressum">Impressum</a><p><a href="/d">Offen</p></footer>',
        );

        expect(anchors.map(({ href, isInFooter, text }) => [href, isInFooter, text])).toStrictEqual([
            ["/a", false, "Das ist ein Link & mehr"],
            ["/b", false, "Zur Startseite"],
            ["/c", false, ""],
            ["/impressum", true, "Impressum"],
            ["/d", true, "Offen"],
        ]);
    });

    it("keeps the text outside navigation and footer apart, and keeps a header in it", () => {
        const { mainText, text } = parseHtml(
            "<header><h1>Titel</h1><nav><a href='/a'>Menü</a></nav></header><main><p>Haupttext</p></main><footer><p>Fußzeile</p><nav>Rechtliches</nav></footer><p>Nach dem Fuß</p>",
        );

        expect(mainText).toBe("Titel Haupttext Nach dem Fuß");
        expect(text).toBe("Titel Menü Haupttext Fußzeile Rechtliches Nach dem Fuß");
    });

    it("reads structured data types, including nested ones", () => {
        expect(jsonLdTypes(parsed)).toStrictEqual(["LocalBusiness", "Article", "WebPage"]);
    });

    it("keeps scripts, comments and noscript out of the visible text", () => {
        expect(parsed.text).toBe("Kontakt Titel Text fett Hauptstraße 1 Preise");
        expect(parsed.hasAddressElement).toBe(true);
    });

    it("survives broken markup", () => {
        expect(parseHtml("<p>offen <a href='x").text).toBe("offen");
        // eslint-disable-next-line no-secrets/no-secrets -- sample markup, not a secret
        expect(parseHtml("<script type='application/ld+json'>{kaputt</script>").jsonLd).toStrictEqual([]);
        expect(parseHtml("").title).toBeUndefined();
    });
});

describe("parseHtml on cut markup", () => {
    it("flags markup that ends in the middle of a comment, a declaration or a tag", () => {
        expect(parseHtml("<p>ok</p><!-- offen").isCut).toBe(true);
        expect(parseHtml("<p>ok</p><!doctype").isCut).toBe(true);
        expect(parseHtml('<p>ok</p><a href="/x').isCut).toBe(true);
        expect(parseHtml("<p>ok</p><!-- zu --><!doctype html>").isCut).toBe(false);
        expect(parseHtml("<p>ok</p>").isCut).toBe(false);
    });
});

/** What a linear parser reads is a few times the text (a hostile one reads 3.6 times); quadratic work reads the text times its length. */
const READS_PER_CHARACTER = 10;

class ReadLimit extends Error {}

/**
 * How many characters the searches of `action` read: each `indexOf`, `charAt` and regular expression match counts the text from
 * where it starts to where it ends. Stops `action` once the count passes `limit`, so work that grows with the square of the text
 * ends at once.
 */
const charactersRead = (action: () => void, limit: number): number => {
    let total = 0;
    const { charAt, indexOf } = String.prototype;
    const { exec } = RegExp.prototype;
    const count = (characters: number): void => {
        total += characters;

        if (total > limit) {
            throw new ReadLimit();
        }
    };

    String.prototype.indexOf = function (this: string, search: string, from = 0) {
        const at = indexOf.call(this, search, from);

        count((at === -1 ? this.length : at + search.length) - from);

        return at;
    };
    String.prototype.charAt = function (this: string, index: number) {
        count(1);

        return charAt.call(this, index);
    };
    RegExp.prototype.exec = function (this: RegExp, text: string) {
        const from = this.global || this.sticky ? this.lastIndex : 0;
        const found = exec.call(this, text);

        count((found ? found.index + found[0].length : text.length) - from);

        return found;
    };

    try {
        action();
    } catch (error) {
        if (!(error instanceof ReadLimit)) {
            throw error;
        }
    } finally {
        String.prototype.indexOf = indexOf;
        String.prototype.charAt = charAt;
        RegExp.prototype.exec = exec;
    }

    return total;
};

const readsLinearly = (html: string): boolean => charactersRead(() => parseHtml(html), READS_PER_CHARACTER * html.length) <= READS_PER_CHARACTER * html.length;

// The bound is the count of characters read; the time is only for building and reading megabytes on a busy machine.
describe("parseHtml on hostile input", { timeout: 60_000 }, () => {
    it("reads a document of unterminated comments in work linear in its size", () => {
        expect(readsLinearly("<!--".repeat(500_000))).toBe(true);
    });

    it("reads deeply nested and unclosed elements in work linear in their size", () => {
        expect(readsLinearly('<nav><header><a href="/x">x'.repeat(100_000))).toBe(true);
    });

    it("reads many unterminated tags in work linear in their size", () => {
        expect(readsLinearly('<a href="'.repeat(300_000))).toBe(true);
    });
});

describe("isNoindex", () => {
    const page = (body: string, headers: Record<string, string> = {}) => {
        return { body, finalUrl: "https://example.test/", headers, status: 200, url: "https://example.test/" };
    };

    it("finds noindex in the header and in the robots meta", () => {
        expect(isNoindex(page("", { "x-robots-tag": "noindex, nofollow" }), parseHtml(""))).toBe(true);
        expect(isNoindex(page(""), parseHtml('<meta name="robots" content="index,NOINDEX">'))).toBe(true);
        expect(isNoindex(page(""), parseHtml('<meta name="robots" content="index, follow">'))).toBe(false);
    });
});

describe("isNosnippet", () => {
    const page = (headers: Record<string, string> = {}) => {
        return { body: "", finalUrl: "https://example.test/", headers, status: 200, url: "https://example.test/" };
    };
    const meta = (content: string, name = "robots") => parseHtml(`<meta name="${name}" content="${content}">`);

    it("finds nosnippet and max-snippet:0 in the meta tags and the header", () => {
        expect(isNosnippet(page(), meta("noindex, NOSNIPPET"))).toBe(true);
        expect(isNosnippet(page(), meta("max-snippet:0"))).toBe(true);
        expect(isNosnippet(page(), meta("nosnippet", "googlebot"))).toBe(true);
        expect(isNosnippet(page({ "x-robots-tag": "max-snippet: 0" }), parseHtml(""))).toBe(true);
        expect(isNosnippet(page({ "x-robots-tag": "googlebot: nosnippet" }), parseHtml(""))).toBe(true);
    });

    it("does not take a snippet limit above zero, an unlimited one or a rule for another crawler", () => {
        expect(isNosnippet(page(), meta("max-snippet:50"))).toBe(false);
        expect(isNosnippet(page(), meta("max-snippet:-1"))).toBe(false);
        expect(isNosnippet(page(), meta("max-snippet: 50"))).toBe(false);
        expect(isNosnippet(page(), meta("max-snippet: -1"))).toBe(false);
        expect(isNosnippet(page({ "x-robots-tag": "max-snippet: 50" }), parseHtml(""))).toBe(false);
        expect(isNosnippet(page({ "x-robots-tag": "max-snippet: -1" }), parseHtml(""))).toBe(false);
        expect(isNosnippet(page({ "x-robots-tag": "bingbot: nosnippet" }), parseHtml(""))).toBe(false);
        expect(isNosnippet(page({ "x-robots-tag": "bingbot: noindex, googlebot: index" }), parseHtml(""))).toBe(false);
        expect(isNoindexForGoogle(page({ "x-robots-tag": "otherbot: noindex" }), parseHtml(""))).toBe(false);
        // The reader the sitemap and placeholder rules use is unchanged: it takes a rule for any crawler.
        expect(isNoindex(page({ "x-robots-tag": "otherbot: noindex" }), parseHtml(""))).toBe(true);
    });
});

describe("decodeEntities", () => {
    it("decodes named and numeric entities and leaves unknown ones", () => {
        expect(decodeEntities("a &amp; b &#65; &#x42; &unknown; &lt;")).toBe("a & b A B &unknown; <");
    });
});

describe("comments and scripts", () => {
    const page = (head: string, body = "<h1>Hi</h1><!-- footer --><footer>x</footer>"): string =>
        // eslint-disable-next-line no-secrets/no-secrets -- sample markup, not a secret
        `<html lang="de"><head>${head}<title>Shop</title><meta name="description" content="Beschreibung"></head><body>${body}</body></html>`;

    it("does not read a comment opener inside a script as a comment", () => {
        const parsed = parseHtml(page('<script>var s = "<!--";</script>'));

        expect(parsed.title).toBe("Shop");
        expect(parsed.meta).toHaveLength(1);
        expect(parsed.isCut).toBe(false);
    });

    it("keeps JSON-LD that is wrapped in a CDATA section", () => {
        // eslint-disable-next-line no-secrets/no-secrets -- sample markup, not a secret
        const parsed = parseHtml(page('<script type="application/ld+json"><![CDATA[{"@type":"LocalBusiness"}]]></script>'));

        expect(parsed.jsonLd).toHaveLength(1);
    });

    it("still removes comments before and after a script", () => {
        const parsed = parseHtml(page("<!-- a --><script>var a = 1;</script><!-- <title>Hidden</title> -->"));

        expect(parsed.title).toBe("Shop");
    });

    it("reads a document with many comments and one late script in work linear in its size", () => {
        const hostile = page("", `${"<!-- x -->".repeat(20_000)}<script>var a = 1;</script>`);

        expect(parseHtml(hostile).title).toBe("Shop");
        expect(readsLinearly(hostile)).toBe(true);
    });
});

describe("text as older sites and text generators write it", () => {
    it("decodes named character references, with their case", () => {
        expect(parseHtml("<p>Zust&auml;ndige Aufsichtsbeh&ouml;rde, &Uuml;bertragung, Stra&szlig;e &euro; 5 &ndash; 10&nbsp;&frac12; &unknown;</p>").text).toBe(
            "Zuständige Aufsichtsbehörde, Übertragung, Straße € 5 – 10 ½ &unknown;",
        );
        expect(parseHtml("<p>&AMP; &Lt; &quot;</p>").text).toBe('& < "');
    });

    it("reads a letter that is stored with a combining mark as the letter", () => {
        expect(parseHtml("<p>zusta\u0308ndige Aufsichtsbeho\u0308rde</p>").text).toBe("zuständige Aufsichtsbehörde");
    });

    it("does not lose the page to a stray quote in a tag", () => {
        const page = parseHtml('<a href="/a" "title="x">eins</a><a href="/impressum/">Impressum</a><p>Text</p>');

        expect(page.isCut).toBe(false);
        expect(page.anchors.map((anchor) => anchor.href)).toStrictEqual(["/a", "/impressum/"]);
        expect(parseHtml("<a title=\"a > b\" href='/c'>drei</a>").anchors[0]).toMatchObject({ href: "/c", text: "drei" });
    });

    it("names a link by the picture in it, and reads the address of a button", () => {
        expect(parseHtml('<a href="/impressum"><img src="/i.svg" alt="Impressum"></a>').anchors[0]?.text).toBe("Impressum");
        expect(
            parseHtml(`<button onclick="location.href='impressum.html'">Impressum</button><div onclick="window.open('/x')">x</div>`).clickTargets,
        ).toStrictEqual(["impressum.html", "/x"]);
    });

    it("reads a word with a break hint in it as one word", () => {
        expect(parseHtml("<h1>Daten&shy;schutz\u00AD\u200Berklärung</h1>").text).toBe("Datenschutzerklärung");
    });

    it("keeps the words of neighbouring blocks apart", () => {
        expect(parseHtml("<section>Muster GmbH</section><section>Musterweg 1</section><ul><li>a</li></ul><address>b</address><button>c</button>d").text).toBe(
            "Muster GmbH Musterweg 1 a b c d",
        );
    });
});
