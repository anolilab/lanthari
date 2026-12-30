import type { A11yFocusFacts, A11yPage, A11yProbe, A11yProbeNodes, A11yProbes, AccessibilityScan } from "@/lib/site-check/a11y/types";
import type { FindingLocation, MessageValues, RuleResult } from "@/lib/site-check/types";

/**
 * What the probe rules share (reflow at 320 px, text spacing, focus): reading a probe's outcome per page, and naming the
 * elements it found in plain text. Every result is about one page (`page`), so a check that could not run a probe on a page
 * leaves that page's finding as it was instead of closing it.
 */

type ProbeName = keyof A11yProbes;

/** The pages the browser judged for a probe: scanned, and the probe gave a result. A page without one is not judged for it. */
const doneOn = <T>(scan: AccessibilityScan, pick: (probes: A11yProbes) => A11yProbe<T>): { facts: T & { state: "done" }; page: A11yPage }[] =>
    scan.pages.flatMap((page) => {
        const probe = page.state === "scanned" && page.probes !== undefined ? pick(page.probes) : undefined;

        return probe?.state === "done" ? [{ facts: probe, page }] : [];
    });

/** The elements as a sentence in each language. The selectors are plain text, so a finding keeps its anchor when the offending element changes. */
const namedValues = (nodes: A11yProbeNodes): MessageValues => {
    const list = nodes.selectors.join(", ");
    const more = nodes.count > nodes.selectors.length ? ` (und ${String(nodes.count - nodes.selectors.length)} weitere)` : "";
    const moreEn = nodes.count > nodes.selectors.length ? ` (and ${String(nodes.count - nodes.selectors.length)} more)` : "";

    return {
        namedDe: list === "" ? "Ein einzelnes Element ließ sich nicht benennen." : `Betroffen sind ${list}${more}.`,
        namedEn: list === "" ? "No single element could be named." : `Affected are ${list}${moreEn}.`,
        nodes: nodes.count,
    };
};

/** The pages whose probe did not give a result, with the reason. Pages that were not probed at all are not listed: nothing was asked of them. */
const failedOn = (scan: AccessibilityScan, name: ProbeName): { page: A11yPage; reason: string }[] =>
    scan.pages.flatMap((page) => {
        const probe = page.state === "scanned" ? page.probes?.[name] : undefined;

        return probe?.state === "not-tested" ? [{ page, reason: probe.reason }] : [];
    });

/** The addresses of the pages whose result for a probe is complete: the engine reports them so a check can settle that probe's findings. */
const judgedAddresses = (
    scan: AccessibilityScan,
    name: ProbeName,
    isJudged: (probe: A11yProbes[ProbeName] & { state: "done" }) => boolean = () => true,
): string[] =>
    scan.pages
        .filter((page) => {
            const probe = page.state === "scanned" ? page.probes?.[name] : undefined;

            return probe?.state === "done" && isJudged(probe);
        })
        .map((page) => page.url);

/** The probe whose result each probe rule reports on. A rule's findings on a page settle only when that probe judged the page. */
const PROBE_OF_RULE: Readonly<Record<string, ProbeName>> = {
    "a11y-focus-hidden-element": "focus",
    "a11y-focus-not-visible": "focus",
    "a11y-focus-order-jump": "focus",
    "a11y-focus-order-visual": "focus",
    "a11y-focus-trap": "focus",
    "a11y-keyboard-unreachable": "focus",
    "a11y-reflow-horizontal-scroll": "reflow",
    "a11y-text-spacing-clipped": "spacing",
};

/**
 * For each probe rule, the pages its probe judged. A rule that needs the walk to have gone round the whole order (what Tab never reached) judges a page
 * only when the walk did: one cut off at the cap, by a trap or a dialog, or read from an older engine's ticket, leaves its earlier findings standing.
 */
const judgedByRule = (scan: AccessibilityScan): Record<string, string[]> =>
    Object.fromEntries(
        Object.entries(PROBE_OF_RULE).map(([ruleId, name]) => [
            ruleId,
            judgedAddresses(scan, name, (probe) => ruleId !== "a11y-keyboard-unreachable" || ("unreachable" in probe && probe.unreachable !== undefined)),
        ]),
    );

/**
 * A finding about one page. `nodes` are the elements the observation names: they go beside it as places (selectors only, the probes
 * read no markup), so the observation, and with it the key, stays as it was.
 */
const found = (page: A11yPage, values: MessageValues, nodes?: A11yProbeNodes): RuleResult => {
    const locations = (nodes?.selectors ?? []).map((selector): FindingLocation => {
        return { page: page.url, selector };
    });

    return {
        ...(nodes !== undefined && locations.length > 0 && { locations, locationsTotal: Math.max(nodes.count, locations.length) }),
        page: page.url,
        state: "found",
        values: { ...values, url: page.url },
    };
};

/** The results of a rule over the focus probe: one for each page whose list for this rule is not empty. */
const onFocus =
    (pick: (facts: A11yFocusFacts) => A11yProbeNodes | undefined) =>
    (scan: AccessibilityScan): RuleResult[] =>
        doneOn(scan, (probes) => probes.focus).flatMap(({ facts, page }) => {
            const nodes = pick(facts);

            // A list a ticket of an older engine does not have, or a walk that was not whole, is not judged: it is no result.
            return nodes === undefined || nodes.count === 0 ? [] : [found(page, namedValues(nodes), nodes)];
        });

export { doneOn, failedOn, found, judgedByRule, namedValues, onFocus, PROBE_OF_RULE };
export type { ProbeName };
