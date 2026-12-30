import type { NotRunReason } from "@/lib/site-check/http-types";
import { truncateQuote } from "@/lib/site-check/message";

/**
 * What an accessibility run found, as plain data. The runner (`run.server.ts`) fills it and the rules only read it, so
 * a rule is tested with a hand-written scan and no browser. It holds element selectors and short snippets, never page
 * HTML beyond that: every selector and snippet is cut to 200 characters, and at most `MAX_NODES_PER_RULE` elements are
 * kept for a rule (the total is in `nodeCount`).
 */

/** The impact levels axe-core assigns to a result. */
type A11yImpact = "critical" | "minor" | "moderate" | "serious";

/** Why a page is in the run. `document` is a file the browser does not read as a page, such as a PDF; `logged-in` is a page the owner listed behind a login; `rotation` is a page the caller named, outside the sample. */
type A11yPageRole = "accessibility-information" | "contact" | "document" | "layout" | "legal" | "logged-in" | "rotation" | "start";

/** The most pages an accessibility scan reads side by side; the measurements stop at 3, where the slowest page of a run doubled in time. */
const MAX_TABS = 3;

/** The most addresses one scan reads when the caller names them. */
const MAX_GIVEN_PAGES = 60;

/** The most pages of batches one check takes (`a11yPages` of the request): a site's rotation is at most this long (the Agency plan's `a11yPages`). */
const MAX_BATCH_PAGES = 500;

/** The most pictures one scan takes, and the most bytes of one picture as an image. The service keeps the same two limits (`lunora/lib/shot-image.ts`); `limits.test.ts` holds them equal. */
const MAX_SHOTS_PER_SCAN = 30;
const MAX_SHOT_BYTES = 150 * 1024;

/** The most elements kept per rule and page. */
const MAX_NODES_PER_RULE = 10;

/** A picture of one element, clipped around it and highlighted. Held in memory only; it exists only when the scan was asked for screenshots. */
interface A11yShot {
    /** The JPEG, base64 encoded. At most 150 KB as an image. */
    base64: string;
    /** In CSS pixels, at most 400. */
    height: number;
    mime: "image/jpeg";
    /** In CSS pixels, at most 600. */
    width: number;
}

interface A11yNode {
    /** A CSS selector for the element; a path through shadow roots or frames is joined with ` >> `. At most 200 characters. */
    selector: string;
    /** A picture of the element. Only on the first element of a rule, and only when the scan was asked for it. Never read from a request. */
    shot?: A11yShot | undefined;
    /** The start of the element's markup, at most 200 characters. */
    snippet: string;
}

/** One axe rule with results on one page. */
interface A11yRuleResult {
    id: string;
    impact: A11yImpact | undefined;
    /** How many elements the rule reported; `nodes` holds the first few. */
    nodeCount: number;
    nodes: A11yNode[];
}

/** The result of one `axe.run`. */
interface A11yPass {
    /** The number of rules that did not apply to the page. */
    inapplicable: number;
    /** "Needs review" results: axe could not decide and a person has to look. */
    incomplete: A11yRuleResult[];
    /** The number of rules the page passed. */
    passes: number;
    /** The ids of every rule that ran in this pass, whatever it found. */
    ruleIds: string[];
    violations: A11yRuleResult[];
}

/** What a rule's tags say, copied from axe-core on the server so the rules never import it. */
interface A11yRuleMeta {
    id: string;
    tags: string[];
}

/** Why a probe gave no result: it ran out of time, a dialog held focus so the page behind it was not walked, or the page (or the browser) broke it. */
type A11yProbeFailure = "deadline" | "dialog-open" | "error" | "timeout";

/** The most elements a probe names per page. */
const MAX_PROBE_NODES = 5;

/** What a probe measured: how many elements it found and the selectors of the first few. */
interface A11yProbeNodes {
    count: number;
    /** CSS selectors, each at most 200 characters, never page text. */
    selectors: string[];
}

/** One probe's outcome on one page: a result, or the reason there is none. A page without a result for a probe is not judged for it. */
type A11yProbe<T> = (T & { state: "done" }) | { reason: A11yProbeFailure; state: "not-tested" };

interface A11yReflowFacts {
    /** The widest outermost elements that stick out of the viewport, without the ones a criterion excepts. */
    elements: A11yProbeNodes;
    /** True when the page scrolls sideways at a viewport 320 CSS px wide. */
    overflows: boolean;
}

interface A11yTextSpacingFacts {
    /** Text elements that are cut off after the spacing of the criterion was applied and were not cut off before. */
    clipped: A11yProbeNodes;
}

interface A11yFocusFacts {
    /** Focused elements that cannot be seen: no size, or outside the viewport after focus. */
    hidden: A11yProbeNodes;
    /** Elements that focus reaches after jumping back up the page by more than a viewport. */
    jumps: A11yProbeNodes;
    /** Focused elements whose focus style does not differ from the style without focus. */
    notVisible: A11yProbeNodes;
    /** How many times Tab was pressed. */
    presses: number;
    /** The element focus cannot leave, or that a loop outside a dialog keeps coming back to. */
    trap: string | undefined;
    /**
     * Visible, enabled controls that looked like controls (links, buttons, form fields, `tabindex`, an ARIA widget role or a click handler) and that
     * Tab never reached. Set only when the walk went through the whole order: a walk that hit the cap, a trap, a dialog or a frame says nothing about
     * what lies after it, and a ticket from an older engine has no such list. Missing means "not judged", never "none".
     */
    unreachable?: A11yProbeNodes | undefined;
    /**
     * Elements that Tab reached by going back up the page, or back to the left on the same row, against the way the page reads (and not already a
     * `jumps` of more than a viewport). A heuristic: CSS order, grids and menus that open on focus give the same picture. Missing in a ticket from an older engine.
     */
    visualOrder?: A11yProbeNodes | undefined;
}

/** What the browser probes found on one page. Each one runs on its own, so one that timed out leaves the others. */
interface A11yProbes {
    focus: A11yProbe<A11yFocusFacts>;
    reflow: A11yProbe<A11yReflowFacts>;
    spacing: A11yProbe<A11yTextSpacingFacts>;
}

interface A11yPage {
    /** The first pass: the tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`. */
    baseline: A11yPass;
    /** The best-practice pass. Present only when the run asked for it; those rules are not WCAG. */
    bestPractice?: A11yPass | undefined;
    /** The probes for reflow, text spacing and focus. Missing when the page was not probed (past the page cap, probes off, an older ticket): such a page is not judged for them. */
    probes?: A11yProbes | undefined;
    /** Why a page that was not scanned was not: set together with `state: "not-scanned"`. A `document` has none. */
    reason?: NotRunReason | undefined;
    role: A11yPageRole;
    state: "not-scanned" | "scanned";
    url: string;
    /** The second pass, kept apart: the criteria that only WCAG 2.2 has (tag `wcag22aa`). */
    wcag22: A11yPass;
}

/**
 * Whether the text of the page that holds the accessibility information has words for each part of a statement, found by a word search in
 * German and English. `true` means a word was found, which is no proof that the part is written. `false` means no word was found, which is no
 * proof that the part is absent.
 */
interface StatementParts {
    /** The content that is not accessible, or that there is none known (BGG § 12b Abs. 2 Nr. 1, a model). */
    barriers: boolean;
    /** A way to complain or have the matter settled, or to turn to the market-surveillance authority (BGG § 12b Abs. 2 Nr. 3, a model; BFSG §§ 32 and 34). */
    enforcement: boolean;
    /** A way to report barriers and ask for information (BGG § 12b Abs. 2 Nr. 2, a model). */
    feedback: boolean;
    /** How the service meets the accessibility requirements (BFSG Anlage 3 Nr. 1 c). */
    requirements: boolean;
}

/** An accessibility overlay widget the site was seen to load, with the page it was seen on. */
interface OverlayFact {
    /** The page the address was found in, or the start page when only the browser saw it. */
    url: string;
    vendor: string;
}

/**
 * Facts about the accessibility information BFSG Anlage 3 Nr. 1 asks for, read from the pages the HTTP scan fetched.
 * The rule reads only these, never page text.
 */
interface InformationPageFacts {
    /** Whether the page names a market-surveillance authority (Anlage 3 Nr. 1 d). Undefined when no text could be read. */
    authorityNamed: boolean | undefined;
    /** Where the information was found: a page of its own, or a section of the terms. */
    kind: "none" | "own-page" | "terms-section";
    /** Selected pages that were read, the information page excepted. */
    linkable: number;
    /** Selected pages that were read and link to the information (the page itself is not counted). */
    linkedFrom: number;
    /** Which parts of an accessibility statement the page has words for. Undefined when no text could be read or the page is not HTML, and in a scan that does not have the field. */
    parts?: StatementParts | undefined;
    /**
     * Why a part with no word proves nothing: the page is not HTML (`not-a-page`), is too short or not about accessibility or built by a script
     * (`not-a-statement`), or links to a PDF or Word document about accessibility (`statement-as-document`). A part that has a word is found whatever this says.
     */
    partsGap?: "not-a-page" | "not-a-statement" | "statement-as-document" | undefined;
    /** True when the page text was cut at the size limit, so what is missing from it proves nothing. */
    truncated: boolean;
    url: string | undefined;
}

interface AccessibilityScan {
    axeVersion: string;
    information: InformationPageFacts;
    /** Set when no page could be scanned at all, for example because no browser was available. */
    notRun?: NotRunReason | undefined;
    /**
     * The overlay widgets the site loads, read from the pages the HTTP scan fetched and from the hosts the browser saw before any click. Added where the
     * rules run (`run.server.ts`), not by the browser step, so a scan without the field says nothing about overlays.
     */
    overlays?: ReadonlyArray<OverlayFact> | undefined;
    /** Why nothing can be said about overlays, when none were found and the start page was not read. */
    overlaysGap?: { reason: string; url: string } | undefined;
    pages: A11yPage[];
    /** Every rule of the axe version used, with its tags. Coverage is computed from this, not from a hand count. */
    rules: A11yRuleMeta[];
}

/** The passes of a page in their order: the baseline, the WCAG 2.2 pass, and the best-practice pass when the run asked for it. */
const passesOf = (page: A11yPage): A11yPass[] => [page.baseline, page.wcag22, ...(page.bestPractice === undefined ? [] : [page.bestPractice])];

/** The page with `map` applied to each of its passes; the best-practice pass is mapped only when the page has one. */
const mapPasses = (page: A11yPage, map: (pass: A11yPass) => A11yPass): A11yPage => {
    return {
        ...page,
        baseline: map(page.baseline),
        ...(page.bestPractice !== undefined && { bestPractice: map(page.bestPractice) }),
        wcag22: map(page.wcag22),
    };
};

/** The selector of an element as a report's place and a picture's name write it: cut to the length of a quote. The one transform both use, so the service finds a picture by the place. */
const placeSelector = (node: { selector: string }): string => truncateQuote(node.selector);

export type {
    A11yFocusFacts,
    A11yImpact,
    A11yNode,
    A11yPage,
    A11yPageRole,
    A11yPass,
    A11yProbe,
    A11yProbeFailure,
    A11yProbeNodes,
    A11yProbes,
    A11yReflowFacts,
    A11yRuleMeta,
    A11yRuleResult,
    A11yShot,
    A11yTextSpacingFacts,
    AccessibilityScan,
    InformationPageFacts,
    OverlayFact,
    StatementParts,
};
export {
    mapPasses,
    MAX_BATCH_PAGES,
    MAX_GIVEN_PAGES,
    MAX_NODES_PER_RULE,
    MAX_PROBE_NODES,
    MAX_SHOT_BYTES,
    MAX_SHOTS_PER_SCAN,
    MAX_TABS,
    passesOf,
    placeSelector,
};
