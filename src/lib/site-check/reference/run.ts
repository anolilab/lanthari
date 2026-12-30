import type { BrowserSource } from "@/lib/site-check/capture/browser-source";
import { captureState } from "@/lib/site-check/capture/capture-state";
import consentCaptureFromTickets from "@/lib/site-check/capture/from-tickets";
import { sealTicket } from "@/lib/site-check/capture/ticket";
import consentRules from "@/lib/site-check/rules/consent/registry";
import type { ConsentCapture } from "@/lib/site-check/snapshot";
import { CONSENT_STATES } from "@/lib/site-check/snapshot";
import type { Finding, FindingState } from "@/lib/site-check/types";
import { runRules } from "@/lib/site-check/rules/run-rules";

/** What the whole chain says about one page: four real captures, sealed and put together again like the route does it (frames refused, the default settle time, without the route's limits), judged by every consent rule. */

const SECRET = "test-secret-with-more-than-thirty-two-characters";

const isLoopback = (hostname: string): boolean => hostname === "127.0.0.1" || hostname === "localhost" || hostname.endsWith(".localhost");

/** Rule id to the sorted, distinct states of its results. */
type RuleStates = Record<string, FindingState[]>;

interface Outcome {
    capture: ConsentCapture;
    findings: Finding[];
    results: RuleStates;
}

const statesOf = (findings: ReadonlyArray<Finding>): RuleStates => {
    const byRule = new Map<string, Set<FindingState>>();

    for (const finding of findings) {
        byRule.set(finding.ruleId, (byRule.get(finding.ruleId) ?? new Set()).add(finding.state));
    }

    return Object.fromEntries([...byRule].sort(([a], [b]) => a.localeCompare(b)).map(([id, states]) => [id, [...states].sort()]));
};

const runVariant = async (url: string, source: BrowserSource): Promise<Outcome> => {
    const tickets: Record<string, string> = {};

    for (const state of CONSENT_STATES) {
        // eslint-disable-next-line no-await-in-loop -- one browser session after the other, as the route does
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- one browser session after the other, as the route does
        const result = await captureState(url, state, { allow: isLoopback, budgetMs: 60_000, refuseFrames: true, source });

        tickets[state] = sealTicket(SECRET, url, result) ?? "";
    }

    const capture = consentCaptureFromTickets(SECRET, url, tickets, url);
    const findings = runRules(consentRules, capture);

    return { capture, findings, results: statesOf(findings) };
};

export type { Outcome, RuleStates };
export { runVariant };
