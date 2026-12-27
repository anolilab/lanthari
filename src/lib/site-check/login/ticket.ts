import * as z from "zod";

import type { A11yPage, A11yRuleResult } from "@/lib/site-check/a11y/types";
import type { LoggedInScan } from "@/lib/site-check/login/types";
import { defineTicket } from "@/lib/site-check/ticket";

/**
 * The ticket for the logged-in step: its result travels from the step to the checks as an encrypted, authenticated text, like the other
 * browser steps' (`../ticket.ts`). It carries only the observations: axe's results for each page (selectors and short snippets), the
 * labels of links and buttons, the paths. Never the page's HTML, and never a credential: the step scrubs both before it seals
 * (`scrub.ts`), and the credentials are not part of the scan's type.
 */

const TIGHT_NODES = 3;
const TIGHT_SNIPPET_CHARS = 100;
const TIGHT_CONTROLS = 60;

const passShape = z.looseObject({ incomplete: z.array(z.unknown()), ruleIds: z.array(z.unknown()), violations: z.array(z.unknown()) });
const pageShape = z.looseObject({
    baseline: passShape,
    role: z.string().trim(),
    state: z.enum(["not-scanned", "scanned"]),
    url: z.string().trim(),
    wcag22: passShape,
});
const scanShape = z.looseObject({
    loggedOut: z.boolean(),
    outcome: z.enum(["captcha", "form-not-found", "ok", "success-check-failed", "two-factor", "unavailable", "unsafe-form", "wrong-credentials"]),
    pages: z.array(z.looseObject({ controls: z.array(z.string()), page: pageShape })),
});

const tightResult = (result: A11yRuleResult): A11yRuleResult => {
    return {
        ...result,
        nodes: result.nodes.slice(0, TIGHT_NODES).map((node) => ({ selector: node.selector, snippet: node.snippet.slice(0, TIGHT_SNIPPET_CHARS) })),
    };
};

const tightPage = (page: A11yPage): A11yPage => {
    return {
        ...page,
        baseline: {
            ...page.baseline,
            incomplete: page.baseline.incomplete.map((result) => tightResult(result)),
            violations: page.baseline.violations.map((result) => tightResult(result)),
        },
        wcag22: {
            ...page.wcag22,
            incomplete: page.wcag22.incomplete.map((result) => tightResult(result)),
            violations: page.wcag22.violations.map((result) => tightResult(result)),
        },
    };
};

const loggedInTicket = defineTicket<LoggedInScan>({
    cut: (scan, isTight) =>
        isTight ? { ...scan, pages: scan.pages.map((entry) => ({ controls: entry.controls.slice(0, TIGHT_CONTROLS), page: tightPage(entry.page) })) } : scan,
    kind: "logged-in",
    shape: scanShape,
});

/** The ticket for the logged-in scan of one site, or undefined when it does not fit into a ticket. */
const sealLoggedInTicket = loggedInTicket.seal;
/** The scan a ticket carries, or undefined when it was not made by this server, is too old, or belongs to another site or kind. */
const openLoggedInTicket = loggedInTicket.open;

export { openLoggedInTicket, sealLoggedInTicket };
