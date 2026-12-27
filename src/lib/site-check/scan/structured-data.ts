import type { Token } from "@/lib/site-check/scan/html";

/**
 * Structured data of a page as a tree of typed nodes, read from JSON-LD and Microdata. It never fetches a context and never
 * expands to RDF: a rule asks whether a type has a property, and the vocabulary prefixes `schema:`, `https://schema.org/` and
 * `https://schema.org/` all mean the same name. RDFa Lite is not read.
 *
 * The page is the site's input, so the tree is bounded: at most `MAX_NODES` nodes, `MAX_DEPTH` levels, and a property text
 * of `MAX_TEXT` characters.
 */

type StructuredValue = StructuredNode | string;

interface StructuredNode {
    /** A JSON-LD entry that only points to a node described elsewhere (an `@id` and no properties): it has nothing to judge. */
    isReference: boolean;
    /** Property names without their vocabulary prefix. A name maps to every value it was given. */
    properties: Map<string, StructuredValue[]>;
    source: "json-ld" | "microdata";
    /** The types without their vocabulary prefix: `Product`, not `https://schema.org/Product`. */
    types: string[];
}

interface StructuredData {
    /** JSON-LD blocks that are not valid JSON. */
    invalidBlocks: number;
    /** False when the Microdata could not be read reliably (an item that never closed): it is left out of `nodes`. */
    isMicrodataReliable: boolean;
    /** The nodes at the top of the page's markup, JSON-LD first. */
    nodes: StructuredNode[];
    /** Top-level JSON-LD entries that have properties but no `@type`, and top-level values that are no object. */
    untyped: number;
}

const MAX_NODES = 1000;
const MAX_DEPTH = 8;
const MAX_TEXT = 500;
/** At most this many property values on a page, over all nodes, and in one property: past it a value is dropped. */
const MAX_VALUES = 10_000;
const MAX_VALUES_PER_PROPERTY = 100;
/** The raw text read for one property value: enough for `MAX_TEXT` characters after whitespace is collapsed, with room for the whitespace. */
const MAX_RAW_TEXT = 4 * MAX_TEXT;
const VOCABULARY = /^(?:https?:\/\/schema\.org\/|schema:)/i;
const WHITESPACE = /\s+/;
const COLLAPSE = /\s+/g;

const localName = (name: string): string => name.trim().replace(VOCABULARY, "");

interface JsonObject {
    [key: string]: unknown;
}

const isRecord = (value: unknown): value is JsonObject => typeof value === "object" && value !== null && !Array.isArray(value);

const typesOf = (raw: unknown): string[] =>
    (Array.isArray(raw) ? raw : [raw]).filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "").map((entry) => localName(entry));

/** How many nodes one page may build, over JSON-LD and Microdata together. */
interface Budget {
    isLeft: () => boolean;
    /** Takes one node from the budget; false when none is left. */
    take: () => boolean;
    /** Takes one property value from the budget; false when none is left. */
    takeValue: () => boolean;
}

const newBudget = (): Budget => {
    const nodes: number[] = [];
    const values: number[] = [];

    return {
        isLeft: () => nodes.length < MAX_NODES,
        take: () => {
            if (nodes.length >= MAX_NODES) {
                return false;
            }

            nodes.push(1);

            return true;
        },
        takeValue: () => {
            if (values.length >= MAX_VALUES) {
                return false;
            }

            values.push(1);

            return true;
        },
    };
};

/** Adds a value to a property, unless the property or the page has all it may hold. The list grows in place. */
const addValue = (node: StructuredNode, names: string[], value: StructuredValue, budget: Budget): void => {
    for (const name of names) {
        const list = node.properties.get(name) ?? [];

        if (list.length < MAX_VALUES_PER_PROPERTY && budget.takeValue()) {
            list.push(value);
            node.properties.set(name, list);
        }
    }
};

const textOf = (raw: unknown): StructuredValue[] => {
    if (typeof raw === "string") {
        return raw.trim() === "" ? [] : [raw.slice(0, MAX_TEXT)];
    }

    return typeof raw === "number" || typeof raw === "boolean" ? [String(raw)] : [];
};

const valuesOf = (raw: unknown, depth: number, budget: Budget): StructuredValue[] => {
    if (Array.isArray(raw)) {
        return raw.flatMap((item: unknown) => valuesOf(item, depth, budget));
    }

    if (!isRecord(raw)) {
        return textOf(raw);
    }

    if ("@value" in raw || "@list" in raw) {
        return valuesOf(raw["@value"] ?? raw["@list"], depth, budget);
    }

    // eslint-disable-next-line @typescript-eslint/no-use-before-define -- the two read each other
    return Object.keys(raw).length === 0 || depth >= MAX_DEPTH || !budget.isLeft() ? [] : [nodeOf(raw, depth + 1, budget)];
};

const nodeOf = (record: JsonObject, depth: number, budget: Budget): StructuredNode => {
    const node: StructuredNode = {
        isReference: "@id" in record && Object.keys(record).every((key) => key.startsWith("@")),
        properties: new Map(),
        source: "json-ld",
        types: typesOf(record["@type"]),
    };

    budget.take();

    for (const [key, raw] of Object.entries(record)) {
        const values = key.startsWith("@") ? [] : valuesOf(raw, depth, budget);

        for (const value of values) {
            addValue(node, [localName(key)], value, budget);
        }
    }

    return node;
};

/** The entries of one parsed JSON-LD document: the document itself, or the members of its `@graph`. */
const entriesOf = (document: unknown): unknown[] => (isRecord(document) && Array.isArray(document["@graph"]) ? (document["@graph"] as unknown[]) : [document]);

const jsonLdNodes = (documents: unknown[], budget: Budget): { nodes: StructuredNode[]; untyped: number } => {
    const nodes: StructuredNode[] = [];
    let untyped = 0;

    const entries = documents.flatMap((document) => entriesOf(document));

    for (const entry of entries) {
        const node = isRecord(entry) && budget.isLeft() ? nodeOf(entry, 0, budget) : undefined;

        if (node === undefined) {
            untyped += 1;
        } else if (node.types.length > 0) {
            nodes.push(node);
        } else if (node.properties.size > 0) {
            // An entry that only names another node by its `@id` (or only carries the `@context`) has no properties and is fine.
            untyped += 1;
        }
    }

    return { nodes, untyped };
};

/** Elements that have no end tag, so they never enter the stack of open elements. */
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const SOURCE_ATTRIBUTE: Record<string, string> = { audio: "src", embed: "src", iframe: "src", img: "src", source: "src", track: "src", video: "src" };

/**
 * Elements whose start tag ends an open element of the same family when the end tag was left out (a list item before the next
 * one, a table cell before the next). `stops` are the elements the search for it never crosses.
 */
const IMPLIED_END: Record<string, { closes: string[]; stops: string[] }> = {
    dd: { closes: ["dd", "dt"], stops: ["dl"] },
    dt: { closes: ["dd", "dt"], stops: ["dl"] },
    li: { closes: ["li"], stops: ["ol", "ul"] },
    option: { closes: ["option"], stops: ["select"] },
    td: { closes: ["td", "th"], stops: ["table", "tr"] },
    th: { closes: ["td", "th"], stops: ["table", "tr"] },
    tr: { closes: ["td", "th", "tr"], stops: ["table"] },
};

type Attributes = Record<string, string>;

/** The value an element gives its property without text: a `meta` content, a link target, a `time` datetime. Undefined when the value is its text. */
const attributeValue = (name: string, attributes: Attributes): string | undefined => {
    const byTag: Record<string, string | undefined> = {
        a: attributes.href,
        area: attributes.href,
        data: attributes.value,
        link: attributes.href,
        meta: attributes.content,
        meter: attributes.value,
        object: attributes.data,
        time: attributes.datetime,
    };
    const sourceName = SOURCE_ATTRIBUTE[name];

    return sourceName === undefined ? byTag[name] : attributes[sourceName];
};

const propertyNames = (attributes: Attributes): string[] =>
    (attributes.itemprop ?? "")
        .split(WHITESPACE)
        .filter((name) => name !== "")
        .map((name) => localName(name));

interface OpenElement {
    name: string;
    /** The scope this element opens (`itemscope`). */
    scope?: StructuredNode | undefined;
    /** The properties this element gives to the scope around it, and where its text starts in the text read so far. */
    textFor?: { names: string[]; owner: StructuredNode; start: number } | undefined;
}

/**
 * Reads the Microdata items of a page from the tokens the HTML reader already made. An element that is closed by a later end tag
 * (a `p` or `li` without its own) is closed with it. An item that is still open at the end means the markup could not be followed.
 */
class MicrodataReader {
    private isCut = false;
    private readonly nodes: StructuredNode[] = [];
    private readonly stack: OpenElement[] = [];
    private readonly text: string[] = [];

    private readonly budget: Budget;

    public constructor(budget: Budget) {
        this.budget = budget;
    }

    private apply(token: Token): void {
        switch (token.type) {
            case "close": {
                this.closeFrom(this.lastIndexOf(token.name));
                break;
            }
            case "cut": {
                this.isCut = true;
                break;
            }
            case "open": {
                this.open(token.name, token.attrs);
                break;
            }
            case "text": {
                this.text.push(token.text);
                break;
            }
            default: {
                // Raw text of a script, style, textarea or title element is no part of a property.
                break;
            }
        }
    }

    private currentScope(): StructuredNode | undefined {
        for (let index = this.stack.length - 1; index >= 0; index -= 1) {
            const scope = this.stack[index]?.scope;

            if (scope !== undefined) {
                return scope;
            }
        }

        return undefined;
    }

    private lastIndexOf(names: string | string[], stops: string[] = []): number {
        const wanted = new Set([names].flat());
        const stopAt = new Set(stops);

        for (let index = this.stack.length - 1; index >= 0; index -= 1) {
            const name = this.stack[index]?.name ?? "";

            if (wanted.has(name)) {
                return index;
            }

            if (stopAt.has(name)) {
                return -1;
            }
        }

        return -1;
    }

    /** Closes the open element at `index` and everything opened after it, the innermost first. Does nothing for -1. */
    private closeFrom(index: number): void {
        if (index < 0) {
            return;
        }

        const closed = this.stack.splice(index);

        for (let position = closed.length - 1; position >= 0; position -= 1) {
            const element = closed[position];

            if (element !== undefined) {
                this.finish(element);
            }
        }
    }

    /** The text read since `start`, up to `MAX_RAW_TEXT` characters: an element's value never costs more than that, however much text follows. */
    private textFrom(start: number): string {
        const chunks: string[] = [];
        let length = 0;

        for (let index = start; index < this.text.length && length < MAX_RAW_TEXT; index += 1) {
            const chunk = this.text[index] ?? "";

            chunks.push(chunk);
            length += chunk.length;
        }

        return chunks.join("");
    }

    private finish(element: OpenElement): void {
        const { textFor } = element;

        if (textFor === undefined) {
            return;
        }

        const value = this.textFrom(textFor.start).replaceAll(COLLAPSE, " ").trim().slice(0, MAX_TEXT);

        if (value !== "") {
            addValue(textFor.owner, textFor.names, value, this.budget);
        }
    }

    private open(name: string, attributes: Attributes): void {
        const implied = IMPLIED_END[name];

        if (implied !== undefined) {
            this.closeFrom(this.lastIndexOf(implied.closes, implied.stops));
        }

        const element: OpenElement = { name };
        const owner = this.currentScope();
        const names = propertyNames(attributes);

        const isItem = attributes.itemscope !== undefined;

        if (isItem && this.budget.take()) {
            element.scope = this.openScope(attributes, names, owner);
        } else if (owner !== undefined && names.length > 0) {
            const value = attributeValue(name, attributes);

            if (value === undefined) {
                element.textFor = { names, owner, start: this.text.length };
            } else if (value.trim() !== "") {
                addValue(owner, names, value.trim().slice(0, MAX_TEXT), this.budget);
            }
        }

        if (!VOID.has(name)) {
            this.stack.push(element);
        }
    }

    /** A new item: a value of the item around it when it has a property name, else an item of the page. */
    private openScope(attributes: Attributes, names: string[], owner: StructuredNode | undefined): StructuredNode {
        const scope: StructuredNode = {
            isReference: false,
            properties: new Map(),
            source: "microdata",
            types: typesOf((attributes.itemtype ?? "").split(WHITESPACE)),
        };

        if (names.length === 0) {
            this.nodes.push(scope);
        } else if (owner !== undefined) {
            addValue(owner, names, scope, this.budget);
        }

        return scope;
    }

    // eslint-disable-next-line @typescript-eslint/member-ordering -- the other member-order rule wants private methods first
    public read(tokens: Token[]): { isReliable: boolean; nodes: StructuredNode[] } {
        for (const token of tokens) {
            this.apply(token);
        }

        const hasOpenScope = this.stack.some((element) => element.scope !== undefined);

        this.closeFrom(0);

        return { isReliable: !this.isCut && !hasOpenScope, nodes: this.nodes };
    }
}

/** What the page's markup says in structured data. `tokens` are only read when the markup uses Microdata at all. */
const readStructuredData = (jsonLd: unknown[], invalidBlocks: number, tokens: Token[], hasMicrodata: boolean): StructuredData => {
    const budget = newBudget();
    const json = jsonLdNodes(jsonLd, budget);
    const microdata = hasMicrodata ? new MicrodataReader(budget).read(tokens) : { isReliable: true, nodes: [] };

    return {
        invalidBlocks,
        isMicrodataReliable: microdata.isReliable,
        nodes: [...json.nodes, ...(microdata.isReliable ? microdata.nodes : [])],
        untyped: json.untyped,
    };
};

/** Every node of the page, the nested ones too, once each. */
const allNodes = (data: StructuredData): StructuredNode[] => {
    const found: StructuredNode[] = [];
    const walk = (node: StructuredNode, depth: number): void => {
        found.push(node);

        if (depth < MAX_DEPTH) {
            // eslint-disable-next-line unicorn/prefer-iterator-to-array -- the lib target has no Iterator helpers
            const values = [...node.properties.values()].flat();

            for (const value of values) {
                if (typeof value !== "string") {
                    walk(value, depth + 1);
                }
            }
        }
    };

    for (const node of data.nodes) {
        walk(node, 0);
    }

    return found;
};

/** The values of a property path such as `priceSpecification.price`, following nodes. */
const valuesAt = (node: StructuredNode, path: string): StructuredValue[] => {
    const [first = "", ...rest] = path.split(".");
    const values = node.properties.get(first) ?? [];

    if (rest.length === 0) {
        return values;
    }

    return values.flatMap((value) => (typeof value === "string" ? [] : valuesAt(value, rest.join("."))));
};

export type { StructuredData, StructuredNode, StructuredValue };
export { allNodes, readStructuredData, valuesAt };
