import * as z from "zod";

import type { A11yPage, A11yPass, A11yProbeNodes, A11yProbes, A11yRuleResult, AccessibilityScan } from "@/lib/site-check/a11y/types";
import { mapPasses } from "@/lib/site-check/a11y/types";
import { defineTicket } from "@/lib/site-check/ticket";

/**
 * A ticket carries the accessibility scan from the request that ran it in a browser to the request that judges it. It is
 * encrypted and authenticated like the consent tickets (`capture/ticket.ts`, the envelope is in `../ticket.ts`), lasts 15
 * minutes and belongs to one site, and a ticket of the other kind never opens as this one. A scan that is too large for a
 * ticket is cut down: fewer elements per rule, shorter snippets. When it still does not fit there is no ticket, and the
 * rules report "not tested". Whether the scan is used at all is decided in `from-ticket.ts`.
 */

const TIGHT_NODES = 3;
const TIGHT_SNIPPET_CHARS = 100;
const TIGHT_PROBE_NODES = 2;

/** The part of the shape the rules read. Authentication proves the server wrote it; this guards against a payload of another version. */
const passShapeSchema = z.looseObject({ incomplete: z.array(z.unknown()), ruleIds: z.array(z.unknown()), violations: z.array(z.unknown()) });
const pageShapeSchema = z.looseObject({
    baseline: passShapeSchema,
    role: z.string().trim(),
    state: z.enum(["not-scanned", "scanned"]),
    url: z.string().trim(),
    wcag22: passShapeSchema,
});
const scanShapeSchema = z.looseObject({
    axeVersion: z.string().trim(),
    information: z.looseObject({}),
    pages: z.array(pageShapeSchema),
    rules: z.array(z.unknown()),
});

const tightResult = (result: A11yRuleResult): A11yRuleResult => {
    return {
        ...result,
        nodes: result.nodes.slice(0, TIGHT_NODES).map((node) => {
            return { selector: node.selector, snippet: node.snippet.slice(0, TIGHT_SNIPPET_CHARS) };
        }),
    };
};

/** A ticket never carries a picture: up to 30 of them would not fit, and the scan would be reported as not tested. */
const withoutShots = (pass: A11yPass): A11yPass => {
    const plain = (result: A11yRuleResult): A11yRuleResult => {
        return { ...result, nodes: result.nodes.map((node) => ({ selector: node.selector, snippet: node.snippet })) };
    };

    return { ...pass, incomplete: pass.incomplete.map((result) => plain(result)), violations: pass.violations.map((result) => plain(result)) };
};

/** The page as it is without the pictures of its elements (also what a batch answers: the pictures travel next to the pages, not in them). */
const withoutPageShots = (page: A11yPage): A11yPage => {
    return mapPasses(page, withoutShots);
};

const tightPass = (pass: A11yPass): A11yPass => {
    return { ...pass, incomplete: pass.incomplete.map((result) => tightResult(result)), violations: pass.violations.map((result) => tightResult(result)) };
};

const tightNodes = (nodes: A11yProbeNodes): A11yProbeNodes => {
    return { ...nodes, selectors: nodes.selectors.slice(0, TIGHT_PROBE_NODES).map((selector) => selector.slice(0, TIGHT_SNIPPET_CHARS)) };
};

/** The probes keep their counts and a few short selectors, so a result is never dropped to fit. */
const tightProbes = (probes: A11yProbes): A11yProbes => {
    return {
        focus:
            probes.focus.state === "done"
                ? {
                      ...probes.focus,
                      hidden: tightNodes(probes.focus.hidden),
                      jumps: tightNodes(probes.focus.jumps),
                      notVisible: tightNodes(probes.focus.notVisible),
                      trap: probes.focus.trap?.slice(0, TIGHT_SNIPPET_CHARS),
                      unreachable: probes.focus.unreachable && tightNodes(probes.focus.unreachable),
                      visualOrder: probes.focus.visualOrder && tightNodes(probes.focus.visualOrder),
                  }
                : probes.focus,
        reflow: probes.reflow.state === "done" ? { ...probes.reflow, elements: tightNodes(probes.reflow.elements) } : probes.reflow,
        spacing: probes.spacing.state === "done" ? { ...probes.spacing, clipped: tightNodes(probes.spacing.clipped) } : probes.spacing,
    };
};

const tightPage = (page: A11yPage): A11yPage => {
    return { ...mapPasses(page, tightPass), probes: page.probes && tightProbes(page.probes) };
};

const accessibilityTicket = defineTicket<AccessibilityScan>({
    cut: (scan, isTight) => ({ ...scan, pages: scan.pages.map((page) => (isTight ? tightPage(page) : withoutPageShots(page))) }),
    kind: "accessibility",
    shape: scanShapeSchema,
});

/** The ticket for the scan of one site, or undefined when the scan does not fit into a ticket. */
const sealAccessibilityTicket = accessibilityTicket.seal;

/**
 * The scan a ticket carries, or undefined when the ticket was not made by this server, is too old, belongs to another
 * site or another kind, or cannot be read.
 */
const openAccessibilityTicket = accessibilityTicket.open;

export { openAccessibilityTicket, sealAccessibilityTicket, withoutPageShots };
