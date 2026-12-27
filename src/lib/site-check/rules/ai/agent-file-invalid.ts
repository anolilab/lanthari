import type { HttpScan } from "@/lib/site-check/http-types";
import { AGENT_NAMES, agentEntriesOf } from "@/lib/site-check/rules/ai/shared";
import type { AgentKind } from "@/lib/site-check/rules/ai/shared";
import { A2A_AGENT_CARD, ACP_DISCOVERY, AGENT_SKILLS_INDEX, AI_CATALOG, RFC_8414, RFC_9727, RFC_9728, UCP_PROFILE } from "@/lib/site-check/rules/ai/sources";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * A file for agents that is there and wrong: low. Only an answer 200 whose media type says JSON counts, and either it does not parse or it lacks a member its standard requires (`probe/ai-files.ts`).
 * Any other status, an HTML page, another media type, the site's page for a missing address and a JSON object that has none of the standard's own members (the error object many sites answer for every path)
 * are no file and no finding. The result names the file and the member (the standard's own name for it), and never anything the file holds: the parser's own message would quote it, so it is never used.
 * A request that could not be judged is the row of `ai-agent-interfaces`.
 */

const agentFileInvalid: RuleDefinition<HttpScan> = {
    basis: [RFC_9727, RFC_8414, RFC_9728, AI_CATALOG, A2A_AGENT_CARD, AGENT_SKILLS_INDEX, UCP_PROFILE, ACP_DISCOVERY],
    evaluate: (scan): RuleResult[] => {
        const read = agentEntriesOf(scan);

        if (read === undefined) {
            return [];
        }

        return read.entries
            .filter((entry) => entry.outcome === "found" && entry.facts?.invalid !== undefined)
            .map((entry): RuleResult => {
                return {
                    state: "found",
                    values: {
                        field: entry.facts?.invalid === "member" ? (entry.facts.field ?? "") : "",
                        member: entry.facts?.invalid === "member" ? 1 : 0,
                        name: entry.kind === "skill-file" ? "skill file" : AGENT_NAMES[entry.kind as AgentKind],
                        url: entry.path,
                    },
                };
            });
    },
    fix: {
        change: {
            de: "Die Datei so ausgeben, wie ihr Standard es beschreibt: gültiges JSON mit dem Medientyp des Standards (zum Beispiel `application/json`) und allen Feldern, die der Standard verlangt. Wer die Datei nicht braucht, entfernt sie, denn eine fehlende Datei ist kein Fehler.",
            en: "Output the file as its standard describes it: valid JSON with the media type of the standard (for example `application/json`) and every field the standard requires. If the file is not needed, remove it, since a missing file is no error.",
        },
        examples: [
            {
                code: 'HTTP/1.1 200 OK\nContent-Type: application/json\n\n{\n  "issuer": "https://example.com",\n  "response_types_supported": ["code"]\n}',
                language: "http",
                note: {
                    de: "Beispiel für die Beschreibung eines OAuth-Servers nach RFC 8414.",
                    en: "An example for the description of an OAuth server under RFC 8414.",
                },
            },
        ],
        location: "server",
        verify: {
            de: "Ein JSON-Prüfer liest die Datei ohne Fehler, und die Felder, die der Standard verlangt, sind alle da.",
            en: "A JSON validator reads the file without an error, and every field the standard requires is there.",
        },
    },
    group: "ai",
    id: "ai-agent-file-invalid",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Datei `{url}` ({name}) ist nicht gültig. {member:Das Feld „|Die Datei lässt sich nicht als JSON lesen.}{field}{member:“ fehlt, oder es hat nicht die Art, die der Standard verlangt.|} Die Prüfung hat nur geprüft, ob die Datei ihrem Standard entspricht, und nichts davon gespeichert. Dass die Datei fehlt, wäre kein Befund. Ein Agent, der sie liest, kann mit ihr aber nichts anfangen.",
            recommendation: "Die Datei reparieren oder entfernen. Gebraucht wird sie nicht.",
            title: "Eine Datei für KI-Agenten ist fehlerhaft",
        },
        en: {
            observation:
                'The file `{url}` ({name}) is not valid. {member:The field "|It cannot be read as JSON.}{field}{member:" is missing, or it does not have the type the standard requires.|} The check only looked at whether the file matches its standard and kept none of it. A missing file would be no finding. An agent that reads this file cannot use it, though.',
            recommendation: "Repair or remove the file. It is not needed.",
            title: "A file for AI agents is faulty",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "ai-agent-files",
};

export default agentFileInvalid;
