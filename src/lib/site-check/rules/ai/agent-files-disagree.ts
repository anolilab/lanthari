import type { HttpScan } from "@/lib/site-check/http-types";
import { AGENT_NAMES, agentEntriesOf } from "@/lib/site-check/rules/ai/shared";
import type { AgentKind } from "@/lib/site-check/rules/ai/shared";
import { RFC_8414, RFC_9728 } from "@/lib/site-check/rules/ai/sources";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * A file for agents that does not match the address it was found at, on the facts two standards say must match: low. RFC 8414, 3.3: the `issuer` of the metadata of an authorization server MUST be identical to
 * the issuer identifier the well-known address was made from, which for a file at `/.well-known/oauth-authorization-server` is the origin. RFC 9728, 3.3: the `resource` of the metadata of a protected resource
 * MUST be identical to the resource identifier it was made from (or to the address of the request, when the file was found through a `WWW-Authenticate` header, which the check does not know), so only a resource on
 * another origin counts here. Both standards say the data MUST NOT be used then. No other pairing of files is reported: nothing the standards say demands, for example, that an agent card and a catalogue list each other.
 * The result names the file and the member, never the value the file gives.
 */

const agentFilesDisagree: RuleDefinition<HttpScan> = {
    basis: [RFC_8414, RFC_9728],
    evaluate: (scan): RuleResult[] => {
        const read = agentEntriesOf(scan);

        if (read === undefined) {
            return [];
        }

        return read.entries
            .filter((entry) => entry.outcome === "found" && entry.facts?.mismatch !== undefined)
            .map((entry): RuleResult => {
                return {
                    state: "found",
                    values: { member: entry.facts?.mismatch ?? "", name: AGENT_NAMES[entry.kind as AgentKind], origin: read.origin, url: entry.path },
                };
            });
    },
    fix: {
        change: {
            de: "Im Feld `issuer` der OAuth-Beschreibung die Adresse des Servers eintragen, aus der die Adresse der Datei gebildet ist (hier die Hauptadresse der Website, ohne Pfad, Abfrage und Anker). Im Feld `resource` der Beschreibung der geschützten Ressource die Adresse der Ressource eintragen, die auf derselben Website liegt.",
            en: "In the field `issuer` of the OAuth description put the address of the server from which the address of the file is made (here the main address of the website, without a path, query or fragment). In the field `resource` of the description of the protected resource put the address of the resource, which is on the same website.",
        },
        examples: [{ code: '{\n  "issuer": "https://example.com"\n}', language: "json" }],
        location: "server",
        verify: {
            de: "Das Feld `issuer` ist gleich der Adresse, unter der die Datei `/.well-known/oauth-authorization-server` liegt, ohne diesen Pfad.",
            en: "The field `issuer` equals the address at which the file `/.well-known/oauth-authorization-server` lies, without that path.",
        },
    },
    group: "ai",
    id: "ai-agent-files-disagree",
    kind: "measured",
    messages: {
        de: {
            observation:
                "In der Datei `{url}` ({name}) passt das Feld {member} nicht zu der Adresse, unter der die Datei liegt ({origin}). Der Standard verlangt, dass beide gleich sind, und sagt, dass die Angaben sonst nicht verwendet werden dürfen. Die Prüfung nennt den Wert aus der Datei nicht.",
            recommendation: "Das Feld auf die Adresse setzen, unter der die Datei liegt. Wer die Datei nicht braucht, entfernt sie.",
            title: "Eine Datei für KI-Agenten passt nicht zu ihrer Adresse",
        },
        en: {
            observation:
                "In the file `{url}` ({name}) the field {member} does not match the address the file is at ({origin}). The standard requires them to be the same and says the data must not be used otherwise. The check does not name the value from the file.",
            recommendation: "Set the field to the address the file is at. If the file is not needed, remove it.",
            title: "A file for AI agents does not match its address",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "ai-agent-files",
};

export default agentFilesDisagree;
