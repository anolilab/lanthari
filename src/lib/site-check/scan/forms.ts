import type { PageResponse } from "@/lib/site-check/http-types";
import type { Token } from "@/lib/site-check/scan/html";
import { collapse, decodeEntities, tokenize } from "@/lib/site-check/scan/html";

/**
 * The forms of a page, read from the markup the server sent. A form that a script builds after loading, that a form service shows
 * or that sits in a frame is not in it, and `PageForms` says what the page holds besides: frames, a shadow root with a form, an
 * empty mount point of a script-built page.
 *
 * Besides the form's own controls, buttons, links and text, a form carries what stands "near" it:
 *
 * - A form in the page's footer: the whole footer, with its navigation, around the form.
 * - Any other form: the nearest preceding and the nearest following sibling element of the form that holds text or a link (a script
 *   or an empty element is skipped, another form or a footer ends the search), and a text that stands straight beside it. Then the
 *   same one level up, and so on up to `MAX_LEVELS` levels: the siblings of the wrapper, and the wrapper itself as a whole when it holds
 *   text of its own besides the form. The climb stops at `body`, `html` and `main` (the siblings of a form straight in them still
 *   count) and at a wrapper that is broad. A sibling or a wrapper is broad when it holds the page's heading (`h1`), a second form or
 *   more than `MAX_NEAR_TEXT` characters: it is then no note's place, and nothing further up is read either.
 *
 * What is in the page's footer, header or navigation, in a cookie banner or in a `noscript` or `template` element does not count as
 * near a form that is not in it. The page's footer is an element with `role="contentinfo"`, an element with the `id` `footer`, an
 * element whose `class` is `site-footer`, `page-footer`, `main-footer`, `global-footer` or `website-footer` (or one of the words
 * `footer-wrapper`, `-container`, `-area`, `-widgets`, `-section`, `-inner`), and a `footer` element that no `main` and no article,
 * section, aside or other sectioning element holds: inside one of those it is the footer of that part, no footer of the page, and
 * its note counts. A `header` is told the same way. A bare class `footer`, `modal-footer`, `card-footer`, `form-footer` and
 * `gform_footer` name the footer of a box, a dialog or a form, no footer of the page. A footer that holds `main` or the page's
 * heading is the whole page and no footer. Everything inside the form itself counts, whatever it is inside of, apart from what a
 * `noscript` or a `template` holds. The markup inside an `svg` or a `math` element is not followed.
 *
 * Known limits, each of which can only make a note be missed and never make one up: a link of the page's footer that is reached
 * through a wrapper the climb does not take for the form's own (the footer is named by what it is called, not by where it is); two
 * forms that share one note beside them, of which the first is reported; and a footer that is more than the read takes in, which is
 * reported as not read.
 *
 * Every read is bounded: one page costs a fixed number of steps, and a form or a page that reaches a limit says so (`isCut`), so
 * that a rule does not call what was not read absent.
 */

interface FormAnchor {
    href: string;
    text: string;
}

interface FormControl {
    /** The `autocomplete` value in lower case. */
    autocomplete: string;
    /** The control's `name`, `id`, `placeholder`, `aria-label` and `title`, in lower case, joined by spaces. */
    hint: string;
    /** The `type` of an `input` in lower case (`text` when it has none), or the element name for `textarea` and `select`. */
    type: string;
}

interface NearForm {
    anchors: FormAnchor[];
    text: string;
}

interface ParsedForm {
    /** The `action` as written; empty when the form has none. */
    action: string;
    /** The links inside the form. */
    anchors: FormAnchor[];
    /** The labels of the buttons that send the form: `button` elements and `input` of type submit, button and image. */
    buttons: string[];
    controls: FormControl[];
    /** True when a limit stopped the read of the form or of what stands near it: what is missing from it is no proof of absence. */
    isCut: boolean;
    isInFooter: boolean;
    /** What stands beside the form, as the header describes it. */
    near: NearForm;
    /** The form's `id`, `class`, `role`, `name`, `aria-label` and `action`, in lower case, joined by spaces. */
    traits: string;
    /** The visible text inside the form. */
    text: string;
}

interface PageForms {
    forms: ParsedForm[];
    /** The `src`, `data-src` and `data-lazy-src` of every frame. */
    frames: string[];
    /** A `template` with a shadow root holds a form: it is shown, and no reader of the markup sees into it. */
    hasShadowForm: boolean;
    /** The page has an empty mount point (`#root`, `#app`, `#__next`) and a script with a source: a script probably builds it. */
    isAppShell: boolean;
    /** True when a limit hit the page: more forms than are read, or markup nested deeper than is followed. */
    isCut: boolean;
}

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
/** Elements that are no container of a form's note: a form straight in them stands in the page's main area. */
const NO_CONTAINER = new Set(["body", "html", "main"]);
/** Elements whose `footer` or `header` is the one of the element, not of the page. */
const SECTIONING = ["article", "aside", "blockquote", "details", "dialog", "figure", "main", "nav", "section", "td"];
const BUTTON_TYPES = new Set(["button", "image", "submit"]);
/** The content of these is a list of choices, not text a person reads beside a form. */
const CHOICES = new Set(["datalist", "select"]);
const APP_IDS = new Set(["__next", "__nuxt", "app", "q-app", "root", "svelte"]);

const FOOTER = 1;
const HEADER = 2;
const NAV = 4;
const HIDDEN = 8;
/** A cookie or consent banner: its text is no note beside a form. */
const BANNER = 16;
const CONTEXT_BITS: Record<string, number> = { nav: NAV, noscript: HIDDEN, template: HIDDEN };

/** A class that names the footer of the page: `footer` alone is also the footer of a box. */
const FOOTER_CLASS = /^(?:(?:site|page|main|global|website)[-_]footer|footer[-_](?:wrapper|container|area|widgets?|section|inner))$/i;
const BANNER_WORDS = /cookie|onetrust|usercentrics|borlabs/i;
const WHITESPACE = /\s+/;
const WHITESPACE_RUN = /\s+/g;
/** A form of a shop: a cart, a product's add-to-cart, a checkout. It is not read, so a page of products does not use up the forms that are. */
const CART_FORM = /(?<![\p{L}\p{N}])(?:cart|warenkorb|basket|checkout|variations_form|payment)(?![\p{L}\p{N}])/iu;

const MAX_STACK = 1000;
const MAX_FORMS = 30;
/** The steps one read of a range may take, the steps all reads of a page may take together, and the longest text kept from a read. */
const MAX_STEPS = 4000;
const MAX_PAGE_STEPS = 400_000;
const MAX_TEXT = 6000;
/** The most of one text token that is looked at before runs of white space are made one: a megabyte of text costs no more than this. */
const MAX_RAW_TEXT = 8 * MAX_TEXT;
/** More text than this beside a form makes a sibling or a container too broad to hold the form's note. */
const MAX_NEAR_TEXT = 800;
/** The levels of wrapper a form is followed up, and the empty siblings skipped on the way. */
const MAX_LEVELS = 4;
const MAX_SKIPS = 3;
/** The most buttons read from one form, and the most tokens read for one button's label: a button that never closes costs a few tokens, not the rest of the page. */
const MAX_BUTTONS = 20;
const MAX_BUTTON_TOKENS = 50;

type Clean = (text: string) => string;

interface Tree {
    /** The bit an element opens, by its own name, `id`, `class` and `role`; 0 for an element that opens none. */
    bits: Uint8Array;
    /** The context each token is in. */
    contexts: Uint8Array;
    ends: Int32Array;
    /** The outermost element of the page's footer each token is in, or -1. */
    footerRoots: Int32Array;
    forms: number[];
    frames: string[];
    hasScriptSource: boolean;
    /** True when a form follows an element that was left out because the stack was full, or sits where it was full. */
    isCut: boolean;
    nexts: Int32Array;
    parents: Int32Array;
    prevs: Int32Array;
    shadowForms: number;
    /** The empty-looking mount points: elements with the id of a script-built page's root. */
    shells: number[];
}

interface Reading {
    clean: Clean;
    /** The steps left for the whole page. */
    meter: { left: number };
    tokens: ReadonlyArray<Token>;
    tree: Tree;
}

interface Entry {
    bit: number;
    index: number;
    isShadow: boolean;
    name: string;
}

const lower = (value: string | undefined): string => (value ?? "").toLowerCase();

/**
 * The context an element opens: by what its `id`, `class` and `role` say (a `div` that is the page's footer or its cookie banner), or by its
 * name. A `footer` or `header` element that sits in `main` or in a sectioning element is the one of that part: it opens no context.
 */
const contextOf = (name: string, attrs: Record<string, string>, isLocal: boolean): number => {
    const words = `${attrs.id ?? ""} ${attrs.class ?? ""}`.split(WHITESPACE);

    if (attrs.role === "contentinfo" || lower(attrs.id) === "footer" || (name !== "form" && words.some((word) => FOOTER_CLASS.test(word)))) {
        return FOOTER;
    }

    if (name === "footer" || name === "header") {
        return isLocal ? 0 : name === "footer" ? FOOTER : HEADER;
    }

    const own = CONTEXT_BITS[name];

    if (own !== undefined) {
        return own;
    }

    return BANNER_WORDS.test(words.join(" ")) ? BANNER : 0;
};

/** Parent, siblings, end and open context of every element, in one pass. An end tag closes the nearest open element of its name and everything inside it. */
const treeOf = (tokens: ReadonlyArray<Token>): Tree => {
    const size = tokens.length;
    const tree: Tree = {
        bits: new Uint8Array(size),
        contexts: new Uint8Array(size),
        ends: new Int32Array(size).fill(-1),
        footerRoots: new Int32Array(size).fill(-1),
        forms: [],
        frames: [],
        hasScriptSource: false,
        isCut: false,
        nexts: new Int32Array(size).fill(-1),
        parents: new Int32Array(size).fill(-1),
        prevs: new Int32Array(size).fill(-1),
        shadowForms: 0,
        shells: [],
    };
    const stack: Entry[] = [];
    const lastChild = new Int32Array(size + 1).fill(-1);
    const counts = new Map<number, number>();
    const opened = new Map<string, number>();
    let context = 0;
    let footerRoot = -1;
    let shadowDepth = 0;
    /** The svg or math elements inside an svg or math element: their markup is not followed, and their end tags close nothing. */
    let foreignNested = 0;
    let isDropped = false;

    const recompute = (): void => {
        context = 0;

        for (const [bit, count] of counts) {
            context |= count > 0 ? bit : 0;
        }
    };

    const isInSection = (): boolean => SECTIONING.some((name) => (opened.get(name) ?? 0) > 0);

    const openName = (index: number): string | undefined => {
        const token = tokens[index];

        return token?.type === "open" ? token.name : undefined;
    };

    const isForeign = (): boolean => (opened.get("svg") ?? 0) + (opened.get("math") ?? 0) > 0;

    const open = (index: number, name: string, attrs: Record<string, string>): void => {
        // The children of a drawing are no part of the page's text, and a long one would fill the stack.
        if (isForeign()) {
            foreignNested += name === "svg" || name === "math" ? 1 : 0;
            // An svg that is never closed (the tokenizer drops the slash of `<svg/>`) hides what follows it: a form there is not read.
            tree.isCut = tree.isCut || name === "form";

            return;
        }

        const parent = stack.at(-1)?.index ?? -1;
        const previous = lastChild[parent + 1] ?? -1;

        tree.parents[index] = parent;
        tree.prevs[index] = previous;
        lastChild[parent + 1] = index;

        if (previous !== -1) {
            tree.nexts[previous] = index;
        }

        if (name === "form") {
            tree.forms.push(index);
            tree.shadowForms += shadowDepth > 0 ? 1 : 0;
            // Only a form that follows an element the stack could not hold, or sits in it, may have lost its surroundings.
            tree.isCut = tree.isCut || isDropped || stack.length >= MAX_STACK;
        } else if (name === "iframe") {
            tree.frames.push(...[attrs.src, attrs["data-src"], attrs["data-lazy-src"]].filter((value): value is string => value !== undefined && value !== ""));
        } else if (name === "script" && attrs.src !== undefined) {
            tree.hasScriptSource = true;
        } else if (APP_IDS.has(lower(attrs.id))) {
            tree.shells.push(index);
        }

        if (VOID.has(name)) {
            return;
        }

        if (stack.length >= MAX_STACK) {
            isDropped = true;

            return;
        }

        // A footer straight after a form is the footer of the box the form is in.
        const isAfterForm = name === "footer" && openName(previous) === "form";
        const bit = contextOf(name, attrs, isInSection() || isAfterForm);
        const isShadow = name === "template" && (attrs.shadowrootmode !== undefined || attrs.shadowroot !== undefined);

        tree.bits[index] = bit;
        stack.push({ bit, index, isShadow, name });
        opened.set(name, (opened.get(name) ?? 0) + 1);
        shadowDepth += isShadow ? 1 : 0;

        if (bit !== 0) {
            footerRoot = bit === FOOTER && (counts.get(FOOTER) ?? 0) === 0 ? index : footerRoot;
            counts.set(bit, (counts.get(bit) ?? 0) + 1);
            recompute();
        }
    };

    const close = (index: number, name: string): void => {
        if (isForeign() && name !== "svg" && name !== "math") {
            return;
        }

        if ((name === "svg" || name === "math") && foreignNested > 0) {
            foreignNested -= 1;

            return;
        }

        // A close tag of an element that is not open closes nothing, and costs no scan of the stack.
        if ((opened.get(name) ?? 0) === 0) {
            return;
        }

        let at = stack.length - 1;

        while (at >= 0 && stack[at]?.name !== name) {
            at -= 1;
        }

        for (const entry of stack.splice(at)) {
            tree.ends[entry.index] = index;
            opened.set(entry.name, Math.max(0, (opened.get(entry.name) ?? 0) - 1));
            shadowDepth -= entry.isShadow ? 1 : 0;

            if (entry.bit !== 0) {
                counts.set(entry.bit, Math.max(0, (counts.get(entry.bit) ?? 0) - 1));
            }
        }

        footerRoot = (counts.get(FOOTER) ?? 0) === 0 ? -1 : footerRoot;
        recompute();
    };

    for (const [index, token] of tokens.entries()) {
        tree.contexts[index] = context;
        tree.footerRoots[index] = footerRoot;

        if (token.type === "open") {
            open(index, token.name, token.attrs);
        } else if (token.type === "close") {
            close(index, token.name);
        }
    }

    return tree;
};

/** The index of the token that ends the element opened at `index`, or the end of the tokens when it never closes. */
const endOf = ({ tokens, tree }: Reading, index: number): number => {
    const end = tree.ends[index] ?? -1;

    return end === -1 ? tokens.length : end;
};

const joined = (...values: Array<string | undefined>): string =>
    values
        .map((value) => lower(value).trim())
        .filter((value) => value !== "")
        .join(" ");

interface Read extends NearForm {
    /** True when a limit stopped the read before the end of the range. */
    isCut: boolean;
}

/**
 * The text and the links of tokens `from` up to `to`, counting only what is in no context outside `allowed`. The choices of a
 * `select` are no text. A read takes at most `MAX_STEPS` steps and takes them from the page's own budget, and keeps at most
 * `MAX_TEXT` characters; when a limit stops it, the read says so.
 */
const readRange = (reading: Reading, from: number, to: number, allowed: number): Read => {
    const { clean, meter, tokens, tree } = reading;
    const text: string[] = [];
    const anchors: FormAnchor[] = [];
    const open: { anchor: FormAnchor; fallback: string; parts: string[] }[] = [];
    const end = Math.min(to, tokens.length);
    let length = 0;
    let steps = 0;
    let isCut = false;

    const finish = (): void => {
        const done = open.pop();

        if (done) {
            done.anchor.text = clean(done.parts.join("")) || clean(done.fallback);
        }
    };

    for (let index = from; index < end;) {
        if (steps >= MAX_STEPS || length >= MAX_TEXT || meter.left <= 0) {
            isCut = true;

            break;
        }

        steps += 1;
        meter.left -= 1;

        const token = tokens[index];
        let next = index + 1;

        if (token !== undefined && ((tree.contexts[index] ?? 0) & ~allowed) === 0) {
            if (token.type === "text") {
                // What counts is the text a person reads: runs of white space are one space, and white space alone is none.
                const collapsed = token.text.slice(0, MAX_RAW_TEXT).replaceAll(WHITESPACE_RUN, " ");
                const piece = collapsed.trim() === "" ? " " : collapsed.slice(0, MAX_TEXT - length);

                text.push(piece);
                open.at(-1)?.parts.push(piece);
                length += piece === " " ? 0 : piece.length;
                isCut = isCut || token.text.length > MAX_RAW_TEXT || (piece !== " " && piece.length < collapsed.length);
            } else if (token.type === "open" && CHOICES.has(token.name)) {
                next = Math.max(next, Math.min(endOf(reading, index), end));
            } else if (token.type === "open" && token.name === "a" && token.attrs.href !== undefined) {
                const anchor: FormAnchor = { href: token.attrs.href.trim(), text: "" };

                anchors.push(anchor);
                open.push({ anchor, fallback: token.attrs["aria-label"] ?? token.attrs.title ?? "", parts: [] });
            } else if (token.type === "close" && token.name === "a") {
                finish();
            } else if (token.type === "open" || token.type === "close") {
                text.push(" ");
            }
        }

        index = next;
    }

    while (open.length > 0) {
        finish();
    }

    return { anchors, isCut, text: clean(text.join("")) };
};

/** The element's own range: its open tag up to and with its end tag. */
const rangeOf = (reading: Reading, element: number): readonly [number, number] => [element, endOf(reading, element) + 1];

/** Whether an element is too broad to hold a form's note: it holds the page's heading, another form, or more than `MAX_NEAR_TEXT` characters. */
const isBroad = (reading: Reading, element: number, form: number, allowed: number): boolean => {
    const { tokens } = reading;
    const [from, to] = rangeOf(reading, element);
    const end = Math.min(to, from + MAX_STEPS, tokens.length);

    for (let index = from + 1; index < end; index += 1) {
        const token = tokens[index];

        if (token?.type === "open" && ((token.name === "form" && index !== form) || token.name === "h1")) {
            return true;
        }
    }

    return readRange(reading, from, to, allowed).text.length > MAX_NEAR_TEXT;
};

/** The name of the element opened at a token, or undefined for a token that opens none and for an element that has no content (`br`, `img`). */
const elementName = (reading: Reading, index: number): string | undefined => {
    const token = reading.tokens[index];

    return token?.type === "open" && !VOID.has(token.name) ? token.name : undefined;
};

/**
 * The nearest sibling element of `element` in a direction that says something (it holds text or a link), or -1 when there is none, when
 * the nearest is a footer, a banner or another context the form is not in, or when it is too broad.
 */
const neighbourOf = (reading: Reading, element: number, direction: -1 | 1, form: number, allowed: number): number => {
    const { tree } = reading;
    let candidate = direction === -1 ? (tree.prevs[element] ?? -1) : (tree.nexts[element] ?? -1);

    for (let skips = 0; candidate !== -1 && skips <= MAX_SKIPS; skips += 1) {
        const name = elementName(reading, candidate);

        if (name !== undefined) {
            // Another form, a footer, a banner or another context the form is not in: what is beyond it is not this form's.
            if (name === "form" || ((tree.bits[candidate] ?? 0) & ~allowed) !== 0) {
                return -1;
            }

            const [from, to] = rangeOf(reading, candidate);
            const read = readRange(reading, from, to, allowed);

            if (read.text !== "" || read.anchors.length > 0) {
                return isBroad(reading, candidate, form, allowed) ? -1 : candidate;
            }
        }

        candidate = direction === -1 ? (tree.prevs[candidate] ?? -1) : (tree.nexts[candidate] ?? -1);
    }

    return -1;
};

const textLength = (reading: Reading, element: number, allowed: number): number => {
    const [from, to] = rangeOf(reading, element);

    return readRange(reading, from, to, allowed).text.length;
};

/** The ranges around a form that are "near" it, as the header describes them. */
const nearRanges = (reading: Reading, form: number, allowed: number): Array<readonly [number, number]> => {
    const { tokens, tree } = reading;
    const ranges: Array<readonly [number, number]> = [];
    let element = form;

    for (let level = 0; level < MAX_LEVELS; level += 1) {
        const [, close] = rangeOf(reading, element);
        const siblings = [neighbourOf(reading, element, -1, form, allowed), neighbourOf(reading, element, 1, form, allowed)].filter(
            (sibling) => sibling !== -1,
        );

        ranges.push(...siblings.map((sibling) => rangeOf(reading, sibling)));

        // A text that stands straight beside the element, in no element of its own.
        for (const at of [element - 1, close]) {
            if (tokens[at]?.type === "text") {
                ranges.push([at, at + 1]);
            }
        }

        const parent = tree.parents[element] ?? -1;
        const parentToken = tokens[parent];

        if (parentToken?.type !== "open" || NO_CONTAINER.has(parentToken.name)) {
            break;
        }

        // A wrapper that holds text of its own is the container, unless it is too broad, and then nothing above it is near either.
        if (textLength(reading, parent, allowed) > textLength(reading, element, allowed)) {
            if (isBroad(reading, parent, form, allowed)) {
                break;
            }

            ranges.push(rangeOf(reading, parent));
        }

        element = parent;
    }

    return ranges;
};

/** Whether the footer a form is in holds the page: its main area or its heading. It is then no footer, and the form is read as any other. */
const holdsPage = (reading: Reading, root: number): boolean => {
    const [from, to] = rangeOf(reading, root);
    const end = Math.min(to, from + MAX_STEPS, reading.tokens.length);

    for (let index = from + 1; index < end; index += 1) {
        const token = reading.tokens[index];

        if (token?.type === "open" && (token.name === "main" || token.name === "h1")) {
            return true;
        }
    }

    return false;
};

/** The ranges in order, with the ones that overlap or touch made one, so no text or link is read twice. */
const merged = (ranges: ReadonlyArray<readonly [number, number]>): Array<readonly [number, number]> => {
    // eslint-disable-next-line unicorn/no-array-sort -- the TypeScript lib target has no toSorted; the array is a copy
    const ordered = [...ranges].sort((a, b) => a[0] - b[0]);
    const result: Array<readonly [number, number]> = [];

    for (const range of ordered) {
        const last = result.at(-1);

        if (last !== undefined && range[0] <= last[1]) {
            result[result.length - 1] = [last[0], Math.max(last[1], range[1])];
        } else {
            result.push(range);
        }
    }

    return result;
};

const nearOf = (reading: Reading, form: number): Read => {
    const context = reading.tree.contexts[form] ?? 0;
    const root = reading.tree.footerRoots[form] ?? -1;
    const isInFooter = (context & FOOTER) !== 0 && root !== -1 && !holdsPage(reading, root);
    // The footer is the container of a form in it, with its navigation and its header; a banner and what is hidden are not.
    const allowed = isInFooter ? context | FOOTER | HEADER | NAV : context;
    const ranges = isInFooter ? [rangeOf(reading, root)] : nearRanges(reading, form, allowed);
    const reads = merged(ranges).map(([from, to]) => readRange(reading, from, to, allowed));

    return {
        anchors: reads.flatMap((read) => read.anchors),
        isCut: reads.some((read) => read.isCut),
        text: reads
            .map((read) => read.text)
            .join(" ")
            .trim(),
    };
};

const controlOf = (attrs: Record<string, string>, type: string): FormControl => {
    return { autocomplete: lower(attrs.autocomplete).trim(), hint: joined(attrs.name, attrs.id, attrs.placeholder, attrs["aria-label"], attrs.title), type };
};

/** Whether a control is one a person cannot fill in. */
const isInert = (attrs: Record<string, string>): boolean => attrs.disabled !== undefined || attrs.readonly !== undefined;

const controlsOf = (reading: Reading, form: number, to: number): { buttons: string[]; controls: FormControl[]; isCut: boolean } => {
    const { clean, meter, tokens, tree } = reading;
    const controls: FormControl[] = [];
    const buttons: string[] = [];
    const end = Math.min(to, tokens.length);
    let steps = 0;
    let isCut = false;

    for (let index = form + 1; index < end;) {
        if (steps >= MAX_STEPS || meter.left <= 0) {
            isCut = true;

            break;
        }

        steps += 1;
        meter.left -= 1;

        const token = tokens[index];
        let next = index + 1;

        if (token?.type === "open" && ((tree.contexts[index] ?? 0) & HIDDEN) === 0) {
            const { attrs, name } = token;
            const type = lower(attrs.type).trim() || "text";

            if (name === "input" && BUTTON_TYPES.has(type)) {
                if (buttons.length < MAX_BUTTONS) {
                    buttons.push(clean(attrs.value ?? attrs.alt ?? ""));
                }
            } else if (name === "input" && !isInert(attrs)) {
                controls.push(controlOf(attrs, type));
            } else if ((name === "textarea" || name === "select") && !isInert(attrs)) {
                controls.push(controlOf(attrs, name));
            } else if (name === "button" && type !== "reset" && buttons.length < MAX_BUTTONS) {
                const label = readRange(reading, index + 1, Math.min(endOf(reading, index), index + 1 + MAX_BUTTON_TOKENS), ~HIDDEN).text;

                buttons.push(label === "" ? clean(attrs["aria-label"] ?? attrs.value ?? "") : label);
            }

            // The choices of a select are no controls.
            next = CHOICES.has(name) ? Math.max(next, Math.min(endOf(reading, index), end)) : next;
        }

        index = next;
    }

    return { buttons: buttons.filter((button) => button !== ""), controls, isCut };
};

/** Whether a mount point of a script-built page has nothing in it but scripts. */
const isEmptyMount = (reading: Reading, element: number): boolean => {
    const { tokens } = reading;
    const [from, to] = rangeOf(reading, element);

    return tokens
        .slice(from + 1, Math.min(to, from + 200))
        .every(
            (token) =>
                (token.type === "text" && token.text.trim() === "") ||
                token.type === "close" ||
                token.type === "raw" ||
                (token.type === "open" && token.name === "script"),
        );
};

/** The forms of a page, at most `MAX_FORMS`: none of those in a `noscript` or `template`, and none of a shop's cart. */
const readForms = (tokens: ReadonlyArray<Token>, clean: Clean): PageForms => {
    const tree = treeOf(tokens);
    const reading: Reading = { clean, meter: { left: MAX_PAGE_STEPS }, tokens, tree };
    const forms: ParsedForm[] = [];
    let isCut = tree.isCut;

    for (const index of tree.forms) {
        const token = tokens[index];
        const context = tree.contexts[index] ?? 0;

        if (token?.type !== "open" || (context & HIDDEN) !== 0 || CART_FORM.test(joined(token.attrs.id, token.attrs.class, token.attrs.action))) {
            continue;
        }

        if (forms.length >= MAX_FORMS) {
            isCut = true;

            break;
        }

        // Everything inside the form counts, the footer and the navigation of the form's own markup included.
        const inside = readRange(reading, index + 1, endOf(reading, index), ~HIDDEN);
        const near = nearOf(reading, index);
        const controls = controlsOf(reading, index, endOf(reading, index));

        forms.push({
            action: token.attrs.action?.trim() ?? "",
            anchors: inside.anchors,
            buttons: controls.buttons,
            controls: controls.controls,
            isCut: inside.isCut || near.isCut || controls.isCut,
            isInFooter: (context & FOOTER) !== 0,
            near: { anchors: near.anchors, text: near.text },
            traits: joined(token.attrs.id, token.attrs.class, token.attrs.role, token.attrs.name, token.attrs["aria-label"], token.attrs.action),
            text: inside.text,
        });
    }

    return {
        forms,
        frames: tree.frames,
        hasShadowForm: tree.shadowForms > 0,
        isAppShell: tree.hasScriptSource && tree.shells.some((shell) => isEmptyMount(reading, shell)),
        isCut,
    };
};

/** The forms of some markup. */
const formsInHtml = (html: string): PageForms => readForms(tokenize(html), (text) => collapse(decodeEntities(text)));

const cache = new WeakMap<PageResponse, PageForms>();

/** The forms of a page; read once, then reused by every rule, and not at all when no rule asks. */
const formsOfPage = (page: PageResponse): PageForms => {
    const cached = cache.get(page);

    if (cached) {
        return cached;
    }

    const result = formsInHtml(page.body);

    cache.set(page, result);

    return result;
};

export type { FormAnchor, FormControl, NearForm, PageForms, ParsedForm };
export { formsInHtml, formsOfPage };
