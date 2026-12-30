import type { HttpScan } from "@/lib/site-check/http-types";
import { AGENT_NAMES, agentEntriesOf } from "@/lib/site-check/rules/ai/shared";
import type { AgentKind } from "@/lib/site-check/rules/ai/shared";
import {
    A2A_AGENT_CARD,
    ACP_DISCOVERY,
    AGENT_SKILLS_INDEX,
    AI_CATALOG,
    RFC_8414,
    RFC_9727,
    RFC_9728,
    UCP_PROFILE,
    WEBMCP_DECLARATIVE,
} from "@/lib/site-check/rules/ai/sources";
import { parsedBody } from "@/lib/site-check/scan/html";
import { startPage } from "@/lib/site-check/scan/scan";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * Information: which files and markers for AI agents the site has, in one row. The check asks for the well-known files of the standards for agents (the API catalogue, the metadata of an OAuth authorization
 * server and of a protected resource, the AI catalogue through which MCP server cards are found, the A2A agent card, the agent skills index) and, for a shop, the files of the two commerce protocols; it reads the
 * declarative WebMCP attributes from the start page it already has. A site with none of them has nothing to do, and the row says so: an agent file is no duty. A file that is wrong, a key in a file and a file that
 * is not what its address claims are the findings of `ai-agent-file-invalid`, `ai-agent-file-secret` and `ai-agent-files-disagree`. This rule carries the one "not tested" row of the requests for agents, with a
 * row for each reason; a request that could not be judged makes it, and the service holds the findings of the whole family open then (`rule-families.ts`).
 *
 * A shop file is asked for only when the check recognised a shop. A site that is none gets a "not applicable" row with the reason `shop-files-not-asked` instead, so that the service knows those two files were not asked for
 * in this check and keeps an earlier finding about them open: not asking is no proof that the file is gone.
 */

const NONE = "";

const nameOf = (kind: AgentKind): string => AGENT_NAMES[kind];

const agentInterfaces: RuleDefinition<HttpScan> = {
    basis: [RFC_9727, RFC_8414, RFC_9728, AI_CATALOG, A2A_AGENT_CARD, AGENT_SKILLS_INDEX, WEBMCP_DECLARATIVE, UCP_PROFILE, ACP_DISCOVERY],
    evaluate: (scan): RuleResult[] => {
        const read = agentEntriesOf(scan);

        if (read === undefined) {
            return [];
        }

        const { entries, isShop, origin } = read;
        const found = entries.filter((entry) => entry.kind !== "skill-file" && entry.outcome === "found").map((entry) => nameOf(entry.kind as AgentKind));
        const start = startPage(scan);
        const tools = start === undefined ? 0 : parsedBody(start).toolForms;
        const redirects = entries
            .filter((entry) => entry.facts?.redirect === true && entry.kind !== "skill-file")
            .map((entry) => nameOf(entry.kind as AgentKind));
        const untested = entries.filter((entry) => entry.outcome === "not-tested");
        // One row for each reason (a challenge page for one address and a rate limit for another), each naming its own addresses.
        const reasons = [...new Set(untested.map((entry) => entry.reason ?? "unknown"))];
        const gaps = reasons.map((reason): RuleResult => {
            const list = untested.filter((entry) => (entry.reason ?? "unknown") === reason).map((entry) => entry.path);

            return { state: "not-tested", values: { addresses: list.join("\n"), count: list.length, reason, url: list[0] ?? origin } };
        });
        const listed = [...found, ...(tools > 0 ? ["WebMCP (toolname)"] : [])];
        const results: RuleResult[] = [];

        if (gaps.length === 0 || listed.length > 0) {
            results.push({
                severity: "ok",
                state: "ok",
                values: {
                    none: listed.length === 0 ? 1 : 0,
                    files: listed.length === 0 ? NONE : ` ${listed.join(", ")}.`,
                    moved: redirects.length > 0 ? 1 : 0,
                    redirects: redirects.length === 0 ? NONE : ` ${redirects.join(", ")}.`,
                },
            });
        }

        if (!isShop) {
            results.push({ state: "not-applicable", values: { count: 1, reason: "shop-files-not-asked", url: origin } });
        }

        return [...results, ...gaps];
    },
    group: "ai",
    id: "ai-agent-interfaces",
    kind: "measured",
    messages: {
        de: {
            observation:
                "{none:Die Prüfung hat keine Dateien für KI-Agenten gefunden. Das ist in Ordnung, es gibt nichts zu tun.|Die Prüfung hat diese Dateien oder Angaben für KI-Agenten gefunden:}{files} {moved:Weiterleitungen folgt die Prüfung nicht, diese Adressen leiten weiter und gelten als nicht vorhanden:|}{redirects} Gesucht wird nach den Dateien, die Standards für Agenten vorsehen: ein Verzeichnis der Programmierschnittstellen (RFC 9727), die Beschreibung eines OAuth-Servers (RFC 8414) und einer geschützten Ressource (RFC 9728), ein KI-Katalog, über den MCP-Server gefunden werden, die Visitenkarte eines A2A-Agenten und ein Verzeichnis von Agenten-Fähigkeiten (Skills). Dazu kommt bei einem Shop je eine Datei der Protokolle UCP und ACP für Einkäufe durch Agenten. Auf der Startseite sucht die Prüfung nach Formularen, die sich mit dem WebMCP-Attribut toolname als Werkzeug für Agenten anbieten. Die meisten Websites haben keine dieser Dateien und brauchen sie nicht.",
            recommendation:
                "Nichts zu tun. Eine Website braucht diese Dateien nicht, um gefunden oder gelesen zu werden. Nur wer Agenten ausdrücklich eine Schnittstelle anbieten will, veröffentlicht sie und hält sie dann gültig.",
            title: "Dateien für KI-Agenten",
        },
        en: {
            observation:
                "{none:The check found no files for AI agents. That is fine, there is nothing to do.|The check found these files or markers for AI agents:}{files} {moved:The check does not follow redirects; these addresses redirect and count as not there:|}{redirects} It looks for the files that standards for agents provide: a directory of programming interfaces (RFC 9727), the description of an OAuth server (RFC 8414) and of a protected resource (RFC 9728), an AI catalogue through which MCP servers are found, the business card of an A2A agent and a directory of agent skills. For a shop it adds one file each of the protocols UCP and ACP for purchases by agents. On the start page it looks for forms that offer themselves as a tool for agents with the WebMCP attribute toolname. Most websites have none of these files and do not need them.",
            recommendation:
                "Nothing to do. A website does not need these files to be found or read. Only a site that wants to offer agents an interface publishes them, and then keeps them valid.",
            title: "Files for AI agents",
        },
    },
    needsLegalReview: false,
    severity: "ok",
    stepKey: "ai-agent-files",
};

export default agentInterfaces;
