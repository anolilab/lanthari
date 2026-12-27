import { randomUUID } from "node:crypto";

import type { Page } from "playwright-core";

import type { A11yPage, A11yPass, A11yRuleResult, A11yShot } from "@/lib/site-check/a11y/types";
import { mapPasses, MAX_SHOT_BYTES, MAX_SHOTS_PER_SCAN, passesOf } from "@/lib/site-check/a11y/types";
import { isRecord } from "@/lib/site-check/guards";
import { MAX_QUOTE_LENGTH } from "@/lib/site-check/message";

/**
 * A picture of the first affected element of each violated rule of a page, clipped around the element and highlighted. Off unless the scan
 * asks for it (`ScanRequest.screenshots`); the bytes stay in memory and are never written to disk.
 *
 * What a picture may show is limited on purpose, because a customer's page holds names, prices and typed values:
 *
 * - Native form controls are masked with a solid colour (`MASKED_FIELDS`): `input` (not checkbox or radio), `textarea`, `select` and
 *   `[contenteditable]`, in the main document, in open shadow roots and in the frames that exist when the picture is taken. Playwright draws the
 *   mask over the control's box in the picture only; the page is not changed by it. NOT masked: custom widgets that show a value as plain text
 *   (an element with an ARIA role standing in for a field), controls in closed shadow roots, anything drawn on a canvas, and frames attached
 *   after the picture was started. The scan uses a fresh browser context, types nothing and has no login, so such a value can only be one the
 *   page itself shows to every visitor (a default or one echoed from the address), but the picture is not a guarantee that no such text is on it.
 * - Never on a page of the logged-in step, and never on a page the check reached by typing into a field (`addShots` returns the page unchanged).
 * - Only an element of the main document that its selector finds exactly once. A path through a shadow root or a frame (` >> `) is skipped, and so is
 *   an element that is hidden or has an empty box. The page itself (`html`, `body`) is no element: a rule about the whole document gets no picture.
 * - At most `MAX_SHOTS_PER_SCAN` pictures per scan, each at most `MAX_SHOT_BYTES` as an image and 600 by 400 CSS pixels.
 *
 * The page is left exactly as it was found: the outline is set as an inline style and the style attribute is put back as it was (or removed), and every
 * scroll position that scrolling the element into view may have moved is restored. When that restore is not confirmed, the caller does not go on
 * with the page (`clean: false`). A picture that cannot be taken is skipped without a trace: no error and no finding.
 */

const MAX_SHOT_WIDTH = 600;
const MAX_SHOT_HEIGHT = 400;
const MARGIN_PX = 40;
const OUTLINE_PX = 3;
/** The JPEG qualities tried in turn, from the best down; an image that is still too large at the last one is dropped. */
const QUALITIES: ReadonlyArray<number> = [80, 65, 50, 35, 20];
const MASK_COLOR = "#6b7280";
/** Every control a person types into or picks a value in. Checkboxes and radio buttons show a state, not a text. */
const MASKED_FIELDS = 'input:not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable]';
/** A page's pictures take at most this long together. */
const MAX_SHOT_MS = 5000;
/** A picture is not started with less time than this. */
const MIN_SHOT_MS = 1500;
/** What the rest of a page's work (its probes and its close) keeps when the pictures are taken. */
const SHOT_RESERVE_MS = 3000;
/** How long after the budget a step that does not come back is still waited for. */
const GRACE_MS = 500;
/** A lower quality is not tried with less time than this. */
const MIN_STEP_MS = 500;

/** The part of a Playwright page the capture needs. */
type ShotPage = Pick<Page, "evaluate" | "frames" | "screenshot">;

interface Box {
    height: number;
    width: number;
    x: number;
    y: number;
}

interface ShotCounter {
    /** Takes one of the scan's places, or says there is none. Taken before the first await, so pages read side by side cannot pass the limit. */
    claim: () => boolean;
    /** Gives a place back when the picture was not taken. */
    release: () => void;
}

const createShotCounter = (max = MAX_SHOTS_PER_SCAN): ShotCounter => {
    let used = 0;

    return {
        claim: () => {
            if (used >= max) {
                return false;
            }

            used += 1;

            return true;
        },
        release: () => {
            used -= 1;
        },
    };
};

/**
 * The part of the screen to take: the element's box plus a margin, inside the viewport, and cut to the largest size from its top left. An element
 * larger than the largest size shows its top left corner, where its outline starts. Undefined when nothing of it is in view.
 */
const clipOf = (box: Box, viewport: { height: number; width: number }): Box | undefined => {
    const left = Math.max(0, Math.floor(box.x - MARGIN_PX));
    const top = Math.max(0, Math.floor(box.y - MARGIN_PX));
    const right = Math.min(viewport.width, Math.ceil(box.x + box.width + MARGIN_PX));
    const bottom = Math.min(viewport.height, Math.ceil(box.y + box.height + MARGIN_PX));
    const width = Math.min(MAX_SHOT_WIDTH, right - left);
    const height = Math.min(MAX_SHOT_HEIGHT, bottom - top);

    return width < 1 || height < 1 ? undefined : { height, width, x: left, y: top };
};

/** The first image of the qualities that is small enough, or undefined when time or the last quality runs out. `take` gives the bytes at one quality. */
const fitJpeg = async (
    take: (quality: number) => Promise<Buffer>,
    hasTime: () => boolean,
    qualities: ReadonlyArray<number> = QUALITIES,
    maxBytes = MAX_SHOT_BYTES,
): Promise<Buffer | undefined> => {
    for (const quality of qualities) {
        if (!hasTime()) {
            return undefined;
        }

        // eslint-disable-next-line no-await-in-loop -- each step lowers the quality of the one before
        const bytes = await take(quality);

        if (bytes.length <= maxBytes) {
            return bytes;
        }
    }

    return undefined;
};

/** A compound that starts with `html` or `body` as a whole name: `body`, `body.home`, `html:not([lang])`, not `bodyguard` or `html-foo`. A plain anchored pattern with no repeat. */
const PAGE_TAG = /^(?:html|body)(?![\w-])/i;

/**
 * Whether the last compound of a selector names the page itself. The selector comes from the page being scanned, so it is cut to its last 200 characters
 * and split on whitespace and the combinators `>`, `+` and `~` with a single character class, never matched as a whole by a pattern that can backtrack.
 */
const NAMES_THE_PAGE = (selector: string): boolean => {
    const compound = selector
        .slice(-MAX_QUOTE_LENGTH)
        .split(/[\s>+~]+/)
        .filter((part) => part !== "")
        .at(-1);

    return compound !== undefined && PAGE_TAG.test(compound);
};

/**
 * The selector of an element of the main document that the scan can name again: not cut short, not a path through a shadow root or a frame, and not the
 * page itself (a rule about the whole document, such as a missing `lang`, would give the top of the page, which is not the element).
 */
const isPlainSelector = (selector: string): boolean =>
    selector !== "" && selector.length < MAX_QUOTE_LENGTH && !selector.includes(" >> ") && !NAMES_THE_PAGE(selector);

/** The program that runs in the page: finds the element, scrolls it into view and outlines it. Everything it changes is kept under `token` for `restore`. */
const prepare = ({ outline, selector, token }: { outline: number; selector: string; token: string }): unknown => {
    let element: Element | undefined;

    try {
        const found = document.querySelectorAll(selector);

        element = found.length === 1 ? found[0] : undefined;
    } catch {
        return undefined;
    }

    if (element === undefined || !("style" in element) || !(element.style instanceof CSSStyleDeclaration)) {
        return undefined;
    }

    // Whatever its selector looks like (`.home` on the body), the page itself is not an element of it.
    if (element === document.documentElement || element === document.body) {
        return undefined;
    }

    if (typeof element.checkVisibility === "function" && !element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) {
        return undefined;
    }

    const first = element.getBoundingClientRect();

    if (first.width < 1 || first.height < 1) {
        return undefined;
    }

    // The positions that scrolling into view may move: every ancestor that scrolls, and the window.
    const scrolls: Array<[Element, number, number]> = [];

    for (let node = element.parentElement; node !== null; node = node.parentElement) {
        if (node.scrollHeight > node.clientHeight || node.scrollWidth > node.clientWidth) {
            scrolls.push([node, node.scrollLeft, node.scrollTop]);
        }
    }

    // Not a DOM change: a property of the window under a name the page does not know, removed again by `restore`.
    Object.defineProperty(window, token, {
        configurable: true,
        value: { element, scrolls, style: element.getAttribute("style"), x: window.scrollX, y: window.scrollY },
    });

    // An element larger than the viewport is shown from its top left, where its outline starts; centring it would show its middle.
    element.scrollIntoView({
        behavior: "instant",
        block: first.height > window.innerHeight ? "start" : "center",
        inline: first.width > window.innerWidth ? "start" : "center",
    });
    element.style.setProperty("outline", `${String(outline)}px solid #e5004d`, "important");
    element.style.setProperty("outline-offset", "0", "important");

    const box = element.getBoundingClientRect();

    return { box: { height: box.height, width: box.width, x: box.x, y: box.y }, viewport: { height: window.innerHeight, width: window.innerWidth } };
};

/** The program that puts the page back as `prepare` found it. True when nothing is left to put back, or all of it was. */
const restore = (token: string): boolean => {
    const state: unknown = Reflect.get(window, token);

    if (state === undefined) {
        return true;
    }

    const saved = state as { element: Element; scrolls: Array<[Element, number, number]>; style: string | null; x: number; y: number };
    let isRestored = true;

    try {
        if (saved.style === null) {
            saved.element.removeAttribute("style");
        } else {
            saved.element.setAttribute("style", saved.style);
        }

        for (const [node, left, top] of saved.scrolls) {
            node.scrollTo({ behavior: "instant", left, top });
        }

        window.scrollTo({ behavior: "instant", left: saved.x, top: saved.y });
    } catch {
        isRestored = false;
    }

    Reflect.deleteProperty(window, token);

    return isRestored;
};

const sized = (value: unknown, minimum: number): number | undefined =>
    typeof value === "number" && Number.isFinite(value) && value >= minimum ? value : undefined;

/** What the page answered to `prepare`. The page is hostile input: every number is checked. */
const preparedOf = (value: unknown): { box: Box; viewport: { height: number; width: number } } | undefined => {
    const { box, viewport } = isRecord(value) ? value : {};
    const { height, width, x, y } = isRecord(box) ? box : {};
    const { height: viewHeight, width: viewWidth } = isRecord(viewport) ? viewport : {};
    const read = { height: sized(height, 0), width: sized(width, 0), x: sized(x, -1e6), y: sized(y, -1e6) };
    const view = { height: sized(viewHeight, 1), width: sized(viewWidth, 1) };

    if (
        read.height === undefined ||
        read.width === undefined ||
        read.x === undefined ||
        read.y === undefined ||
        view.height === undefined ||
        view.width === undefined
    ) {
        return undefined;
    }

    return { box: { height: read.height, width: read.width, x: read.x, y: read.y }, viewport: { height: view.height, width: view.width } };
};

/** One element's picture, or none, and whether the page is back as it was. */
const shotOf = async (page: ShotPage, selector: string, stopAt: number): Promise<{ clean: boolean; shot?: A11yShot }> => {
    const token = `__lanthari_${randomUUID()}`;
    let shot: A11yShot | undefined;

    try {
        const prepared = preparedOf(await page.evaluate(prepare, { outline: OUTLINE_PX, selector, token }));
        const clip = prepared === undefined ? undefined : clipOf(prepared.box, prepared.viewport);

        if (clip !== undefined) {
            const mask = page.frames().map((frame) => frame.locator(MASKED_FIELDS));
            // `caret: "initial"`: hiding the caret rewrites the style attribute of every text field (even after it is put back), and the fields are masked anyway.
            const bytes = await fitJpeg(
                async (quality) =>
                    page.screenshot({
                        caret: "initial",
                        clip,
                        mask,
                        maskColor: MASK_COLOR,
                        quality,
                        scale: "css",
                        timeout: Math.max(1, stopAt - Date.now()),
                        type: "jpeg",
                    }),
                () => stopAt - Date.now() >= MIN_STEP_MS,
            );

            if (bytes !== undefined) {
                shot = { base64: bytes.toString("base64"), height: clip.height, mime: "image/jpeg", width: clip.width };
            }
        }
    } catch {
        // A picture that cannot be taken is skipped: no error and no finding.
    }

    try {
        const isClean = await page.evaluate(restore, token);

        return { clean: isClean, ...(shot !== undefined && { shot }) };
    } catch {
        return { clean: false };
    }
};

interface ShotOptions {
    /** How long all pictures of the page may take together. Under `MIN_SHOT_MS` none is taken. */
    budgetMs: number;
    counter: ShotCounter;
}

/** How much time the pictures of a page may take, given what is left of its time and what the pages after it keep back. Zero for none. */
const shotBudget = (remainingMs: number, reserveMs: number): number => {
    const budget = Math.min(MAX_SHOT_MS, remainingMs - reserveMs - SHOT_RESERVE_MS);

    return budget < MIN_SHOT_MS ? 0 : budget;
};

/**
 * The page with a picture on the first element of each violated rule, in the order of the passes and rules. `clean` is false when the page may not
 * be as it was found (a step did not come back, or the restore was not confirmed): the caller must not run anything else on it. The page itself
 * is returned unchanged when nothing was taken.
 */
const addShots = async (page: ShotPage, scanned: A11yPage, { budgetMs, counter }: ShotOptions): Promise<{ clean: boolean; page: A11yPage }> => {
    if (scanned.state !== "scanned" || scanned.role === "logged-in" || budgetMs < MIN_SHOT_MS) {
        return { clean: true, page: scanned };
    }

    const targets = passesOf(scanned)
        .flatMap((pass) => pass.violations.map((rule) => ({ rule, selector: rule.nodes[0]?.selector ?? "" })))
        .filter((target) => isPlainSelector(target.selector));
    const stopAt = Date.now() + budgetMs;
    const shots = new Map<A11yRuleResult, A11yShot>();
    let isStopped = false;
    let isClean = true;
    // Whether a place of the counter is held by a picture that is still being taken.
    let isHolding = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const work = (async (): Promise<void> => {
        for (const { rule, selector } of targets) {
            if (isStopped || stopAt - Date.now() < MIN_SHOT_MS || !counter.claim()) {
                return;
            }

            isHolding = true;

            // eslint-disable-next-line no-await-in-loop -- the page is changed and put back for one element at a time
            const result = await shotOf(page, selector, stopAt);

            // The time ran out meanwhile: the place was given back, and this result is not used.
            if (isStopped) {
                return;
            }

            isHolding = false;

            if (result.shot === undefined) {
                counter.release();
            } else {
                shots.set(rule, result.shot);
            }

            if (!result.clean) {
                isClean = false;

                return;
            }
        }
    })();
    const late = new Promise<false>((resolve) => {
        timer = setTimeout(() => {
            resolve(false);
        }, budgetMs + GRACE_MS);
    });

    // A step of a hostile page that never comes back must not take the page's time: what was taken so far stays, and the page is no longer used.
    const finished = await Promise.race([work.then(() => true), late]);

    clearTimeout(timer);
    isStopped = true;

    if (!finished && isHolding) {
        counter.release();
    }

    const withShots = (pass: A11yPass): A11yPass => {
        return {
            ...pass,
            violations: pass.violations.map((rule): A11yRuleResult => {
                const shot = shots.get(rule);
                const [first, ...rest] = rule.nodes;

                return shot === undefined || first === undefined ? rule : { ...rule, nodes: [{ ...first, shot }, ...rest] };
            }),
        };
    };

    if (shots.size === 0) {
        return { clean: finished && isClean, page: scanned };
    }

    return {
        clean: finished && isClean,
        page: mapPasses(scanned, withShots),
    };
};

export type { ShotCounter, ShotOptions, ShotPage };
export { addShots, clipOf, createShotCounter, fitJpeg, isPlainSelector, MASK_COLOR, MAX_SHOT_BYTES, MAX_SHOTS_PER_SCAN, shotBudget };
