import type { AiFileKind, AiProbedFile, HttpScan, NotRunReason } from "@/lib/site-check/http-types";
import { notTestedResult } from "@/lib/site-check/scan/scan";
import type { RuleResult } from "@/lib/site-check/types";

/**
 * What the rules of the `ai` group share: the verdicts of the probe (`scan.aiFiles`) and how a rule that finds nothing says why. The probe runs only in a check of a verified domain, and so do
 * these rules: a scan without it (the free check) gives no result at all, neither a finding nor a "not tested" row. A probe that could not run says why, once, on the rule that carries the row.
 */

/** The entries of one kind and the origin, or the result a rule that carries the "not tested" row of the family gives for a probe that did not run. `undefined`: nothing to say. */
type Entry = { entry: AiProbedFile | undefined; origin: string } | { gap: RuleResult } | undefined;

const entryOf = (scan: HttpScan, kind: AiFileKind, carriesGap: boolean): Entry => {
    const probe = scan.aiFiles;

    if (probe === undefined) {
        return undefined;
    }

    if ("reason" in probe) {
        return carriesGap ? { gap: notTestedResult([scan.origin], probe.reason) } : undefined;
    }

    return { entry: probe.entries.find((candidate) => candidate.kind === kind), origin: probe.origin };
};

/** The row "not tested" for one request of the probe that could not be judged, naming its address; undefined when that request was judged or there is no probe. A rule gives the row of its own request. */
const ownGapOf = (scan: HttpScan, kind: AiFileKind): RuleResult | undefined => {
    const probe = scan.aiFiles;

    if (probe === undefined || "reason" in probe) {
        return undefined;
    }

    const entry = probe.entries.find((candidate) => candidate.kind === kind && candidate.outcome === "not-tested");

    return entry === undefined
        ? undefined
        : { state: "not-tested", values: { addresses: entry.path, count: 1, reason: (entry.reason ?? "unknown") satisfies NotRunReason, url: entry.path } };
};

/** The kinds of the requests the rules about the files for agents read, and the names the report gives their files: the file's own name in its standard, the same in both languages. */
const AGENT_NAMES = {
    acp: "/.well-known/acp.json",
    "agent-card": "/.well-known/agent-card.json",
    "ai-catalog": "/.well-known/ai-catalog.json",
    "api-catalog": "/.well-known/api-catalog",
    "oauth-resource": "/.well-known/oauth-protected-resource",
    "oauth-server": "/.well-known/oauth-authorization-server",
    "skill-file": "skill file",
    "skills-index": "/.well-known/agent-skills/index.json",
    ucp: "/.well-known/ucp",
} as const satisfies Partial<Record<AiFileKind, string>>;

type AgentKind = keyof typeof AGENT_NAMES;

const isAgentKind = (kind: AiFileKind): kind is AgentKind => Object.hasOwn(AGENT_NAMES, kind);

/**
 * The entries of the requests for agents, and whether the shop files were asked for; undefined for a scan without the probe and for a probe that did not run (the row of `ai-llms-txt` says that). A rule that
 * reads them is silent then, and the service holds its findings open (`apps/service/lunora/lib/rule-families.ts`).
 */
const agentEntriesOf = (scan: HttpScan): { entries: AiProbedFile[]; isShop: boolean; origin: string } | undefined => {
    const probe = scan.aiFiles;

    if (probe === undefined || "reason" in probe) {
        return undefined;
    }

    return { entries: probe.entries.filter((entry) => isAgentKind(entry.kind)), isShop: probe.isShop === true, origin: probe.origin };
};

export type { AgentKind, Entry };
export { AGENT_NAMES, agentEntriesOf, entryOf, isAgentKind, ownGapOf };
