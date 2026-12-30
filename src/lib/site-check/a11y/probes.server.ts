import type { Page } from "playwright-core";

import type {
    A11yFocusFacts,
    A11yProbe,
    A11yProbeFailure,
    A11yProbeNodes,
    A11yProbes,
    A11yReflowFacts,
    A11yTextSpacingFacts,
} from "@/lib/site-check/a11y/types";
import { MAX_PROBE_NODES } from "@/lib/site-check/a11y/types";
import { MAX_QUOTE_LENGTH, truncateQuote } from "@/lib/site-check/message";

/**
 * Three probes that measure in the browser what axe-core cannot: whether the page reflows at a viewport 320 CSS px wide
 * (WCAG 1.4.10), whether text is cut off when the spacing of WCAG 1.4.12 is applied, and where keyboard focus goes and
 * whether it can be seen (2.4.3, 2.4.7, and a trap as 2.1.2 describes). They run on a page that axe has already read, one after
 * the other, each inside what is left of one budget. The programs are plain expressions for `page.evaluate`, as axe's
 * is, so a page's Content-Security-Policy does not stop them, and they change the page only for the moment they measure: the
 * spacing sheet is removed again, and the focus is put back.
 *
 * The page is hostile input, as it is for axe: what comes back is read field by field and cut again here, and only selectors
 * (at most 200 characters) and counts leave this module. A hung `page.evaluate` cannot be cancelled, so after a probe has
 * timed out no other probe starts on the page, and the caller closes its context. A probe that fails gives its reason and never an
 * empty result that would read as clean; the caller keeps what axe found whatever happens here.
 */

/** What one page's probes may take together. */
const MAX_PROBE_MS = 8000;
/** A probe is not started with less time than this. */
const MIN_PROBE_MS = 400;
const MAX_TAB_PRESSES = 60;
/** The viewport of 1.4.10: 320 CSS px wide, 256 high (the 1280 by 1024 of the criterion at 400 % zoom). */
const REFLOW_VIEWPORT = { height: 256, width: 320 } as const;
const REFLOW_SETTLE_MS = 150;
/** A frame or a closed shadow root holds focus for as many presses as it has controls; this many are waited for before the same element counts as a stuck one. */
const HELD_PRESSES = 20;
/** The same element after this many reads in a row is one focus cannot leave. */
const STUCK_READS = 3;
/** The tolerances of the reading order, in CSS px: two controls whose centres are within about a line are on one row; moving back by less than this is not a jump. */
const SAME_ROW_PX = 8;
const BACK_LEFT_PX = 120;
const BACK_UP_PX = 100;
/** Going up the page is the order of the page when the next control stands this far to the right of the last (the column after it). */
const NEXT_COLUMN_PX = 120;

/** The part of a Playwright page the probes need, so a test or another driver can stand in. */
type ProbePage = Pick<Page, "evaluate" | "keyboard" | "setViewportSize" | "viewportSize" | "waitForTimeout">;

/** A probe that ends without judging the page, and why: it ran out of time, or a dialog held focus. */
class ProbeStop extends Error {
    public readonly reason: "dialog-open" | "timeout";

    public constructor(reason: "dialog-open" | "timeout") {
        super(reason);
        this.reason = reason;
    }
}

/** `cancel` is aborted when a probe has run out of time, so a loop that cannot be cancelled stops at its next step. */
const withTimeout = async <T>(work: Promise<T>, timeoutMs: number, cancel: AbortController): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
        return await Promise.race([
            work,
            new Promise<never>((_resolve, reject) => {
                timer = setTimeout(() => {
                    cancel.abort();
                    reject(new ProbeStop("timeout"));
                }, timeoutMs);
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
};

/**
 * The code every program shares: how an element is named. An id that is a plain word and unique is the name, else the tag with
 * up to two classes and, among equal siblings, its position, joined to the parents' names up to five levels. Backticks and
 * anything outside a plain name are left out, since the selector ends up in a report.
 */
const SHARED = `
const MAX_SELECTOR = ${String(MAX_QUOTE_LENGTH)};
const hostOf = (node) => {
    const root = node.getRootNode();

    return root instanceof ShadowRoot ? root.host : null;
};
const parentOf = (node) => node.parentElement || hostOf(node);
const plain = (text) => /^[A-Za-z_][A-Za-z0-9_-]{0,60}$/.test(text);
const part = (el) => {
    const tag = el.localName;

    if (plain(el.id) && document.querySelectorAll("#" + el.id).length === 1) {
        return "#" + el.id;
    }

    let name = tag;
    const classes = Array.from(el.classList).filter((entry) => plain(entry)).slice(0, 2);

    if (classes.length > 0) {
        name += "." + classes.join(".");
    }

    const siblings = el.parentElement ? Array.from(el.parentElement.children).filter((entry) => entry.localName === tag) : [];

    return siblings.length > 1 ? name + ":nth-of-type(" + String(siblings.indexOf(el) + 1) + ")" : name;
};
const selectorOf = (el) => {
    const parts = [];
    let current = el;

    while (current && current.nodeType === 1 && current !== document.documentElement && parts.length < 5) {
        const name = part(current);

        parts.unshift(name);

        if (name.startsWith("#")) {
            break;
        }

        current = parentOf(current);
    }

    return parts.join(" > ").slice(0, MAX_SELECTOR);
};
`;

/** Elements whose width a page may not shrink to 320 px: data tables, code, embedded maps and media (the exceptions of 1.4.10). */
const REFLOW_EXCEPTIONS =
    'table, pre, code, kbd, samp, canvas, video, iframe, object, embed, .leaflet-container, .mapboxgl-map, .maplibregl-map, .gm-style, [role="application"]';

/**
 * Measures the page at its current viewport (the caller sets 320 px wide). A page whose sideways scroll comes only from the parts the
 * criterion excepts (a data table, code, a map, media) does not fail: those parts are given the fix the criterion allows (a width
 * of at most the window, and their own scroll), the page is measured again, and the sheet is removed.
 */
const REFLOW_PROGRAM = `(() => {
${SHARED}
    const limit = ${String(MAX_PROBE_NODES)};
    const root = document.scrollingElement || document.documentElement;
    const width = window.innerWidth;

    if (root.scrollWidth <= root.clientWidth + 1) {
        return { count: 0, overflows: false, selectors: [] };
    }

    const wide = new Set();
    const elements = Array.from(document.body ? document.body.querySelectorAll("*") : []).slice(0, 5000);
    const isContained = (el) => {
        for (let parent = el.parentElement; parent && parent !== document.body && parent !== document.documentElement; parent = parent.parentElement) {
            const style = getComputedStyle(parent);

            if (style.overflowX !== "visible" && parent.getBoundingClientRect().right <= width + 1) {
                return true;
            }
        }

        return false;
    };

    for (const el of elements) {
        const rect = el.getBoundingClientRect();

        if (rect.width > 0 && rect.height > 0 && rect.right > width + 1 && !el.closest(${JSON.stringify(REFLOW_EXCEPTIONS)}) && getComputedStyle(el).position !== "fixed" && !isContained(el)) {
            wide.add(el);
        }
    }

    // The outermost element that sticks out is the one to change; what is inside it only follows.
    const outer = Array.from(wide).filter((el) => !wide.has(el.parentElement));
    // Text that is wider than its box (a long word or address) does not widen the box, but the page still scrolls: the box that holds it is named.
    const range = document.createRange();

    for (const el of elements) {
        const texts = Array.from(el.childNodes).filter((node) => node.nodeType === 3 && node.nodeValue.trim() !== "");

        if (texts.length > 0 && !outer.some((other) => other.contains(el)) && !el.closest(${JSON.stringify(REFLOW_EXCEPTIONS)}) && !isContained(el)) {
            const isWide = texts.some((node) => {
                range.selectNodeContents(node);

                return range.getBoundingClientRect().right > width + 1;
            });

            if (isWide) {
                outer.push(el);
            }
        }
    }

    const sheet = new CSSStyleSheet();
    let overflows = false;

    sheet.replaceSync(${JSON.stringify(REFLOW_EXCEPTIONS)} + " { max-width: 100% !important; overflow-x: auto !important; } table { display: block !important; }");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

    try {
        overflows = root.scrollWidth > root.clientWidth + 1;
    } finally {
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((entry) => entry !== sheet);
    }

    return { count: outer.length, overflows, selectors: outer.slice(0, limit).map((el) => selectorOf(el)) };
})()`;

/**
 * Text that is cut off once the spacing of 1.4.12 is applied. A box that hides its overflow and holds text is measured before and after
 * (its content taller or wider than the box); one cut off only after is reported, innermost first. A box that already cut its text, one that
 * shows an ellipsis or a line clamp, one without a size, and one that holds no text are left out.
 */
const SPACING_PROGRAM = `(async () => {
${SHARED}
    const limit = ${String(MAX_PROBE_NODES)};
    const started = performance.now();
    const hides = (value) => value === "hidden" || value === "clip";
    const boxes = [];

    for (const el of Array.from(document.body ? document.body.querySelectorAll("*") : []).slice(0, 5000)) {
        const style = getComputedStyle(el);
        const isEllipsis = style.textOverflow === "ellipsis" || (style.webkitLineClamp !== undefined && style.webkitLineClamp !== "none" && style.webkitLineClamp !== "");

        if ((hides(style.overflowX) || hides(style.overflowY)) && !isEllipsis && style.display !== "none" && style.visibility !== "hidden" && el.textContent.trim() !== "") {
            boxes.push({ el, x: hides(style.overflowX), y: hides(style.overflowY) });
        }
    }

    const clipped = () => {
        if (performance.now() - started > 4000) {
            throw new Error("slow");
        }

        return new Set(boxes.filter(({ el, x, y }) => el.clientWidth > 1 && el.clientHeight > 1 && ((y && el.scrollHeight > el.clientHeight + 1) || (x && el.scrollWidth > el.clientWidth + 1))).map(({ el }) => el));
    };
    const before = clipped();
    const sheet = new CSSStyleSheet();

    sheet.replaceSync("* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

    try {
        await new Promise((resolve) => setTimeout(resolve, 50));

        const after = Array.from(clipped()).filter((el) => !before.has(el));
        const cut = after.filter((el) => !after.some((other) => other !== el && el.contains(other)));

        return { count: cut.length, selectors: cut.slice(0, limit).map((el) => selectorOf(el)) };
    } finally {
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((entry) => entry !== sheet);
    }
})()`;

/** The state the focus programs keep in the page, under a key a page does not use. */
const FOCUS_KEY = "__lanthariFocusProbe";

/**
 * Starts a walk: takes focus off the page's element, goes to the top, and puts a sheet on the page that ends transitions and smooth scrolling,
 * so what a read finds is the look focus gives at once and the place the page has scrolled to, with no wait. `FOCUS_END_PROGRAM` takes it off.
 */
const FOCUS_START_PROGRAM = `(() => {
    const active = document.activeElement;

    if (active && active !== document.body && active !== document.documentElement && typeof active.blur === "function") {
        active.blur();
    }

    const sheet = new CSSStyleSheet();

    sheet.replaceSync("*, *::before, *::after { transition: none !important; scroll-behavior: auto !important; }");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    window.scrollTo(0, 0);
    Object.defineProperty(window, ${JSON.stringify(FOCUS_KEY)}, { configurable: true, value: { ids: new WeakMap(), last: undefined, next: 1, sheet } });

    return true;
})()`;

const FOCUS_END_PROGRAM = `(() => {
    const state = window[${JSON.stringify(FOCUS_KEY)}];

    if (state && state.sheet) {
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((entry) => entry !== state.sheet);
    }

    return true;
})()`;

/**
 * Reads the element that has focus. The look of the element before it (now without focus) is compared with the look it had
 * with focus, which tells whether focus showed on it. `finish` first takes focus off the last element for the same reason.
 */
const focusReadProgram = (isFinish: boolean): string => `(async () => {
${SHARED}
    const state = window[${JSON.stringify(FOCUS_KEY)}];

    if (!state) {
        return { kind: "lost" };
    }

    // What is drawn: an outline or a border with no style is not, whatever its width, colour and offset say.
    const line = (style, ...rest) => (style === "none" || style === "hidden" ? "none" : [style, ...rest].join(" "));
    const look = (el) => {
        const s = getComputedStyle(el);

        return [
            line(s.outlineStyle, s.outlineWidth, s.outlineColor, s.outlineOffset),
            s.boxShadow,
            line(s.borderTopStyle, s.borderTopWidth, s.borderTopColor),
            line(s.borderRightStyle, s.borderRightWidth, s.borderRightColor),
            line(s.borderBottomStyle, s.borderBottomWidth, s.borderBottomColor),
            line(s.borderLeftStyle, s.borderLeftWidth, s.borderLeftColor),
            s.backgroundColor,
            s.backgroundImage,
            s.color,
            s.textDecorationLine,
            s.filter,
            s.transform,
            s.opacity,
        ].join("|");
    };

    if (${String(isFinish)}) {
        let active = document.activeElement;

        while (active && active.shadowRoot && active.shadowRoot.activeElement) {
            active = active.shadowRoot.activeElement;
        }


        if (active && active !== document.body && active !== document.documentElement && typeof active.blur === "function") {
            active.blur();
        }
    }

    const previous = state.last;
    const result = { kind: "none" };
    // Focus inside a web component's open shadow root: the element that has it, not the host.
    let el = document.activeElement;

    while (el && el.shadowRoot && el.shadowRoot.activeElement) {
        el = el.shadowRoot.activeElement;
    }

    const isElement = el && el !== document.body && el !== document.documentElement;

    if (previous && previous.el.isConnected && previous.el !== el) {
        result.previous = { changed: look(previous.el) !== previous.look, id: previous.id };
    } else if (previous && previous.el === el && !${String(isFinish)}) {
        previous.look = look(el);
    }

    if (isElement) {
        let id = state.ids.get(el);

        if (id === undefined) {
            id = state.next;
            state.next += 1;
            state.ids.set(el, id);
        }

        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        let isFixed = false;
        let isModal = false;

        for (let node = el; node && node.nodeType === 1; node = parentOf(node)) {
            const position = getComputedStyle(node).position;

            if (position === "fixed" || position === "sticky") {
                isFixed = true;
            }
        }

        for (let node = el; node && !isModal; node = hostOf(node)) {
            isModal = node.closest('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]') !== null;
        }

        const isSized = rect.width > 1 && rect.height > 1;
        const isInView = rect.bottom > 0 && rect.right > 0 && rect.top < window.innerHeight && rect.left < window.innerWidth;

        result.kind = "element";
        result.id = id;
        result.selector = selectorOf(el);
        // A frame, or a web component whose shadow root is closed, holds focus inside: what happens there cannot be followed from here.
        result.isOpaque = el.tagName === "IFRAME" || el.tagName === "FRAME" || (el.localName.includes("-") && !el.shadowRoot);
        result.isFixed = isFixed;
        result.isModal = isModal;
        result.isHidden = !isSized || !isInView || style.opacity === "0";
        result.top = rect.top + window.scrollY;
        result.left = rect.left + window.scrollX;
        result.width = rect.width;
        result.height = rect.height;
        result.isRtl = style.direction === "rtl";
        result.viewport = window.innerHeight;

        if (!${String(isFinish)}) {
            state.last = { el, id, look: look(el) };
        }
    }

    if (${String(isFinish)} || !isElement) {
        state.last = undefined;
    }

    return result;
})()`;

/**
 * The controls Tab never reached, once the walk has been through the whole order. A control is a native one (link, button, field, `summary`,
 * an element with `tabindex`) that has no `tabindex` of -1, or an element that acts like one without being one: an ARIA widget role or a click
 * handler on a `div`, `span` or link without `href`, with no `tabindex` and nothing focusable inside or around it. It counts only when it is
 * enabled and can be seen (it has a size, is not hidden, not in an inert or `aria-hidden` branch, not in a closed `details`). Radio buttons
 * (one of a group takes Tab), frames and media are left out. The innermost of nested candidates is named.
 */
const UNREACHABLE_PROGRAM = `(() => {
${SHARED}
    const state = window[${JSON.stringify(FOCUS_KEY)}];

    if (!state) {
        return { kind: "lost" };
    }

    const limit = ${String(MAX_PROBE_NODES)};
    const native = 'a[href], button, input:not([type="hidden"]):not([type="radio"]), select, textarea, summary, [tabindex], [contenteditable=""], [contenteditable="true"]';
    const acts = '[role="button"], [role="link"], [role="checkbox"], [role="switch"], [role="textbox"], [role="searchbox"], [role="combobox"], [role="slider"], [role="spinbutton"], [onclick]';
    const isSeen = (el) => {
        const rect = el.getBoundingClientRect();

        return rect.width > 1 && rect.height > 1 && rect.right + window.scrollX > 0 && rect.bottom + window.scrollY > 0
            && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, opacityProperty: true, visibilityProperty: true })
            && !el.closest('[inert], [aria-hidden="true"]');
    };
    const isOff = (el) => el.matches(":disabled") || el.getAttribute("aria-disabled") === "true" || el.closest("fieldset:disabled") !== null;
    const found = [];
    const all = Array.from(document.querySelectorAll(native + ", " + acts)).slice(0, 3000);

    for (const el of all) {
        if (state.ids.has(el) || isOff(el) || el.matches('body, html, label, iframe, frame, [role="presentation"], [role="none"]') || !isSeen(el)) {
            continue;
        }

        if (el.matches(native)) {
            // A tabindex below 0 takes an element out of the order on purpose; a native control inside a closed branch has no size and was left out above.
            if (el.tabIndex >= 0) {
                found.push(el);
            }
        } else if (!el.hasAttribute("tabindex") && !el.querySelector(native) && !(el.parentElement && el.parentElement.closest(native))) {
            found.push(el);
        }
    }

    const innermost = found.filter((el) => !found.some((other) => other !== el && el.contains(other)));

    return { count: innermost.length, kind: "list", selectors: innermost.slice(0, limit).map((el) => selectorOf(el)) };
})()`;

/** One element focus reached, as the page told it and as it was read here. */
interface FocusStep {
    /** Undefined until the element after it was reached: then whether focus showed on it. */
    changed: boolean | undefined;
    height: number;
    id: number;
    isFixed: boolean;
    isHidden: boolean;
    isModal: boolean;
    isOpaque: boolean;
    /** The text runs from right to left: the order on the line is not judged. */
    isRtl: boolean;
    left: number;
    selector: string;
    top: number;
    viewport: number;
    width: number;
}

/** The fields read from what the page sent back. All are unknown until checked: the page can send anything. */
interface Raw {
    changed?: unknown;
    count?: unknown;
    height?: unknown;
    id?: unknown;
    isFixed?: unknown;
    isHidden?: unknown;
    isModal?: unknown;
    isOpaque?: unknown;
    isRtl?: unknown;
    kind?: unknown;
    left?: unknown;
    overflows?: unknown;
    previous?: unknown;
    selector?: unknown;
    selectors?: unknown;
    top?: unknown;
    viewport?: unknown;
    width?: unknown;
}

/** What `selectorOf` can write: names, `#`, `.`, `:nth-of-type(n)` and ` > `. Anything else a page sent is dropped, since selectors are read as prose. */
const NOT_SELECTOR = /[^\w\s#.:()>-]/g;

const isRecord = (value: unknown): value is Raw => typeof value === "object" && value !== null;

const countOf = (value: unknown, fallback: number): number =>
    typeof value === "number" && Number.isFinite(value) ? Math.max(fallback, Math.min(Math.trunc(value), 1_000_000)) : fallback;

const selectorsOf = (value: unknown): string[] =>
    (Array.isArray(value) ? value.slice(0, MAX_PROBE_NODES) : [])
        .filter((entry): entry is string => typeof entry === "string")
        .map((entry) => truncateQuote(entry.replaceAll(NOT_SELECTOR, ""), MAX_QUOTE_LENGTH))
        .filter((entry) => entry !== "");

const nodesOf = (found: ReadonlyArray<string>, total = found.length): A11yProbeNodes => {
    return { count: Math.max(total, found.length), selectors: found.slice(0, MAX_PROBE_NODES) };
};

/** A position or size the page sent, or 0 when it is not a number: the page can send anything. */
const finiteOf = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** The element a read says has focus, or undefined when focus is on no element. Throws when the page's state is gone (it navigated or was reset). */
const stepOf = (value: unknown): FocusStep | undefined => {
    if (!isRecord(value) || (value.kind !== "element" && value.kind !== "none")) {
        throw new Error("focus state lost");
    }

    if (value.kind === "none" || typeof value.id !== "number" || typeof value.selector !== "string") {
        return undefined;
    }

    return {
        changed: undefined,
        height: finiteOf(value.height),
        id: value.id,
        isFixed: value.isFixed === true,
        isHidden: value.isHidden === true,
        isModal: value.isModal === true,
        isOpaque: value.isOpaque === true,
        isRtl: value.isRtl === true,
        left: finiteOf(value.left),
        selector: truncateQuote(value.selector.replaceAll(NOT_SELECTOR, ""), MAX_QUOTE_LENGTH),
        top: finiteOf(value.top),
        viewport: typeof value.viewport === "number" && Number.isFinite(value.viewport) && value.viewport > 0 ? value.viewport : 800,
        width: finiteOf(value.width),
    };
};

/** The controls the unreachable program found, or undefined when the page's state is gone (not judged). */
const unreachableOf = (value: unknown): A11yProbeNodes | undefined => {
    if (!isRecord(value) || value.kind !== "list") {
        return undefined;
    }

    const selectors = selectorsOf(value.selectors);

    return nodesOf(selectors, countOf(value.count, selectors.length));
};

/** Records whether focus showed on the element a read says it left. */
const noteLook = (steps: ReadonlyArray<FocusStep>, value: unknown): void => {
    if (!isRecord(value) || !isRecord(value.previous)) {
        return;
    }

    const { changed, id } = value.previous;
    const step = steps.find((entry) => entry.id === id);

    if (step !== undefined && typeof changed === "boolean") {
        step.changed = changed;
    }
};

/**
 * Whether Tab went from `before` to `step` against the way a page reads (left to right, top to bottom): up the page by more than `BACK_UP_PX`
 * and not into a column further to the right (a sidebar, then the main column, is the order of the page), or back to the left along one row by
 * more than `BACK_LEFT_PX`. A page written right to left is not judged. A heuristic: `order` in a flex or grid layout, a menu that opens on focus
 * and absolutely placed elements give the same picture without harming anyone.
 */
const isAgainstReading = (before: FocusStep, step: FocusStep): boolean => {
    if (before.isRtl || step.isRtl) {
        return false;
    }

    const rise = before.top + before.height / 2 - (step.top + step.height / 2);
    const shift = step.left + step.width / 2 - (before.left + before.width / 2);
    const isSameRow = Math.abs(rise) <= Math.max(before.height, step.height) / 2 + SAME_ROW_PX;

    if (isSameRow) {
        return shift < -BACK_LEFT_PX;
    }

    return rise > BACK_UP_PX && shift < NEXT_COLUMN_PX;
};

/**
 * What the elements focus reached add up to. Pure, so a test can hand it steps. An element focus reached that has no size or lies
 * outside the viewport is hidden; one whose look is the same with and without focus shows no focus (a hidden or framed one is not
 * asked); one that follows an element more than a viewport further down while it stands further up is a jump back. Elements that are
 * fixed or sticky are left out of the order, as their place on the page moves with the scrolling. One that follows an element against the way the
 * page reads (`isAgainstReading`) and is not already a jump is a departure from the visual order. `unreachable` is passed on as the walk found it.
 */
const judgeFocus = (steps: ReadonlyArray<FocusStep>, presses: number, trap: string | undefined, unreachable?: A11yProbeNodes): A11yFocusFacts => {
    const hidden = steps.filter((step) => step.isHidden && !step.isOpaque);
    const notVisible = steps.filter((step) => !step.isHidden && !step.isOpaque && step.changed === false);
    const isComparable = (step: FocusStep, before: FocusStep): boolean =>
        !step.isFixed && !before.isFixed && !step.isHidden && !before.isHidden && !step.isOpaque && !before.isOpaque;
    const jumps = steps.filter((step, index) => {
        const before = steps[index - 1];

        return before !== undefined && !step.isFixed && !before.isFixed && !step.isHidden && !before.isHidden && step.top < before.top - step.viewport;
    });
    const visualOrder = steps.filter((step, index) => {
        const before = steps[index - 1];

        return before !== undefined && !jumps.includes(step) && isComparable(step, before) && isAgainstReading(before, step);
    });
    const nodes = (list: ReadonlyArray<FocusStep>): A11yProbeNodes =>
        nodesOf(
            list.slice(0, MAX_PROBE_NODES).map((step) => step.selector),
            list.length,
        );

    return { hidden: nodes(hidden), jumps: nodes(jumps), notVisible: nodes(notVisible), presses, trap, unreachable, visualOrder: nodes(visualOrder) };
};

/** What one more element does to the walk: whether it is over, how long focus has stayed on one element, and the trap it found. */
interface Move {
    isDone: boolean;
    /** The walk is over because Tab came round to the first element: the whole order has been through. */
    isWhole?: boolean;
    stuck: number;
    trap: string | undefined;
}

/**
 * Takes the element focus has just reached into the walk. The walk is over when focus has stayed on one element for three reads in a row
 * outside a frame (a frame keeps focus for as many presses as it has controls), when it is back at the first element (the whole order
 * has been through), or when it is back at one it has left. That last case is a trap unless the element is in a dialog: a dialog is closed
 * with the Escape key, so its loop is its purpose. An element that is new is added.
 */
const follow = (steps: FocusStep[], step: FocusStep, stuck: number): Move => {
    if (steps.at(-1)?.id === step.id) {
        const held = stuck + 1;
        const isStuck = held >= (step.isOpaque ? HELD_PRESSES : STUCK_READS - 1);

        return { isDone: isStuck, stuck: held, trap: isStuck && !step.isOpaque ? step.selector : undefined };
    }

    const seen = steps.findIndex((entry) => entry.id === step.id);

    if (seen === -1) {
        steps.push(step);

        return { isDone: false, stuck: 0, trap: undefined };
    }

    return { isDone: true, isWhole: seen === 0, stuck: 0, trap: seen > 0 && !step.isModal ? step.selector : undefined };
};

/**
 * Presses Tab from the top of the page, up to 60 times, and records each element that gets focus until `follow` says the walk is over,
 * focus leaves the page's elements (the end of the order), or the last press. The element focus ends on is then left, to see whether
 * focus showed on it.
 */
const focusProbe = async (page: ProbePage, cancel: AbortController): Promise<A11yFocusFacts> => {
    const steps: FocusStep[] = [];
    let trap: string | undefined;
    let presses = 0;
    let stuck = 0;
    let idle = 0;
    let isLeft = false;
    let isWhole = false;
    let unreachable: A11yProbeNodes | undefined;

    await page.evaluate<unknown>(FOCUS_START_PROGRAM);

    try {
        while (!isLeft && presses < MAX_TAB_PRESSES && !cancel.signal.aborted) {
            // eslint-disable-next-line no-await-in-loop -- the keys are pressed one after the other, on purpose
            await page.keyboard.press("Tab");
            presses += 1;

            // eslint-disable-next-line no-await-in-loop -- see above
            const answer = await page.evaluate<unknown>(focusReadProgram(false));
            const step = stepOf(answer);

            noteLook(steps, answer);

            if (step === undefined) {
                // Focus is on no element: the order has come round, or nothing can be focused at all.
                idle += 1;
                isLeft = steps.length > 0 || idle >= 2;
                isWhole = isLeft;
            } else {
                const move = follow(steps, step, stuck);

                stuck = move.stuck;
                trap = move.trap ?? trap;
                isLeft = move.isDone;
                isWhole = move.isWhole === true;
            }
        }

        if (!cancel.signal.aborted) {
            noteLook(steps, await page.evaluate<unknown>(focusReadProgram(true)));
        }

        // What Tab did not reach is judged only after a walk that went round the whole order, with no frame, closed web component or dialog in it.
        if (!cancel.signal.aborted && isWhole && trap === undefined && !steps.some((step) => step.isOpaque || step.isModal)) {
            unreachable = unreachableOf(await page.evaluate<unknown>(UNREACHABLE_PROGRAM));
        }
    } finally {
        // The page is put back as it was; a page that is gone or hung is closed by the caller.
        if (!cancel.signal.aborted) {
            try {
                await page.evaluate<unknown>(FOCUS_END_PROGRAM);
            } catch {
                // Nothing to put back on a page that is gone.
            }
        }
    }

    // A walk that stayed inside a dialog or banner says nothing about the page behind it.
    if (steps.length > 0 && steps.every((step) => step.isModal)) {
        throw new ProbeStop("dialog-open");
    }

    return judgeFocus(steps, presses, trap, unreachable);
};

const reflowProbe = async (page: ProbePage): Promise<A11yReflowFacts> => {
    const original = page.viewportSize();

    await page.setViewportSize(REFLOW_VIEWPORT);
    await page.waitForTimeout(REFLOW_SETTLE_MS);

    const answer = await page.evaluate<unknown>(REFLOW_PROGRAM);

    // The window as it was, for the probe that follows.
    if (original !== null) {
        await page.setViewportSize(original);
        await page.waitForTimeout(REFLOW_SETTLE_MS);
    }

    if (!isRecord(answer) || typeof answer.overflows !== "boolean") {
        throw new TypeError("reflow answer");
    }

    const selectors = selectorsOf(answer.selectors);

    return { elements: nodesOf(selectors, countOf(answer.count, selectors.length)), overflows: answer.overflows };
};

const spacingProbe = async (page: ProbePage): Promise<A11yTextSpacingFacts> => {
    const answer = await page.evaluate<unknown>(SPACING_PROGRAM);

    if (!isRecord(answer) || !Array.isArray(answer.selectors)) {
        throw new TypeError("spacing answer");
    }

    const selectors = selectorsOf(answer.selectors);

    return { clipped: nodesOf(selectors, countOf(answer.count, selectors.length)) };
};

interface ProbeOptions {
    /** How long all three probes may take together. At most 8 seconds. */
    budgetMs: number;
}

/**
 * Runs the probes one after the other on a loaded page: the text spacing, the reflow (which changes the viewport, and puts it back),
 * then the focus walk, which takes the most round trips and so is the first to run out of time on a slow browser. Each gets what is
 * left of the budget. The first one that times out ends the run: the others are then `timeout` too, since a program that hangs in
 * the page keeps the page's thread.
 */
const runProbes = async (page: ProbePage, options: ProbeOptions): Promise<A11yProbes> => {
    const deadline = Date.now() + Math.min(MAX_PROBE_MS, options.budgetMs);
    const cancel = new AbortController();
    let stoppedBy: A11yProbeFailure | undefined;

    const run = async <T>(work: () => Promise<T>): Promise<A11yProbe<T>> => {
        if (stoppedBy !== undefined) {
            return { reason: stoppedBy, state: "not-tested" };
        }

        const left = deadline - Date.now();

        if (left < MIN_PROBE_MS) {
            return { reason: "deadline", state: "not-tested" };
        }

        try {
            const facts = await withTimeout(work(), left, cancel);

            return { state: "done" as const, ...facts };
        } catch (error) {
            const reason = error instanceof ProbeStop ? error.reason : "error";

            // A program that hangs in the page keeps its thread: nothing more is started on it.
            stoppedBy = reason === "timeout" ? "timeout" : undefined;

            return { reason, state: "not-tested" };
        }
    };

    // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- the probes share one page and one time budget, so each starts after the last
    const spacing = await run(async () => spacingProbe(page));
    // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- the probes share one page and one time budget, so each starts after the last
    const reflow = await run(async () => reflowProbe(page));
    // react-doctor-disable-next-line react-doctor/server-sequential-independent-await -- the probes share one page and one time budget, so each starts after the last
    const focus = await run(async () => focusProbe(page, cancel));

    return { focus, reflow, spacing };
};

export type { FocusStep, ProbePage };
export { judgeFocus, MAX_PROBE_MS, runProbes };
