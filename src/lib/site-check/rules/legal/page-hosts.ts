import type { PageResponse } from "@/lib/site-check/http-types";
import { scriptElements } from "@/lib/site-check/rules/legal/shared";
import { attributesOf, parsedBody } from "@/lib/site-check/scan/html";
import type { VendorEntry } from "@/lib/site-check/vendors/registry";
import { matchHost } from "@/lib/site-check/vendors/registry";

/**
 * Which vendor of a list a page loads something from. A vendor counts when a host of its own is in an address the page loads (a script, a
 * frame, another resource) or in the text of an inline script that loads it (a loader that builds the address). A mention in the text of a page or a link
 * to the vendor does not count.
 *
 * Which scripts count depends on their `type`. A data block (`application/json`, `application/ld+json`, an import map, a template) is never code and
 * names addresses without loading them, so it never counts. A script that runs counts: no type, JavaScript, a module, and the types that a speed plugin
 * gives a script it loads later (Cloudflare Rocket Loader `<hash>-text/javascript`, WP Rocket `rocketlazyloadscript`, LiteSpeed `litespeed/javascript`,
 * Partytown `text/partytown`). A script that a consent tool holds back is marked by a data attribute of the tool (`data-cookieconsent`,
 * `data-usercentrics`, `data-borlabs-cookie-*`, `data-cmp-*`, `data-categories`) and counts as well, whatever its type: the site uses what it
 * holds back, but only after a choice, which the view before a click does not show. Any other type (`text/plain` without such a mark) counts in the plain mode, as it
 * always did, and not with `strictInline`.
 *
 * With `strictInline`, an inline script counts only when it loads the address: the address stands in a string right after `.src =`, `setAttribute("src",`,
 * `import(`, `importScripts(` or `getScript(`. That leaves out the payload of a framework that quotes an address in data (`self.__next_f.push`), a
 * configuration object (`{src: "https://…"}`, `{hosts: [...]}`) and a data layer. It does not see a loader that puts the address together in pieces, keeps it in a
 * variable first, or writes the scheme apart from the host.
 */

const SPECIAL = /[$()*+.?[\\\]^{|}]/g;

const escaped = (host: string): string => host.replaceAll(SPECIAL, String.raw`\$&`);

/** The host as a whole name: not the end of a longer name (`evil-cdn.judge.me`) and not the start of one (`cdn.judge.me.example.test`). */
const hostPattern = (host: string): RegExp => new RegExp(`(?<![\\w.-])${escaped(host)}(?![\\w.-])`);

/** A host in a string of its own that begins with a scheme or `//`, the string not escaped (a quote inside a JSON string is `\"`), right after the construct that loads it. */
const loadPattern = (host: string): RegExp =>
    new RegExp(
        String.raw`(?:\.src\s*=|setAttribute\(\s*["']src["']\s*,|\bimport\s*\(|importScripts\(|getScript\()\s*(?<!\\)["'\`](?:https?:)?//${escaped(host)}(?![\w.-])`,
    );

const JAVASCRIPT_TYPE =
    /^(?:module|(?:text|application)\/(?:x-)?(?:java|ecma|j)script|rocketlazyloadscript|litespeed\/javascript|text\/partytown)\s*(?:;.*)?$|-text\/javascript$/i;
const INERT_TYPE = /json\s*(?:;.*)?$|^(?:importmap|speculationrules|text\/(?:x-)?template|text\/x-handlebars-template)\s*(?:;.*)?$/i;
const CONSENT_ATTRIBUTE = /^data-(?:cookieconsent|usercentrics|borlabs-cookie|cmp-|categories)/;

type ScriptKind = "held" | "inert" | "other" | "running";

/** The opening tag of a script element and what is between the tags. */
const splitScript = (element: string): { content: string; tag: string } => {
    const end = element.indexOf(">");

    return end === -1 ? { content: "", tag: element } : { content: element.slice(end + 1), tag: element.slice(0, end) };
};

const kindOf = (attributes: Record<string, string>): ScriptKind => {
    const type = (attributes.type ?? "").trim().toLowerCase();

    if (Object.keys(attributes).some((name) => CONSENT_ATTRIBUTE.test(name))) {
        return "held";
    }

    if (type === "" || JAVASCRIPT_TYPE.test(type)) {
        return "running";
    }

    return INERT_TYPE.test(type) ? "inert" : "other";
};

interface Options {
    strictInline?: boolean;
}

interface Script {
    attributes: Record<string, string>;
    content: string;
    element: string;
    kind: ScriptKind;
}

const scriptsOf = (body: string): Script[] =>
    scriptElements(body).map((element) => {
        const { content, tag } = splitScript(element);
        const attributes = attributesOf(tag);

        return { attributes, content, element, kind: kindOf(attributes) };
    });

/** The addresses an element names in its attributes as the script to load: `src`, and the `data-` forms that tools and speed plugins move it to. */
const ATTRIBUTE_SOURCES = ["src", "data-src", "data-rocket-src"] as const;

/** The vendor of `entries` whose host the page loads from or names in an inline script that loads it. */
const vendorOnPage = (page: PageResponse, entries: ReadonlyArray<VendorEntry>, { strictInline = false }: Options = {}): VendorEntry | undefined => {
    const scripts = scriptsOf(page.body);
    const counts = (script: Script): boolean => (strictInline ? script.kind === "running" || script.kind === "held" : script.kind !== "inert");
    const live = scripts.filter((script) => counts(script));
    const sources = (list: Script[]): Set<string> =>
        new Set(list.map((script) => script.attributes.src).filter((source): source is string => source !== undefined && source !== ""));
    const running = sources(live);
    const dropped = sources(scripts.filter((script) => !counts(script)));
    const resources = parsedBody(page).resources.filter((resource) => !dropped.has(resource) || running.has(resource));
    const named = (script: Script): string[] =>
        strictInline ? ATTRIBUTE_SOURCES.map((name) => script.attributes[name] ?? "").filter((value) => value !== "") : [];
    const hostsLoaded = [...resources, ...live.flatMap((script) => named(script))]
        .filter((resource) => URL.canParse(resource, page.finalUrl))
        .map((resource) => new URL(resource, page.finalUrl).hostname);
    const isInlineLoader = (host: string, script: Script): boolean =>
        strictInline ? loadPattern(host).test(script.content) : hostPattern(host).test(script.element);

    return entries.find(
        (entry) =>
            hostsLoaded.some((host) => matchHost([entry], host) !== undefined) ||
            entry.hosts.some((host) => live.some((script) => isInlineLoader(host, script))),
    );
};

export { vendorOnPage };
