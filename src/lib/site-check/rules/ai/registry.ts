import type { HttpScan } from "@/lib/site-check/http-types";
import agentFileInvalid from "@/lib/site-check/rules/ai/agent-file-invalid";
import agentFileSecret from "@/lib/site-check/rules/ai/agent-file-secret";
import agentFilesDisagree from "@/lib/site-check/rules/ai/agent-files-disagree";
import agentInterfaces from "@/lib/site-check/rules/ai/agent-interfaces";
import crawlerVisit from "@/lib/site-check/rules/ai/crawler-visit";
import llmsTxt from "@/lib/site-check/rules/ai/llms-txt";
import markdownAnswer from "@/lib/site-check/rules/ai/markdown-answer";
import pageNotQuotable from "@/lib/site-check/rules/ai/page-not-quotable";
import rightsContradiction from "@/lib/site-check/rules/ai/rights-contradiction";
import rightsSignals from "@/lib/site-check/rules/ai/rights-signals";
import skillDigestMismatch from "@/lib/site-check/rules/ai/skill-digest-mismatch";
import textNeedsScript from "@/lib/site-check/rules/ai/text-needs-script";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * The rules of the group `ai`: what a verified site shows AI assistants and agents. They run only in a check of a verified domain (`run.server.ts`), never in the free check, and all read the HTTP
 * scan with the probe of `probe/ai-files.server.ts`. A rule module adds itself here, one line each.
 */
const aiRules: ReadonlyArray<RuleDefinition<HttpScan>> = [
    agentFileInvalid,
    agentFileSecret,
    agentFilesDisagree,
    agentInterfaces,
    crawlerVisit,
    llmsTxt,
    markdownAnswer,
    pageNotQuotable,
    rightsContradiction,
    rightsSignals,
    skillDigestMismatch,
    textNeedsScript,
];

export default aiRules;
