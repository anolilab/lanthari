import { emptyPass, notScannedPage } from "@/lib/site-check/a11y/page";
import type {
    A11yImpact,
    A11yPage,
    A11yPageRole,
    A11yPass,
    A11yRuleMeta,
    A11yRuleResult,
    AccessibilityScan,
    InformationPageFacts,
} from "@/lib/site-check/a11y/types";

/** Hand-written axe results for the rule tests. Every host is `example.test`; selectors and snippets are invented. */

const ORIGIN = "https://example.test";

/** A few rules with the tags axe gives them: WCAG ones, a 2.2 one, a best-practice one, and one that is retired. */
const RULES: A11yRuleMeta[] = [
    { id: "image-alt", tags: ["cat.text-alternatives", "wcag2a", "wcag111", "EN-301-549"] },
    { id: "color-contrast", tags: ["cat.color", "wcag2aa", "wcag143", "EN-301-549"] },
    { id: "html-has-lang", tags: ["cat.language", "wcag2a", "wcag311", "EN-301-549"] },
    { id: "target-size", tags: ["cat.sensory-and-visual-cues", "wcag22aa", "wcag258"] },
    { id: "scrollable-region-focusable", tags: ["wcag2a", "wcag211", "wcag213"] },
    { id: "heading-order", tags: ["cat.semantics", "best-practice"] },
    { id: "audio-caption", tags: ["wcag2a", "wcag121", "deprecated"] },
    { id: "css-orientation-lock", tags: ["wcag21aa", "wcag134", "experimental"] },
];

const result = (id: string, impact: A11yImpact | undefined, nodeCount = 1, selector = "img.logo"): A11yRuleResult => {
    return { id, impact, nodeCount, nodes: [{ selector, snippet: `<${selector.split(".", 1)[0] ?? "div"} class="x">` }] };
};

const pass = (overrides: Partial<A11yPass> = {}): A11yPass => {
    return { ...emptyPass(), inapplicable: 40, passes: 20, ...overrides };
};

const scanned = (path: string, role: A11yPageRole = "start", overrides: Partial<A11yPage> = {}): A11yPage => {
    return { baseline: pass(), role, state: "scanned", url: `${ORIGIN}${path}`, wcag22: pass(), ...overrides };
};

const skipped = (path: string, role: A11yPageRole = "start", reason: Parameters<typeof notScannedPage>[2] = "timeout"): A11yPage =>
    notScannedPage(`${ORIGIN}${path}`, role, reason);

/** A document of the sample: never loaded as a page, so it has no reason. */
const documentPage = (path: string): A11yPage => notScannedPage(`${ORIGIN}${path}`, "document");

const NO_INFORMATION: InformationPageFacts = { authorityNamed: undefined, kind: "none", linkable: 0, linkedFrom: 0, truncated: false, url: undefined };

/** A complete information page that every read page links to and that names an authority. */
const GOOD_INFORMATION: InformationPageFacts = {
    authorityNamed: true,
    kind: "own-page",
    linkable: 3,
    linkedFrom: 3,
    parts: { barriers: true, enforcement: true, feedback: true, requirements: true },
    truncated: false,
    url: `${ORIGIN}/barrierefreiheit`,
};

const scan = (pages: A11yPage[], overrides: Partial<AccessibilityScan> = {}): AccessibilityScan => {
    return { axeVersion: "4.14.1", information: NO_INFORMATION, pages, rules: RULES, ...overrides };
};

export { documentPage, GOOD_INFORMATION, NO_INFORMATION, ORIGIN, pass, result, RULES, scan, scanned, skipped };
