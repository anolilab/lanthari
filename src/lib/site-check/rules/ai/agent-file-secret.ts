import type { AiSecretKind, HttpScan } from "@/lib/site-check/http-types";
import { DSGVO_32 } from "@/lib/site-check/rules/technical/exposed-files-sources";
import type { RuleDefinition, RuleResult } from "@/lib/site-check/types";

/**
 * A file the check fetched for AI assistants and agents that holds something that looks like a key or a token: medium. The formats are few and well known (`probe/secrets.ts`): a private key header followed by key
 * material, and the prefixed keys and tokens of a handful of services. A documentation placeholder does not match. No value is guessed from its entropy. The result names the file's address and the kind of the credential,
 * never the value nor any part of it: the probe does not keep it, so no rule, report or log line can show it. The basis is that of the exposed configuration files: the duty of security of processing, which a credential
 * in a file anyone can request puts at risk.
 */

/** What the kind of credential is called in a report: the services' own names, the same in both languages. */
const KIND_NAMES: Record<AiSecretKind, string> = {
    "anthropic-key": "Anthropic API key",
    "aws-access-key": "AWS access key ID",
    "github-token": "GitHub token",
    "google-api-key": "Google API key",
    "npm-token": "npm token",
    "openai-key": "OpenAI API key",
    "private-key": "private key",
    "sendgrid-key": "SendGrid API key",
    "slack-token": "Slack token",
    "stripe-key": "Stripe live key",
};

const agentFileSecret: RuleDefinition<HttpScan> = {
    basis: [DSGVO_32],
    evaluate: (scan): RuleResult[] => {
        const probe = scan.aiFiles;

        if (probe === undefined || "reason" in probe) {
            return [];
        }

        return probe.entries
            .filter((entry) => entry.outcome === "found" && entry.facts?.secret !== undefined)
            .map((entry): RuleResult => ({ state: "found", values: { kind: KIND_NAMES[entry.facts?.secret ?? "private-key"], url: entry.path } }));
    },
    fix: {
        change: {
            de: "Den Schlüssel oder das Token aus der Datei entfernen und beim Anbieter widerrufen, weil er als bekannt gelten muss. Einen neuen ausstellen und nur auf dem Server verwenden, nie in einer Datei, die jeder abrufen kann.",
            en: "Remove the key or token from the file and revoke it with the provider, because it must be treated as known. Issue a new one and use it on the server only, never in a file anyone can request.",
        },
        location: "server",
        requiresHumanReview: true,
        verify: {
            de: "Die genannte Datei enthält keinen Schlüssel und kein Token mehr, und der alte Schlüssel ist beim Anbieter gesperrt.",
            en: "The named file no longer holds a key or token, and the old key is revoked with the provider.",
        },
    },
    group: "ai",
    id: "ai-agent-file-secret",
    kind: "measured",
    messages: {
        de: {
            observation:
                "In der Datei `{url}` steht etwas, das wie ein Schlüssel oder Token aussieht: {kind}. Die Datei kann jeder abrufen. Die Prüfung erkennt nur wenige bekannte Formate und zeigt, speichert und protokolliert den Wert nicht, auch keinen Teil davon.",
            recommendation: "Den Schlüssel aus der Datei nehmen und beim Anbieter widerrufen. Einen neuen ausstellen.",
            title: "Eine öffentliche Datei enthält einen Schlüssel",
        },
        en: {
            observation:
                "The file `{url}` holds something that looks like a key or token: {kind}. Anyone can request the file. The check recognises only a few well-known formats and does not show, store or log the value, nor any part of it.",
            recommendation: "Take the key out of the file and revoke it with the provider. Issue a new one.",
            title: "A public file holds a key",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "ai-agent-files",
};

export default agentFileSecret;
