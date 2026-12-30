import type { Basis } from "@/lib/site-check/types";

/**
 * The sources of the rules of the `ai` group, each read on the day below at the address it names. The rules state what a request or a page shows and say nothing of what the law makes of it:
 * which statute applies to a reservation of rights differs by country and is open (`rights.ts`), so no statute is a basis here.
 */

const READ_ON = "2026-12-23";

/** OpenAI's page on its crawlers: the user agent of OAI-SearchBot, and that OpenAI recommends allowing it in robots.txt and allowing requests from its published IP ranges (https://openai.com/searchbot.json). */
const OPENAI_BOTS: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "OpenAI, Overview of OpenAI Crawlers",
    referenceDe: "OpenAI, Übersicht der Crawler von OpenAI",
    url: "https://developers.openai.com/api/docs/bots",
};

/** Perplexity's page on its crawlers: the user agent of PerplexityBot, and that Perplexity recommends allowing it in robots.txt and permitting requests from its published IP ranges (https://www.perplexity.ai/perplexitybot.json), matching each user agent against its own ranges in a firewall rule. */
const PERPLEXITY_BOTS: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "Perplexity, Perplexity Crawlers",
    referenceDe: "Perplexity, Crawler von Perplexity",
    url: "https://docs.perplexity.ai/guides/bots",
};

/** Google's page on its controls for generative AI (last updated 2026-11-24 UTC): `nosnippet` and `max-snippet` can keep content from being a direct input for AI Overviews and AI Mode, `noindex` keeps a page out. */
const GOOGLE_GEN_AI_CONTROLS: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "Google Search Central, Control how your content is used for generative AI",
    referenceDe: "Google Search Central, Nutzung von Inhalten für generative KI steuern",
    url: "https://developers.google.com/search/docs/fundamentals/gen-ai-controls",
};

/** Google's page on the robots meta tag (last updated 2026-03-24 UTC): `max-snippet:0` stops a snippet from being shown. */
const GOOGLE_ROBOTS_META: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "Google Search Central, Robots meta tag, data-nosnippet and X-Robots-Tag specifications",
    referenceDe: "Google Search Central, Spezifikationen für Robots-Meta-Tag, data-nosnippet und X-Robots-Tag",
    url: "https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag",
};

/** Google on AI features and its Search: a llms.txt or other AI text file neither helps nor harms visibility in Google Search, which ignores them. */
const GOOGLE_AI_FEATURES: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "Google Search Central, AI features and your website",
    referenceDe: "Google Search Central, KI-Funktionen in der Google-Suche und Websites",
    url: "https://developers.google.com/search/docs/appearance/ai-features",
};

/** The proposal of the llms.txt, version 2.1: an H1 with the name of the site is the only required section. */
const LLMS_TXT_PROPOSAL: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "The /llms.txt file, proposal v2.1",
    referenceDe: "Die Datei /llms.txt, Vorschlag v2.1",
    url: "https://llmstxt.org/",
};

/** RFC 9110, 12.1 and 15.5.7: a server may answer 406 when it has no acceptable representation and is unwilling to supply a default one. RFC 7763 registers `text/markdown`. */
const RFC_9110_ACCEPT: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "RFC 9110, Abschnitte 12.5.1 (Accept) und 15.5.7 (406), RFC 7763 (text/markdown)",
    referenceEn: "RFC 9110, sections 12.5.1 (Accept) and 15.5.7 (406), RFC 7763 (text/markdown)",
    url: "https://www.rfc-editor.org/rfc/rfc9110",
};

/** The Content-Signal line of the robots.txt, with the categories ai-train, search and ai-input. */
const CONTENT_SIGNALS: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "contentsignals.org, Content-Signal in robots.txt",
    referenceDe: "contentsignals.org, Content-Signal in der robots.txt",
    url: "https://contentsignals.org/",
};

/** The IETF AI preferences drafts (the attachment draft-05 of 2026-08-19 and the vocabulary draft-09 of 2026-12-14): work in progress, whose sections on the vocabulary do not yet have consensus. */
const AIPREF_ATTACH: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference:
        "IETF Internet-Draft draft-ietf-aipref-attach-05 (19 August 2026) and draft-ietf-aipref-vocab-09 (14 December 2026), Content-Usage, work in progress",
    referenceDe: "IETF-Entwurf draft-ietf-aipref-attach-05 (19. August 2026) und draft-ietf-aipref-vocab-09 (14. Dezember 2026), Content-Usage, noch in Arbeit",
    url: "https://datatracker.ietf.org/doc/draft-ietf-aipref-attach/",
};

/** The W3C community group's final report on the TDM Reservation Protocol (10 May 2024): the file /.well-known/tdmrep.json, the header and the meta tag, and their processing priority. */
const TDMREP: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "W3C Community Group Final Report, TDM Reservation Protocol (TDMRep), 10 May 2024",
    referenceDe: "W3C Community Group Final Report, TDM Reservation Protocol (TDMRep), 10. Mai 2024",
    url: "https://www.w3.org/community/reports/tdmrep/CG-FINAL-tdmrep-20240510/",
};

/** The press release of the Bundesgerichtshof of 17 December 2026 (I ZR 281/25): it asks the Court of Justice what machine-readable means for a reservation of rights. */
const BGH_REFERRAL: Basis = {
    kind: "note",
    readOn: READ_ON,
    reference: "Bundesgerichtshof, Pressemitteilung Nr. 255/2026 vom 17. Dezember 2026 (I ZR 281/25)",
    referenceEn: "Bundesgerichtshof (German Federal Court of Justice), press release no. 255/2026 of 17 December 2026 (I ZR 281/25)",
    url: "https://www.bundesgerichtshof.de/SharedDocs/Pressemitteilungen/DE/2026/2026255.html",
};

/** Applebot's page says it may render the content in a browser. */
const APPLEBOT: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "Apple, About Applebot",
    referenceDe: "Apple, Über Applebot",
    url: "https://support.apple.com/en-us/119829",
};

/** Google's JavaScript SEO basics: Google's crawler renders pages. */
const GOOGLE_JAVASCRIPT: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "Google Search Central, JavaScript SEO basics",
    referenceDe: "Google Search Central, Grundlagen von JavaScript und SEO",
    url: "https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics",
};

/** The measurement of MERJ and Vercel of 17 December 2024: none of the major AI crawlers it looked at rendered JavaScript, Googlebot's crawling for Gemini and Applebot did. A measurement of that time. */
const VERCEL_MERJ: Basis = {
    kind: "note",
    readOn: READ_ON,
    reference: "Vercel and MERJ, The rise of the AI crawler (17 December 2024), a measurement of that time",
    referenceDe: "Vercel und MERJ, The rise of the AI crawler (17. Dezember 2024), eine Messung aus dieser Zeit",
    url: "https://vercel.com/blog/the-rise-of-the-ai-crawler",
};

/** RFC 9727 (June 2025), sections 2, 4.1 and 4.2: the API catalogue is a linkset (`application/linkset+json`, RFC 9264, 4.2.1: the top-level member `linkset` is an array) at `/.well-known/api-catalog`. */
const RFC_9727: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "RFC 9727, Abschnitte 2, 4.1 und 4.2 (api-catalog), RFC 9264, Abschnitt 4.2.1 (Linkset)",
    referenceEn: "RFC 9727, sections 2, 4.1 and 4.2 (api-catalog), RFC 9264, section 4.2.1 (linkset)",
    url: "https://www.rfc-editor.org/rfc/rfc9727",
};

/** RFC 8414 (June 2018), sections 2, 3.1 and 3.3: the metadata of an authorization server at `/.well-known/oauth-authorization-server`; `issuer` MUST be identical to the issuer identifier the address was made from. */
const RFC_8414: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "RFC 8414, Abschnitte 2, 3.1 und 3.3 (Metadaten eines OAuth-Autorisierungsservers)",
    referenceEn: "RFC 8414, sections 2, 3.1 and 3.3 (OAuth 2.0 authorization server metadata)",
    url: "https://www.rfc-editor.org/rfc/rfc8414",
};

/** RFC 9728 (April 2025), sections 2, 3.1 and 3.3: the metadata of a protected resource at `/.well-known/oauth-protected-resource`; `resource` is required and MUST be identical to the resource identifier. */
const RFC_9728: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "RFC 9728, Abschnitte 2, 3.1 und 3.3 (Metadaten einer geschützten Ressource)",
    referenceEn: "RFC 9728, sections 2, 3.1 and 3.3 (OAuth 2.0 protected resource metadata)",
    url: "https://www.rfc-editor.org/rfc/rfc9728",
};

/** The AI Catalog specification of the Agent-Card project, release candidate 0.9 (a draft, `specVersion` and `entries` required): the file `/.well-known/ai-catalog.json`, through which MCP server cards are found (SEP-2127). */
const AI_CATALOG: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "AI Catalog, Spezifikation 0.9 (Release Candidate, Entwurf), Abschnitte Top-Level Structure und Well-Known URI; MCP SEP-2127 (Server Cards)",
    referenceEn: "AI Catalog specification 0.9 (release candidate, draft), sections Top-Level Structure and Well-Known URI; MCP SEP-2127 (Server Cards)",
    url: "https://github.com/Agent-Card/ai-catalog/blob/main/specification/ai-catalog.md",
};

/** The A2A protocol specification, 1.0.0 (section 8.2: `/.well-known/agent-card.json`; 4.4.1 the AgentCard) and 0.3.0: only what both versions require is required here. */
const A2A_AGENT_CARD: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "A2A-Protokoll, Spezifikation 1.0.0 und 0.3.0, Abschnitte zur Entdeckung (/.well-known/agent-card.json) und zum AgentCard-Objekt",
    referenceEn: "A2A protocol specification 1.0.0 and 0.3.0, sections on discovery (/.well-known/agent-card.json) and the AgentCard object",
    url: "https://a2a-protocol.org/latest/specification/",
};

/** The discovery draft for agent skills, version 0.2.0 (updated 2026-03-12): the index at `/.well-known/agent-skills/index.json` with a `$schema` and a `skills` array, each skill with a SHA-256 `digest` of its file. A draft. */
const AGENT_SKILLS_INDEX: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "Agent Skills Discovery via Well-Known URIs, Entwurf 0.2.0 (Stand 12. März 2026), Abschnitte Discovery Index und Integrity and Verification",
    referenceEn: "Agent Skills Discovery via Well-Known URIs, draft 0.2.0 (updated 12 March 2026), sections Discovery Index and Integrity and Verification",
    url: "https://github.com/cloudflare/agent-skills-discovery-rfc",
};

/** The explainer of the declarative WebMCP API (a draft of the W3C Web Machine Learning Community Group): `toolname`, `tooldescription` and `toolautosubmit` on a `form`. */
const WEBMCP_DECLARATIVE: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "WebMCP, declarative API explainer (Entwurf der Web Machine Learning Community Group), Abschnitt Form attributes",
    referenceEn: "WebMCP, declarative API explainer (draft of the Web Machine Learning Community Group), section Form attributes",
    url: "https://github.com/webmachinelearning/webmcp/blob/main/declarative-api-explainer.md",
};

/** The Universal Commerce Protocol, specification overview, "Profile Structure": a business publishes its profile at `/.well-known/ucp`, a JSON object with a required `ucp` member holding `version` and `services` (and, from the release of 2026-04-08, `payment_handlers`, which is not required here because earlier releases did not have it). */
const UCP_PROFILE: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "Universal Commerce Protocol, Specification Overview, Abschnitt Profile Structure",
    referenceEn: "Universal Commerce Protocol, specification overview, section Profile Structure",
    url: "https://ucp.dev/latest/specification/overview/",
};

/** The Agentic Commerce Protocol, release 2026-04-17 (its JSON schema, `DiscoveryResponse`): the discovery document at `/.well-known/acp.json`. The RFC text of the discovery document is still marked unreleased. */
const ACP_DISCOVERY: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "Agentic Commerce Protocol, Version 2026-04-17, JSON-Schema DiscoveryResponse (/.well-known/acp.json)",
    referenceEn: "Agentic Commerce Protocol, version 2026-04-17, JSON schema DiscoveryResponse (/.well-known/acp.json)",
    url: "https://github.com/agentic-commerce-protocol/agentic-commerce-protocol/blob/main/spec/2026-04-17/json-schema/schema.agentic_checkout.json",
};

export {
    A2A_AGENT_CARD,
    ACP_DISCOVERY,
    AGENT_SKILLS_INDEX,
    AI_CATALOG,
    APPLEBOT,
    OPENAI_BOTS,
    PERPLEXITY_BOTS,
    RFC_8414,
    RFC_9727,
    RFC_9728,
    UCP_PROFILE,
    WEBMCP_DECLARATIVE,
    AIPREF_ATTACH,
    BGH_REFERRAL,
    CONTENT_SIGNALS,
    GOOGLE_AI_FEATURES,
    GOOGLE_GEN_AI_CONTROLS,
    GOOGLE_JAVASCRIPT,
    GOOGLE_ROBOTS_META,
    LLMS_TXT_PROPOSAL,
    RFC_9110_ACCEPT,
    TDMREP,
    VERCEL_MERJ,
};
