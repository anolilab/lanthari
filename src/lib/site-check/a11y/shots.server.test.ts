/* eslint-disable @typescript-eslint/no-unsafe-type-assertion -- a fake of the browser's page, which is far larger than what the capture uses */
import { describe, expect, it, vi } from "vitest";

import { emptyPass } from "@/lib/site-check/a11y/page";
import type { ShotPage } from "@/lib/site-check/a11y/shots.server";
import { addShots, clipOf, createShotCounter, fitJpeg, isPlainSelector, MAX_SHOT_BYTES, shotBudget } from "@/lib/site-check/a11y/shots.server";
import type { A11yPage, A11yRuleResult } from "@/lib/site-check/a11y/types";

/** The size loop, the counter, the skip rules and the clip, with a fake page: no browser. The pictures in a real browser are in `shots.browser.test.ts`. */

const rule = (id: string, selector: string, count = 2): A11yRuleResult => {
    return {
        id,
        impact: "serious",
        nodeCount: count,
        nodes: Array.from({ length: count }, (_value, index) => ({ selector: index === 0 ? selector : `${selector}-${String(index)}`, snippet: "<x>" })),
    };
};

const pageWith = (violations: A11yRuleResult[], overrides: Partial<A11yPage> = {}): A11yPage => {
    return {
        baseline: { ...emptyPass(), violations },
        role: "start",
        state: "scanned",
        url: "https://example.test/",
        wcag22: emptyPass(),
        ...overrides,
    };
};

interface FakeOptions {
    /** The size in bytes of the image at a quality. */
    bytesAt?: (quality: number) => number;
    /** The selectors the page answers as hidden or missing. */
    missing?: ReadonlySet<string>;
    restored?: boolean;
    screenshotFails?: boolean;
}

/** A page that answers `prepare` with a box, `restore` with a flag, and takes a picture of the size the test says. */
const fakePage = (options: FakeOptions = {}) => {
    const selectors: string[] = [];
    const qualities: number[] = [];
    const page = {
        evaluate: vi.fn(async (_program: unknown, argument: unknown) => {
            if (typeof argument === "string") {
                return options.restored ?? true;
            }

            const { selector } = argument as { selector: string };

            selectors.push(selector);

            return options.missing?.has(selector) === true
                ? undefined
                : { box: { height: 20, width: 100, x: 50, y: 60 }, viewport: { height: 800, width: 1280 } };
        }),
        frames: () => [{ locator: () => ({}) }],
        screenshot: vi.fn(async ({ quality }: { quality: number }) => {
            qualities.push(quality);

            if (options.screenshotFails === true) {
                throw new Error("screenshot failed");
            }

            return Buffer.alloc(options.bytesAt?.(quality) ?? 1000);
        }),
    };

    return { page: page as unknown as ShotPage, qualities, raw: page, selectors };
};

/** A page whose use the test can see: the calls are counted. */
const untouched = (): { page: ShotPage; raw: ReturnType<typeof fakePage>["raw"] } => {
    const { page, raw } = fakePage();

    return { page, raw };
};

const BUDGET = 5000;

describe("the counter", () => {
    it("gives out its places once each, and takes one back when it is given back", () => {
        const counter = createShotCounter(2);

        expect([counter.claim(), counter.claim(), counter.claim()]).toStrictEqual([true, true, false]);

        counter.release();

        expect(counter.claim()).toBe(true);
        expect(counter.claim()).toBe(false);
    });

    it("keeps 30 places by default", () => {
        const counter = createShotCounter();

        expect(Array.from({ length: 40 }, () => counter.claim()).filter(Boolean)).toHaveLength(30);
    });
});

describe(fitJpeg, () => {
    const sizes: Record<number, number> = { 20: 90_000, 35: 120_000, 50: 140_000, 65: 200_000, 80: 260_000 };
    const take = (asked: number[]) => async (quality: number) => {
        asked.push(quality);

        return Buffer.alloc(sizes[quality] ?? 0);
    };

    it("lowers the quality step by step until the image is at most 150 KB, and stops there", async () => {
        const asked: number[] = [];
        const bytes = await fitJpeg(take(asked), () => true);

        expect(asked).toStrictEqual([80, 65, 50]);
        expect(bytes?.length).toBe(140_000);
        expect(bytes?.length).toBeLessThanOrEqual(MAX_SHOT_BYTES);
    });

    it("drops the image when the lowest quality is still too large", async () => {
        const asked: number[] = [];

        await expect(fitJpeg(take(asked), () => true, [80, 65], 100)).resolves.toBeUndefined();
        expect(asked).toStrictEqual([80, 65]);
    });

    it("takes no further picture when the time is up", async () => {
        const asked: number[] = [];

        await expect(fitJpeg(take(asked), () => false)).resolves.toBeUndefined();
        expect(asked).toStrictEqual([]);
    });
});

describe(clipOf, () => {
    const viewport = { height: 800, width: 1280 };

    it("takes the element's box and a margin of 40 px on every side", () => {
        expect(clipOf({ height: 20, width: 100, x: 200, y: 300 }, viewport)).toStrictEqual({ height: 100, width: 180, x: 160, y: 260 });
    });

    it("stays inside the viewport", () => {
        expect(clipOf({ height: 20, width: 100, x: 10, y: 5 }, viewport)).toStrictEqual({ height: 65, width: 150, x: 0, y: 0 });
        expect(clipOf({ height: 20, width: 100, x: 1200, y: 790 }, viewport)).toStrictEqual({ height: 50, width: 120, x: 1160, y: 750 });
    });

    it("cuts an element that is larger than 600 by 400 from its top left", () => {
        expect(clipOf({ height: 3000, width: 1280, x: 0, y: 100 }, viewport)).toStrictEqual({ height: 400, width: 600, x: 0, y: 60 });
    });

    it("gives nothing for an element that is not in view", () => {
        expect(clipOf({ height: 20, width: 100, x: 3000, y: 100 }, viewport)).toBeUndefined();
        expect(clipOf({ height: 20, width: 100, x: 10, y: -500 }, viewport)).toBeUndefined();
    });
});

describe(isPlainSelector, () => {
    it("takes a selector of the main document and refuses a path through a shadow root or a frame, a cut one and an empty one", () => {
        expect(isPlainSelector("main > p.pale:nth-of-type(2)")).toBe(true);
        expect(isPlainSelector("#host >> button")).toBe(false);
        expect(isPlainSelector(`${"a".repeat(199)}…`)).toBe(false);
        expect(isPlainSelector("")).toBe(false);
        // The page itself is no element: a rule about the whole document names `html` or `body`.
        for (const page of [
            "html",
            "body",
            "HTML",
            "html > body",
            "body.home",
            "body#top",
            "html:not([lang])",
            "body[data-x=a]",
            "main body",
            "html > body.home:not(.x)",
        ]) {
            expect(isPlainSelector(page), page).toBe(false);
        }

        // A selector comes from the page being scanned: a long chain of classes must not cost time.
        for (const selector of [`body${".a".repeat(30)}>`, `body${".a".repeat(30)}>x`, `body${".a".repeat(5000)}>`, `${"body ".repeat(40)}!`]) {
            const started = performance.now();

            isPlainSelector(selector);
            expect(performance.now() - started).toBeLessThan(50);
        }

        expect(isPlainSelector("div > body#y")).toBe(false);
        expect(isPlainSelector(`body${".a".repeat(30)}>`)).toBe(false);

        // Elements that only look like it.
        for (const element of ["main", "body-copy", "div.body", "#html", ".html > p", "body > main", "p.body-text", "section.html"]) {
            expect(isPlainSelector(element), element).toBe(true);
        }
    });
});

describe(shotBudget, () => {
    it("is what is left after the pages to come and a fixed reserve, at most 5 seconds, and none under 1.5 seconds", () => {
        expect(shotBudget(30_000, 3000)).toBe(5000);
        expect(shotBudget(8000, 3000)).toBe(2000);
        expect(shotBudget(7000, 3000)).toBe(0);
        expect(shotBudget(2000, 0)).toBe(0);
    });
});

describe(addShots, () => {
    it("puts one picture on the first element of each violated rule, and leaves the others and the input as they were", async () => {
        const { page, qualities, selectors } = fakePage();
        const input = pageWith([rule("color-contrast", "p.pale"), rule("image-alt", "img")]);
        const before = JSON.stringify(input);
        const { clean, page: result } = await addShots(page, input, { budgetMs: BUDGET, counter: createShotCounter() });
        const [contrast, alt] = result.baseline.violations;

        expect(clean).toBe(true);
        expect(selectors).toStrictEqual(["p.pale", "img"]);
        expect(qualities).toStrictEqual([80, 80]);
        expect(contrast?.nodes[0]?.shot).toMatchObject({ height: 100, mime: "image/jpeg", width: 180 });
        expect(contrast?.nodes[1]).not.toHaveProperty("shot");
        expect(alt?.nodes[0]?.shot?.base64).toBe(Buffer.alloc(1000).toString("base64"));
        expect(JSON.stringify(input)).toBe(before);
    });

    it("takes at most the places the scan has left, over all pages, and takes the rules in order", async () => {
        const { page, selectors } = fakePage();
        const counter = createShotCounter(3);
        const first = await addShots(page, pageWith([rule("a", "#a"), rule("b", "#b")]), { budgetMs: BUDGET, counter });
        const second = await addShots(page, pageWith([rule("c", "#c"), rule("d", "#d")]), { budgetMs: BUDGET, counter });
        const shots = [...first.page.baseline.violations, ...second.page.baseline.violations].map((entry) => entry.nodes[0]?.shot !== undefined);

        expect(shots).toStrictEqual([true, true, true, false]);
        expect(selectors).toStrictEqual(["#a", "#b", "#c"]);
    });

    it("gives the place of a rule back when its element cannot be pictured, so the next rule has it", async () => {
        const { page } = fakePage({ missing: new Set(["#hidden"]) });
        const { page: result } = await addShots(page, pageWith([rule("a", "#hidden"), rule("b", "#shown")]), {
            budgetMs: BUDGET,
            counter: createShotCounter(1),
        });

        expect(result.baseline.violations.map((entry) => entry.nodes[0]?.shot !== undefined)).toStrictEqual([false, true]);
    });

    it("leaves out a picture that cannot be taken, without an error, and gives its place back", async () => {
        const { page } = fakePage({ screenshotFails: true });
        const counter = createShotCounter(1);
        const input = pageWith([rule("a", "#a")]);
        const { clean, page: result } = await addShots(page, input, { budgetMs: BUDGET, counter });

        expect(clean).toBe(true);
        expect(result).toBe(input);
        expect(counter.claim()).toBe(true);
    });

    it("drops an image that is too large even at the lowest quality, and tries every quality first", async () => {
        const { page, qualities } = fakePage({ bytesAt: () => MAX_SHOT_BYTES + 1 });
        const { page: result } = await addShots(page, pageWith([rule("a", "#a")]), { budgetMs: BUDGET, counter: createShotCounter() });

        expect(qualities).toStrictEqual([80, 65, 50, 35, 20]);
        expect(result.baseline.violations[0]?.nodes[0]).not.toHaveProperty("shot");
    });

    it("reports a page that may not be as it was found, and goes no further on it", async () => {
        const { page, selectors } = fakePage({ restored: false });
        const { clean } = await addShots(page, pageWith([rule("a", "#a"), rule("b", "#b")]), { budgetMs: BUDGET, counter: createShotCounter() });

        expect(clean).toBe(false);
        expect(selectors).toStrictEqual(["#a"]);
    });

    it("does not try an element a selector cannot name again: a path through a shadow root or a frame, a cut selector", async () => {
        const { page, selectors } = fakePage();
        const input = pageWith([rule("a", "#host >> button"), rule("b", `${"a".repeat(199)}…`)]);
        const { page: result } = await addShots(page, input, { budgetMs: BUDGET, counter: createShotCounter() });

        expect(selectors).toStrictEqual([]);
        expect(result).toBe(input);
    });

    it("never touches a page of the logged-in step", async () => {
        const { page, raw } = untouched();
        const input = pageWith([rule("a", "#a")], { role: "logged-in" });
        const { clean, page: result } = await addShots(page, input, { budgetMs: BUDGET, counter: createShotCounter() });

        expect(result).toBe(input);
        expect(clean).toBe(true);
        expect(raw.evaluate).not.toHaveBeenCalled();
        expect(raw.screenshot).not.toHaveBeenCalled();
    });

    it("takes nothing from a page that was not scanned, or when less than the reserve of time is left", async () => {
        const { page, raw } = untouched();
        const missing = pageWith([rule("a", "#a")], { state: "not-scanned" });
        const late = pageWith([rule("a", "#a")]);

        expect((await addShots(page, missing, { budgetMs: BUDGET, counter: createShotCounter() })).page).toBe(missing);
        expect((await addShots(page, late, { budgetMs: 1000, counter: createShotCounter() })).page).toBe(late);
        expect(raw.evaluate).not.toHaveBeenCalled();
    });

    it("stops waiting for a step that does not come back, keeps what it has and says the page is not to be used", async () => {
        const { raw } = fakePage();
        const hung = { ...raw, evaluate: vi.fn(async () => new Promise(() => {})) } as unknown as ShotPage;
        const input = pageWith([rule("a", "#a")]);
        const counter = createShotCounter(1);
        const started = Date.now();
        const { clean, page: result } = await addShots(hung, input, { budgetMs: 1500, counter });

        expect(clean).toBe(false);
        expect(result).toBe(input);
        expect(Date.now() - started).toBeLessThan(3000);
        // The place the unfinished picture held is back for the next page.
        expect(counter.claim()).toBe(true);
    });
});
