import type { MixedContentKind, PageResponse } from "@/lib/site-check/http-types";
import type { StructuredData } from "@/lib/site-check/scan/structured-data";
import { readStructuredData } from "@/lib/site-check/scan/structured-data";
import { NAMED_ENTITIES } from "@/lib/site-check/scan/entities";

/**
 * A small HTML reader for the search and technical rules. It is not a browser: it tokenises the markup the server
 * sent, once per page, and answers the questions the rules ask (title, meta tags, links, headings, visible text,
 * structured data). It never runs scripts and never builds a DOM.
 */

interface MetaTag {
    content: string;
    /** The `name`, `property` or `http-equiv` value in lower case. */
    key: string;
}

interface LinkTag {
    href: string;
    /** The `hreflang` value as written, trimmed; empty when the link has none. */
    hreflang: string;
    /** The `rel` value in lower case: one or more space-separated link types. */
    relation: string;
}

interface Anchor {
    href: string;
    /** True inside a `&lt;footer>` element. */
    isInFooter: boolean;
    /** True inside a `&lt;header>` element. */
    isInHeader: boolean;
    /** True inside a `&lt;nav>` element. */
    isInNav: boolean;
    /** The visible text of the link with whitespace collapsed; its `aria-label` or `title` when it has no text. */
    text: string;
}

/** A script or stylesheet that loads a file, with whether it carries an integrity hash (Subresource Integrity). */
interface AssetTag {
    integrity: boolean;
    kind: "script" | "stylesheet";
    /** The address as the markup gives it, not resolved. */
    url: string;
}

/** An anchor that opens its address in a new browsing context (`target="_blank"`), with its `rel` value as written. */
interface BlankLink {
    href: string;
    rel: string;
}

interface ParsedHtml {
    anchors: Anchor[];
    /** The raw content of inline `<script>` elements that are not JSON-LD. */
    inlineScripts: string[];
    /** The addresses that elements other than links open on a click (`onclick="location.href='…'"`). */
    clickTargets: string[];
    /** Script and stylesheet elements that load a file. */
    assets: AssetTag[];
    /** Anchors with `target="_blank"`. */
    blankLinks: BlankLink[];
    /** True when the page has an `&lt;address>` element. */
    hasAddressElement: boolean;
    /** True when the markup ends in the middle of a comment or tag, so the parse is partial. */
    isCut: boolean;
    jsonLd: unknown[];
    lang: string | undefined;
    links: LinkTag[];
    /** The visible text outside `&lt;nav>` and `&lt;footer>` elements only (a `div` or an `aside` is not left out), whitespace collapsed. A `&lt;header>` is kept, product titles often sit in one. */
    mainText: string;
    meta: MetaTag[];
    /** `src` and `href` values of everything the page loads: scripts, stylesheets, images, frames, media. */
    resources: string[];
    /** JSON-LD and Microdata as typed nodes, with the number of blocks that could not be read. */
    structuredData: StructuredData;
    /** What the page loads, by the element that loads it: the `src` of `audio`, `iframe`, `img`, `script`, `source` and `video` and the `href` of a stylesheet. A preload is not listed. */
    subresources: Subresource[];
    /** The visible text with whitespace collapsed. */
    text: string;
    title: string | undefined;
    /** How many forms declare themselves as a tool for agents with a `toolname` attribute (the declarative WebMCP proposal). */
    toolForms: number;
}

/** The element a subresource is loaded by; a stylesheet is a `link` element with `rel="stylesheet"`. */
interface Subresource {
    /** The address comes from an `srcset`, which browsers block over HTTP instead of upgrading it, as they do an image with a plain `src`. */
    isSrcset?: boolean;
    kind: MixedContentKind;
    /** The address as the markup gives it, not resolved. */
    url: string;
}

type Attributes = Record<string, string>;

/** Markup that ends in the middle of a comment or a tag: what follows it, if anything, was dropped. */
type Token =
    | { type: "cut" }
    | { content: string; name: string; type: "raw" }
    | { name: string; type: "close" }
    | { attrs: Attributes; name: string; type: "open" }
    | { text: string; type: "text" };

const WHITESPACE = /\s+/g;
const ENTITY = /&(#x[\da-f]+|#\d+|[a-z]+\d*);/gi;
/** Characters that take no room: a word with a break hint in it (`Daten\u00ADschutz`) is the same word. */
const INVISIBLE = /[\u00AD\u200B\u2060\uFEFF]/gu;
/** The start of a tag: the slash of a closing tag and the tag name. */
const TOKEN = /<(\/?)([a-z][^\s/>]*)/gi;
// eslint-disable-next-line sonarjs/regex-complexity -- one attribute: a name and an optional value in double quotes, single quotes or bare
const ATTRIBUTE = /([^\s"'/<=>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
const LIST_SEPARATOR = /[\s,]+/;
const ITEMSCOPE = /\bitemscope\b/i;
const CDATA = /^<!\[CDATA\[|\]\]>$/g;

/** Elements whose content is not markup. */
const RAW_TEXT = new Set(["script", "style", "textarea", "title"]);
/** Elements whose content is not visible text. */
const HIDDEN = new Set(["noscript", "template"]);
/** Elements that separate the text around them. */
const BLOCKS = new Set([
    ..."address article aside blockquote br button caption dd details div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr".split(" "),
    ..."label legend li main nav ol option p pre section select summary table td th tr ul".split(" "),
]);
const TRACKED = new Set(["footer", "header", "nav", ...HIDDEN]);
const RESOURCE_TAGS: Record<string, string> = { iframe: "src", img: "src", script: "src", source: "src", video: "src" };
/** The attribute that holds the address of each element that loads a file, besides `srcset`. */
const SUBRESOURCE_ATTRIBUTES: Record<string, { attribute: string; kind: MixedContentKind }> = {
    audio: { attribute: "src", kind: "audio" },
    embed: { attribute: "src", kind: "embed" },
    iframe: { attribute: "src", kind: "iframe" },
    img: { attribute: "src", kind: "img" },
    object: { attribute: "data", kind: "object" },
    script: { attribute: "src", kind: "script" },
    source: { attribute: "src", kind: "source" },
    video: { attribute: "src", kind: "video" },
};

/** The addresses of an `srcset`: the first word of each candidate, which the descriptor (`2x`, `800w`) follows. */
const srcsetAddresses = (srcset: string): string[] =>
    srcset
        .split(",")
        .map((candidate) => candidate.trim().split(WHITESPACE, 1)[0] ?? "")
        .filter((address) => address !== "");

const decodeEntities = (text: string): string =>
    text.replaceAll(ENTITY, (whole, entity: string) => {
        if (entity.startsWith("#")) {
            const digits = entity.slice(1);
            const code = Number(digits.toLowerCase().startsWith("x") ? `0${digits}` : digits);

            return Number.isSafeInteger(code) && code > 0 && code <= 0x10_ff_ff ? String.fromCodePoint(code) : whole;
        }

        return NAMED_ENTITIES.get(entity) ?? NAMED_ENTITIES.get(entity.toLowerCase()) ?? whole;
    });

/** One form for a letter with a mark: some editors store `ä` as `a` and a combining mark, and no search finds the word then. */
const collapse = (text: string): string => text.normalize("NFC").replaceAll(INVISIBLE, "").replaceAll(WHITESPACE, " ").trim();

const attributesOf = (raw: string): Attributes => {
    const attributes: Attributes = {};

    for (const [, name = "", quoted, single, bare] of raw.matchAll(ATTRIBUTE)) {
        const key = name.toLowerCase();

        attributes[key] ??= decodeEntities(quoted ?? single ?? bare ?? "");
    }

    return attributes;
};

const RAW_TEXT_OPEN = /<(script|style)\b/gi;

type RawTextMatch = RegExpExecArray | null | undefined;

/** The next script or style start tag at or after `from`. `previous` is reused while it is still ahead, so each element is searched once. */
const rawTextAhead = (source: string, from: number, previous: RawTextMatch): RawTextMatch => {
    if (previous === null || (previous !== undefined && previous.index >= from)) {
        return previous;
    }

    RAW_TEXT_OPEN.lastIndex = from;

    return RAW_TEXT_OPEN.exec(source);
};

/** The index of the end tag of the script or style element that `raw` opens, or the end of the source when it has none. */
const rawTextEnd = (source: string, raw: RegExpExecArray): number => {
    const closing = new RegExp(String.raw`</${raw[1] ?? ""}\b`, "gi");

    closing.lastIndex = raw.index;

    return closing.exec(source)?.index ?? source.length;
};

/**
 * Removes comments and declarations such as the doctype. A linear scan, not a lazy regex: a document full of `&lt;!--`
 * without `-->` must not cost time quadratic in its size. An unterminated one drops the rest of the markup. The content
 * of a script or style element is kept as it is: a `&lt;!--` inside a script is text, not a comment.
 */
const stripDeclarations = (source: string): { html: string; isCut: boolean } => {
    const kept: string[] = [];
    let from = 0;
    let raw: RawTextMatch;

    for (let open = source.indexOf("<!"); open !== -1; open = source.indexOf("<!", from)) {
        raw = rawTextAhead(source, from, raw);

        if (raw && raw.index < open) {
            const end = rawTextEnd(source, raw);

            kept.push(source.slice(from, end));
            from = end;
            continue;
        }

        kept.push(source.slice(from, open));

        const isComment = source.startsWith("<!--", open);
        const close = source.indexOf(isComment ? "-->" : ">", open + 2);

        if (close === -1) {
            return { html: kept.join(""), isCut: true };
        }

        from = close + (isComment ? 3 : 1);
    }

    kept.push(source.slice(from));

    return { html: kept.join(""), isCut: false };
};

/**
 * The index of the `>` that ends the tag whose attributes start at `from`, or -1. Quoted values may contain `>`. A quote opens a value only after an equals
 * sign, as the HTML standard has it: a stray one (`href="/a" "title=…`) is part of a name, and must not swallow the rest of the page.
 */
const tagEnd = (html: string, from: number): number => {
    let quote = "";
    let before = "";

    for (let index = from; index < html.length; index += 1) {
        const char = html.charAt(index);

        if (quote !== "") {
            quote = char === quote ? "" : quote;
        } else if ((char === '"' || char === "'") && before === "=") {
            quote = char;
        } else if (char === ">") {
            return index;
        }

        if (char.trim() !== "") {
            before = char;
        }
    }

    return -1;
};

/** Where the raw content of a script, style, textarea or title ends: at its closing tag, or at the end of the markup. */
const rawEnd = (lower: string, name: string, from: number): number => {
    const close = lower.indexOf(`</${name}`, from);

    return close === -1 ? lower.length : close;
};

/** Splits markup into text, tags and the raw content of script, style, textarea and title. Comments are dropped. */
const tokenize = (source: string): Token[] => {
    const { html, isCut } = stripDeclarations(source);
    const lower = html.toLowerCase();
    const tokens: Token[] = [];
    const pattern = new RegExp(TOKEN);
    let isBroken = isCut;
    let last = 0;

    for (let match = pattern.exec(html); match; match = pattern.exec(html)) {
        const [whole, slash, rawName = ""] = match;
        const end = tagEnd(html, pattern.lastIndex);

        if (match.index > last) {
            tokens.push({ text: html.slice(last, match.index), type: "text" });
        }

        if (end === -1) {
            // A tag that never ends: what follows is not text a visitor sees.
            isBroken = true;
            last = html.length;

            break;
        }

        last = end + 1;
        pattern.lastIndex = last;

        const name = rawName.toLowerCase();

        if (slash === "/") {
            tokens.push({ name, type: "close" });
        } else {
            tokens.push({ attrs: attributesOf(html.slice(match.index + whole.length, end)), name, type: "open" });
        }

        if (slash !== "/" && RAW_TEXT.has(name)) {
            const stop = rawEnd(lower, name, last);

            tokens.push({ content: html.slice(last, stop), name, type: "raw" });
            last = stop;
            pattern.lastIndex = stop;
        }
    }

    if (last < html.length) {
        tokens.push({ text: html.slice(last), type: "text" });
    }

    return isBroken ? [...tokens, { type: "cut" }] : tokens;
};

/** The values of one JSON-LD block, or `undefined` when the block is not valid JSON. */
const parseJsonLd = (raw: string): unknown[] | undefined => {
    try {
        const value: unknown = JSON.parse(raw);
        const list: unknown[] = Array.isArray(value) ? value : [value];

        return list;
    } catch {
        return undefined;
    }
};

const metaKey = (attributes: Attributes): string => (attributes.name ?? attributes.property ?? attributes["http-equiv"] ?? "").trim().toLowerCase();

interface OpenAnchor {
    anchor: Anchor;
    fallback: string;
    text: string[];
}

const finishAnchor = ({ anchor, fallback, text }: OpenAnchor): void => {
    const visible = collapse(decodeEntities(text.join("")));

    Object.assign(anchor, { text: visible || collapse(decodeEntities(fallback)) });
};

/** What the reader has collected so far. Only ever appended to. */
interface Parts {
    anchors: Anchor[];
    inlineScripts: string[];
    clickTargets: string[];
    assets: AssetTag[];
    blankLinks: BlankLink[];
    cut: boolean[];
    /** How many footer, header, nav, noscript and template elements are open. Counters, so deep or unclosed markup costs nothing. */
    depth: Map<string, number>;
    hasAddress: boolean[];
    jsonLd: unknown[];
    /** The JSON-LD blocks that did not parse, one entry each. */
    jsonLdInvalid: boolean[];
    langs: string[];
    /** The attributes of every start tag read so far; the last one belongs to a raw-text element that follows. */
    lastOpen: Attributes[];
    links: LinkTag[];
    /** The text read outside `nav` and `footer`. */
    mainText: string[];
    meta: MetaTag[];
    /** The links that are open now, with the text read so far; a link is finished when its end tag is read. */
    openAnchors: OpenAnchor[];
    resources: string[];
    subresources: Subresource[];
    text: string[];
    titles: string[];
    /** One entry for each `form` element that has a non-empty `toolname` attribute. */
    toolForms: boolean[];
}

const isOpen = (parts: Parts, name: string): boolean => (parts.depth.get(name) ?? 0) > 0;

/** An element that loads a file, by its `src`, its `data` or its `srcset` (a stylesheet is read where `link` is). */
const collectSubresource = (parts: Parts, name: string, attributes: Attributes): void => {
    const source = SUBRESOURCE_ATTRIBUTES[name];

    if (source === undefined) {
        return;
    }

    const own = attributes[source.attribute] ?? "";
    const fromSrcset = name === "img" || name === "source" ? srcsetAddresses(attributes.srcset ?? "") : [];

    if (own !== "") {
        parts.subresources.push({ kind: source.kind, url: own });
    }

    for (const address of fromSrcset) {
        parts.subresources.push({ isSrcset: true, kind: source.kind, url: address });
    }
};

/** A `link` that loads a file: a stylesheet or a preload is a resource, and a stylesheet is also a subresource. */
const collectLinkResource = (parts: Parts, relation: string, href: string | undefined): void => {
    if (!href) {
        return;
    }

    const items = relation.split(WHITESPACE);

    if (items.some((item) => item === "stylesheet" || item === "preload")) {
        parts.resources.push(href);
    }

    if (items.includes("stylesheet")) {
        parts.subresources.push({ kind: "stylesheet", url: href });
    }
};

/** An address in a click handler: `location.href='…'`, `location='…'` or `window.open('…'`. */
const CLICK_TARGET = /(?:location(?:\.href)?\s*=|window\.open\()\s*["']([^"']{1,500})["']/iu;

const collectOpen = (parts: Parts, name: string, attributes: Attributes): void => {
    if (TRACKED.has(name)) {
        parts.depth.set(name, (parts.depth.get(name) ?? 0) + 1);
    }

    if (BLOCKS.has(name)) {
        parts.text.push(" ");
        parts.mainText.push(" ");
    }

    if (name === "html" && attributes.lang !== undefined) {
        parts.langs.push(attributes.lang.trim());
    } else if (name === "meta") {
        parts.meta.push({ content: attributes.content ?? "", key: metaKey(attributes) });
    } else if (name === "link") {
        const relation = (attributes.rel ?? "").toLowerCase();

        parts.links.push({ href: attributes.href ?? "", hreflang: (attributes.hreflang ?? "").trim(), relation });

        collectLinkResource(parts, relation, attributes.href);

        if (relation.split(WHITESPACE).includes("stylesheet") && (attributes.href ?? "").trim() !== "") {
            parts.assets.push({ integrity: (attributes.integrity ?? "").trim() !== "", kind: "stylesheet", url: (attributes.href ?? "").trim() });
        }
    } else if (name === "script" && (attributes.src ?? "").trim() !== "") {
        parts.assets.push({ integrity: (attributes.integrity ?? "").trim() !== "", kind: "script", url: (attributes.src ?? "").trim() });
    } else if (name === "a" && attributes.href !== undefined) {
        const anchor: Anchor = {
            href: attributes.href.trim(),
            isInFooter: isOpen(parts, "footer"),
            isInHeader: isOpen(parts, "header"),
            isInNav: isOpen(parts, "nav"),
            text: "",
        };

        parts.anchors.push(anchor);

        if ((attributes.target ?? "").trim().toLowerCase() === "_blank") {
            parts.blankLinks.push({ href: attributes.href.trim(), rel: (attributes.rel ?? "").trim() });
        }
        parts.openAnchors.push({ anchor, fallback: attributes["aria-label"] ?? attributes.title ?? "", text: [] });
    } else if (name === "img" && attributes.alt !== undefined) {
        // A link that holds only a picture is named by the text of the picture.
        const open = parts.openAnchors.at(-1);

        if (open && open.fallback === "") {
            open.fallback = attributes.alt;
        }
    } else if (name === "address") {
        parts.hasAddress.push(true);
    }

    const target = name === "a" ? undefined : CLICK_TARGET.exec(attributes.onclick ?? "")?.[1];

    if (target !== undefined) {
        parts.clickTargets.push(target);
    }

    if (name === "form" && (attributes.toolname ?? "").trim() !== "") {
        parts.toolForms.push(true);
    }

    const resourceAttribute = RESOURCE_TAGS[name];
    const resource = resourceAttribute === undefined ? undefined : attributes[resourceAttribute];

    if (resource) {
        parts.resources.push(resource);
    }

    collectSubresource(parts, name, attributes);
};

const collectRaw = (parts: Parts, token: { content: string; name: string }, attributes: Attributes | undefined): void => {
    if (token.name === "title") {
        parts.titles.push(collapse(decodeEntities(token.content)));
    } else if (token.name === "script") {
        if ((attributes?.type ?? "").toLowerCase() === "application/ld+json") {
            const values = parseJsonLd(token.content.replaceAll(CDATA, ""));

            if (values === undefined) {
                parts.jsonLdInvalid.push(true);
            } else {
                parts.jsonLd.push(...values);
            }
        } else if ((attributes?.src ?? "").trim() === "") {
            parts.inlineScripts.push(token.content);
        }
    }
};

const collectClose = (parts: Parts, name: string): void => {
    if (name === "a") {
        const open = parts.openAnchors.pop();

        if (open) {
            finishAnchor(open);
        }
    }

    if (TRACKED.has(name)) {
        parts.depth.set(name, Math.max(0, (parts.depth.get(name) ?? 0) - 1));
    }

    if (BLOCKS.has(name)) {
        parts.text.push(" ");
        parts.mainText.push(" ");
    }
};

const isHiddenNow = (parts: Parts): boolean => [...HIDDEN].some((name) => isOpen(parts, name));

/** Applies one token to what has been collected. */
const applyToken = (parts: Parts, token: Token): void => {
    switch (token.type) {
        case "close": {
            collectClose(parts, token.name);

            return;
        }
        case "cut": {
            parts.cut.push(true);

            return;
        }
        case "open": {
            parts.lastOpen.splice(0, parts.lastOpen.length, token.attrs);
            collectOpen(parts, token.name, token.attrs);

            return;
        }
        case "raw": {
            collectRaw(parts, token, parts.lastOpen.at(-1));

            return;
        }
        default: {
            if (!isHiddenNow(parts)) {
                parts.text.push(token.text);
                parts.openAnchors.at(-1)?.text.push(token.text);

                if (!isOpen(parts, "footer") && !isOpen(parts, "nav")) {
                    parts.mainText.push(token.text);
                }
            }
        }
    }
};

const parseHtml = (html: string): ParsedHtml => {
    const parts: Parts = {
        anchors: [],
        inlineScripts: [],
        clickTargets: [],
        assets: [],
        blankLinks: [],
        cut: [],
        depth: new Map(),
        hasAddress: [],
        jsonLd: [],
        jsonLdInvalid: [],
        langs: [],
        lastOpen: [],
        links: [],
        mainText: [],
        meta: [],
        openAnchors: [],
        resources: [],
        subresources: [],
        text: [],
        titles: [],
        toolForms: [],
    };
    const tokens = tokenize(html);

    for (const token of tokens) {
        applyToken(parts, token);
    }

    // A link whose end tag is missing or cut off still has the text read so far.
    for (const open of parts.openAnchors) {
        finishAnchor(open);
    }

    return {
        anchors: parts.anchors,
        inlineScripts: parts.inlineScripts,
        clickTargets: parts.clickTargets,
        assets: parts.assets,
        blankLinks: parts.blankLinks,
        hasAddressElement: parts.hasAddress.length > 0,
        isCut: parts.cut.length > 0,
        jsonLd: parts.jsonLd,
        lang: parts.langs[0],
        links: parts.links,
        mainText: collapse(decodeEntities(parts.mainText.join(""))),
        meta: parts.meta,
        resources: parts.resources,
        structuredData: readStructuredData(parts.jsonLd, parts.jsonLdInvalid.length, tokens, ITEMSCOPE.test(html)),
        subresources: parts.subresources,
        text: collapse(decodeEntities(parts.text.join(""))),
        title: parts.titles[0],
        toolForms: parts.toolForms.length,
    };
};

const cache = new WeakMap<PageResponse, ParsedHtml>();

/** The parsed body of a page; parsed once, then reused by every rule. */
const parsedBody = (page: PageResponse): ParsedHtml => {
    const cached = cache.get(page);

    if (cached) {
        return cached;
    }

    const result = parseHtml(page.body);

    cache.set(page, result);

    return result;
};

/** The first meta tag with this name or property (case-insensitive). */
const metaContent = (parsed: ParsedHtml, key: string): string | undefined => parsed.meta.find((entry) => entry.key === key.toLowerCase())?.content;

/** Whether the page has a meta tag of this key that says something. */
const hasMetaContent = (parsed: ParsedHtml, key: string): boolean => (metaContent(parsed, key) ?? "").trim() !== "";

const hasRelation = (link: LinkTag, relation: string): boolean => link.relation.split(WHITESPACE).includes(relation);

/** The href of the first link with this `rel`. */
const linkHref = (parsed: ParsedHtml, relation: string): string | undefined => parsed.links.find((link) => hasRelation(link, relation))?.href;

const typesOf = (value: unknown, depth: number): string[] => {
    if (value === null || depth > 8) {
        return [];
    }

    if (typeof value !== "object") {
        return [];
    }

    if (Array.isArray(value)) {
        return value.flatMap((item) => typesOf(item, depth + 1));
    }

    return Object.entries(value).flatMap(([key, item]) => {
        if (key !== "@type") {
            return typesOf(item, depth + 1);
        }

        return (Array.isArray(item) ? item : [item]).filter((entry): entry is string => typeof entry === "string");
    });
};

/** Every `@type` in the structured data, including nested and `@graph` entries. */
const jsonLdTypes = (parsed: ParsedHtml): string[] => typesOf(parsed.jsonLd, 0);

const isHtml = (page: PageResponse): boolean => page.headers["content-type"]?.includes("html") === true || page.body.trimStart().startsWith("<");

/** The rules that carry a value after a colon: in a header they are not the name of a crawler. */
const VALUED_RULES = new Set(["max-image-preview", "max-snippet", "max-video-preview", "unavailable_after"]);

/**
 * The rules of an `X-Robots-Tag` value that are about Google. A value may name a crawler in front (`googlebot: nosnippet`); what follows applies to that crawler up to the next name, so a
 * rule for another crawler (`bingbot: noindex`) is not about Google. Rules before any name are for every crawler.
 */
const headerRulesForGoogle = (header: string): string[] => {
    let crawler = "";

    return header
        .toLowerCase()
        .split(",")
        .flatMap((part) => {
            const named = /^\s*([a-z][\w-]*)\s*:\s*(.*)$/.exec(part);

            if (named !== null && !VALUED_RULES.has(named[1] ?? "")) {
                crawler = named[1] ?? "";

                return crawler === "googlebot" || crawler === "google" ? [named[2] ?? ""] : [];
            }

            return crawler === "" || crawler === "googlebot" || crawler === "google" ? [part] : [];
        });
};

/** The rules a page gives every crawler or Google's, lower case: the `X-Robots-Tag` header, the `robots` meta tag and the `googlebot` meta tag. */
const robotsRules = (page: PageResponse, parsed: ParsedHtml): string[] =>
    [...headerRulesForGoogle(page.headers["x-robots-tag"] ?? ""), metaContent(parsed, "robots") ?? "", metaContent(parsed, "googlebot") ?? ""].flatMap(
        (value) => value.toLowerCase().split(LIST_SEPARATOR),
    );

/** True when a page says `noindex` in an `X-Robots-Tag` header or a robots meta tag. */
const isNoindex = (page: PageResponse, parsed: ParsedHtml): boolean => {
    const values = [page.headers["x-robots-tag"] ?? "", metaContent(parsed, "robots") ?? "", metaContent(parsed, "googlebot") ?? ""];

    return values.some((value) => value.toLowerCase().split(LIST_SEPARATOR).includes("noindex"));
};

/** True when a rule for Google (or for every crawler) says `noindex`: a header that names another crawler (`bingbot: noindex`) is not about Google's search or its AI features. */
const isNoindexForGoogle = (page: PageResponse, parsed: ParsedHtml): boolean => robotsRules(page, parsed).includes("noindex");

/**
 * True when a page asks that no snippet of it be shown: `nosnippet`, or `max-snippet:0` (Google's documentation of the robots meta tag: `max-snippet:0` stops a snippet from being shown). Google's
 * generative AI features in search read this too (its page on generative AI controls).
 */
const isNosnippet = (page: PageResponse, parsed: ParsedHtml): boolean => {
    const rules = robotsRules(page, parsed);

    return (
        rules.includes("nosnippet") ||
        rules.some((rule) => /^max-snippet:0+$/.test(rule)) ||
        rules.some((rule, index) => rule === "max-snippet:" && /^0+$/.test(rules[index + 1] ?? ""))
    );
};

export type { Anchor, LinkTag, MetaTag, ParsedHtml, Subresource, Token };
export {
    attributesOf,
    collapse,
    decodeEntities,
    hasMetaContent,
    isHtml,
    isNoindex,
    isNoindexForGoogle,
    isNosnippet,
    jsonLdTypes,
    linkHref,
    metaContent,
    parsedBody,
    parseHtml,
    tokenize,
};
