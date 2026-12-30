import type { HttpScan } from "@/lib/site-check/http-types";
import { agentEntriesOf } from "@/lib/site-check/rules/ai/shared";
import { AGENT_SKILLS_INDEX } from "@/lib/site-check/rules/ai/sources";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * A skill file that does not match the fingerprint its index states: low. The discovery draft 0.2.0 gives every skill of an index a `digest`, the SHA-256 of the raw bytes of its file ("Integrity and Verification"),
 * and says a client MUST NOT use a file whose hash differs. The check asks for at most three skill files (`skill-md` entries) on the host of the index, hashes the bytes and drops them (`probe/ai-files.ts`). An index
 * of another schema version (or none, the first draft, which has no digests) is not read for digests, and a file that cannot be hashed (cut at the cap, not there) is no finding.
 */

const skillDigestMismatch: RuleDefinition<HttpScan> = {
    basis: [AGENT_SKILLS_INDEX],
    evaluate: (scan): RuleResult[] => {
        const read = agentEntriesOf(scan);

        if (read === undefined) {
            return [];
        }

        return read.entries
            .filter((entry) => entry.kind === "skill-file" && entry.outcome === "found" && entry.facts?.digest === "mismatch")
            .map((entry): RuleResult => ({ state: "found", values: { url: entry.path } }));
    },
    fix: {
        change: {
            de: "Den Fingerabdruck im Verzeichnis der Fähigkeiten (`digest`) neu berechnen, nachdem die Datei geändert wurde, oder die Datei auf den Stand zurücksetzen, zu dem er gehört. Er ist der SHA-256-Wert der Datei, geschrieben als `sha256:` und 64 Hexzeichen.",
            en: "Compute the fingerprint in the skills index (`digest`) again after the file was changed, or put the file back to the state it belongs to. It is the SHA-256 value of the file, written as `sha256:` and 64 hex characters.",
        },
        examples: [{ code: "shasum -a 256 SKILL.md", language: "bash" }],
        location: "server",
        verify: {
            de: "Der SHA-256-Wert der Datei, den `shasum -a 256` ausgibt, ist gleich dem Wert im Feld `digest` des Verzeichnisses.",
            en: "The SHA-256 value of the file that `shasum -a 256` prints equals the value in the `digest` field of the index.",
        },
    },
    group: "ai",
    id: "ai-skill-digest-mismatch",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Die Datei `{url}` hat nicht den Fingerabdruck, den das Verzeichnis der Fähigkeiten für sie nennt. Der Entwurf verlangt, dass Programme eine solche Datei nicht verwenden. Die Prüfung hat die Datei nur berechnet und nichts davon gespeichert.",
            recommendation: "Den Fingerabdruck im Verzeichnis neu berechnen oder die Datei zurücksetzen.",
            title: "Eine Fähigkeit passt nicht zu ihrem Fingerabdruck",
        },
        en: {
            observation:
                "The file `{url}` does not have the fingerprint the skills index states for it. The draft requires that programs do not use such a file. The check only computed the file's hash and kept none of it.",
            recommendation: "Compute the fingerprint in the index again or put the file back.",
            title: "A skill does not match its fingerprint",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "ai-agent-files",
};

export default skillDigestMismatch;
