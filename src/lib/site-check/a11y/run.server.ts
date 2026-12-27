import axe from "axe-core";
import type { Page } from "playwright-core";

import { BASELINE_TAGS, WCAG22_TAGS } from "@/lib/site-check/a11y/coverage";
import { notScannedPage } from "@/lib/site-check/a11y/page";
import type { A11yImpact, A11yNode, A11yPage, A11yPageRole, A11yPass, A11yRuleResult } from "@/lib/site-check/a11y/types";
import { MAX_NODES_PER_RULE } from "@/lib/site-check/a11y/types";
import type { NotRunReason } from "@/lib/site-check/http-types";
import { MAX_QUOTE_LENGTH, truncateQuote } from "@/lib/site-check/message";

/**
 * Runs axe-core inside a page that is already loaded. The axe source is put into the page as an expression for
 * `page.evaluate` (a DevTools `Runtime.evaluate`), which a page's Content-Security-Policy does not restrict. Neither
 * `addScriptTag` (a strict policy blocks it) nor `bypassCSP` (it would change how the checked site behaves) is used.
 *
 * The page is hostile input. The program cuts lists and texts inside the page, so an honest page sends back little, and
 * what comes back is read field by field and cut again here, so only selectors and snippets of at most 200 characters
 * leave this module. A page that rewrites its own built-ins could still send a large answer, and `page.evaluate` cannot
 * be cancelled: after a timeout the caller closes the page or its context.
 *
 * Two passes run one after the other (axe refuses to run twice at once): the tags of WCAG 2.0 and 2.1 level A and AA,
 * then the tag of the criteria that only WCAG 2.2 has. A third pass over the best-practice rules runs only on request.
 * axe does not test hidden regions such as closed menus or dialogs, and content inside frames is not reached, because
 * the source is put into the main frame only.
 */

const IMPACT_LEVELS: ReadonlyArray<A11yImpact> = ["critical", "minor", "moderate", "serious"];
const MAX_RULES_PER_PASS = 300;
const MAX_ID_LENGTH = 100;
const DEFAULT_TIMEOUT_MS = 60_000;

interface RunOptions {
    /** Also run the best-practice rules, as a pass of their own. Off by default: they are not WCAG. */
    bestPractice?: boolean | undefined;
    /** How long the passes may take together, in milliseconds. */
    timeoutMs?: number | undefined;
}

/** The part of a Playwright page this module needs, so a test or another driver can stand in. */
type ScanPage = Pick<Page, "evaluate" | "url">;

/** The code that runs inside the page. It reduces the result there, so the page sends back only what is kept. */
const pageProgram = (passes: ReadonlyArray<ReadonlyArray<string>>, nodeLimit: number): string => `
;(async () => {
    const reduce = (list) => list.slice(0, ${String(MAX_RULES_PER_PASS)}).map((rule) => ({
        id: String(rule.id).slice(0, ${String(MAX_ID_LENGTH)}),
        impact: rule.impact ?? null,
        nodeCount: rule.nodes.length,
        nodes: rule.nodes.slice(0, ${String(nodeLimit)}).map((node) => ({
            selector: node.target.map((part) => (Array.isArray(part) ? part.join(" >> ") : part)).join(" >> ").slice(0, ${String(MAX_QUOTE_LENGTH)}),
            snippet: String(node.html).slice(0, ${String(MAX_QUOTE_LENGTH)}),
        })),
    }));
    const run = async (tags) => {
        const result = await window.axe.run(document, {
            resultTypes: ["violations", "incomplete"],
            runOnly: { type: "tag", values: tags },
        });

        return {
            incomplete: reduce(result.incomplete),
            inapplicable: result.inapplicable.slice(0, ${String(MAX_RULES_PER_PASS)}).map((rule) => rule.id),
            passes: result.passes.slice(0, ${String(MAX_RULES_PER_PASS)}).map((rule) => rule.id),
            violations: reduce(result.violations),
        };
    };
    const results = [];

    for (const tags of ${JSON.stringify(passes)}) {
        results.push(await run(tags));
    }

    return results;
})()
`;

/** The fields read from the page's answer. All are unknown until checked: the page can send anything. */
interface Raw {
    id?: unknown;
    impact?: unknown;
    inapplicable?: unknown;
    incomplete?: unknown;
    nodeCount?: unknown;
    nodes?: unknown;
    passes?: unknown;
    selector?: unknown;
    snippet?: unknown;
    violations?: unknown;
}

const isRecord = (value: unknown): value is Raw => typeof value === "object" && value !== null;

const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value.slice(0, MAX_RULES_PER_PASS) : []);

const text = (value: unknown, limit: number): string => (typeof value === "string" ? truncateQuote(value, limit) : "");

const ruleIds = (value: unknown): string[] =>
    asList(value)
        .map((entry) => text(entry, MAX_ID_LENGTH))
        .filter((id) => id !== "");

const impactOf = (value: unknown): A11yImpact | undefined => IMPACT_LEVELS.find((impact) => impact === value);

const nodeOf = (value: unknown): A11yNode | undefined =>
    isRecord(value) ? { selector: text(value.selector, MAX_QUOTE_LENGTH), snippet: text(value.snippet, MAX_QUOTE_LENGTH) } : undefined;

const ruleResultOf = (value: unknown): A11yRuleResult | undefined => {
    if (!isRecord(value) || typeof value.id !== "string") {
        return undefined;
    }

    const nodes = asList(value.nodes)
        .slice(0, MAX_NODES_PER_RULE)
        .map((node) => nodeOf(node))
        .filter((node): node is A11yNode => node !== undefined);
    // At most a safe integer: the engine's answer for a batch only takes counts it can hold exactly, and one page's odd count must not cost the others.
    const count =
        typeof value.nodeCount === "number" && Number.isFinite(value.nodeCount)
            ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.trunc(value.nodeCount)))
            : nodes.length;

    return { id: text(value.id, MAX_ID_LENGTH), impact: impactOf(value.impact), nodeCount: Math.max(count, nodes.length), nodes };
};

const resultList = (value: unknown): A11yRuleResult[] =>
    asList(value)
        .map((entry) => ruleResultOf(entry))
        .filter((entry): entry is A11yRuleResult => entry !== undefined);

/** One pass of the page's answer, or undefined when it does not have the expected shape. */
const passOf = (value: unknown): A11yPass | undefined => {
    if (!isRecord(value)) {
        return undefined;
    }

    const violations = resultList(value.violations);
    const incomplete = resultList(value.incomplete);
    const passed = ruleIds(value.passes);
    const inapplicable = ruleIds(value.inapplicable);

    return {
        inapplicable: inapplicable.length,
        incomplete,
        passes: passed.length,
        ruleIds: [...new Set([...violations.map((entry) => entry.id), ...incomplete.map((entry) => entry.id), ...passed, ...inapplicable])],
        violations,
    };
};

class RunTimeout extends Error {}

const withTimeout = async <T>(work: Promise<T>, timeoutMs: number): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
        return await Promise.race([
            work,
            new Promise<never>((_resolve, reject) => {
                timer = setTimeout(() => {
                    reject(new RunTimeout());
                }, timeoutMs);
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
};

/**
 * Runs axe on a loaded page. A run that fails (the page navigated away, the script threw, the time ran out) gives a
 * page that was not scanned with the reason, never an empty result that would read as clean.
 */
const scanPage = async (page: ScanPage, role: A11yPageRole, options: RunOptions = {}): Promise<A11yPage> => {
    const url = page.url();
    const passes: string[][] = [[...BASELINE_TAGS], [...WCAG22_TAGS], ...(options.bestPractice === true ? [["best-practice"]] : [])];
    const failed = (reason: NotRunReason): A11yPage => notScannedPage(url, role, reason);

    try {
        // The source is a plain expression, not a function that calls eval, which a policy without unsafe-eval would stop.
        const answer = await withTimeout(
            page.evaluate<unknown>(`${axe.source}\n${pageProgram(passes, MAX_NODES_PER_RULE)}`),
            options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        );
        const [baseline, wcag22, bestPractice] = (Array.isArray(answer) ? answer : []).map((entry) => passOf(entry));

        if (baseline === undefined || wcag22 === undefined || (bestPractice === undefined && options.bestPractice === true)) {
            return failed("error");
        }

        return { baseline, bestPractice, role, state: "scanned", url, wcag22 };
    } catch (error) {
        return failed(error instanceof RunTimeout ? "timeout" : "error");
    }
};

export type { RunOptions, ScanPage };
// The scan's callers and tests keep importing these from here; they live in `axe-rules.ts` so the judging request need not load axe-core.
export { AXE_VERSION, ruleMetadata } from "@/lib/site-check/a11y/axe-rules";
export { scanPage };
