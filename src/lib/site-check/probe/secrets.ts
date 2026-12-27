import type { AiSecretKind } from "@/lib/site-check/http-types";

/**
 * Whether a file the probe read holds something that looks like a key or a token: a few well-known formats with a fixed prefix and a length, and the header of a private key followed by key material.
 * No entropy is guessed at and no word like "secret" or "password" counts. What a match is, is never kept: this module answers with the kind (an enum) and nothing else, so the value cannot reach a
 * result, a log line or an error. The patterns start with a literal and have bounded repeats, so the cost grows with the length of the text and no more.
 */

interface Format {
    kind: AiSecretKind;
    pattern: RegExp;
}

/** The first match of a format decides, in this order. Each is global so that a placeholder before a real value does not hide it. */
const FORMATS: ReadonlyArray<Format> = [
    { kind: "private-key", pattern: /-----BEGIN (?:DSA |EC |ENCRYPTED |OPENSSH |PGP |RSA )?PRIVATE KEY(?: BLOCK)?-----[\s\S]{0,120}?[\w+/]{64}/g },
    { kind: "aws-access-key", pattern: /\b(?:AKIA|ASIA)[\dA-Z]{16}\b/g },
    { kind: "github-token", pattern: /\b(?:gh[opsu]_[\dA-Za-z]{36,255}|ghr_[\dA-Za-z]{36,255}|github_pat_\w{50,255})\b/g },
    { kind: "slack-token", pattern: /\bxox[abprs]-(?=[\dA-Za-z-]{0,200}\d)[\dA-Za-z-]{24,200}/g },
    { kind: "stripe-key", pattern: /\b[rs]k_live_[\dA-Za-z]{24,200}\b/g },
    { kind: "google-api-key", pattern: /\bAIza[\w-]{35}\b/g },
    { kind: "sendgrid-key", pattern: /\bSG\.[\w-]{22}\.[\w-]{43}\b/g },
    { kind: "anthropic-key", pattern: /\bsk-ant-(?:admin|api)\d{2}-[\w-]{40,300}/g },
    { kind: "openai-key", pattern: /\bsk-(?:admin|proj|svcacct)-[\w-]{40,300}/g },
    { kind: "npm-token", pattern: /\bnpm_[\dA-Za-z]{36}\b/g },
];

/** Words that make a match an example in a document and no credential. */
const PLACEHOLDER = /example|placeholder|your|dummy|sample|redacted|changeme|xxxx|0000|1234567890|abcdefgh/i;

/** The most matches of one format that are looked at: a file full of placeholders costs no more than that. */
const MAX_MATCHES = 20;

/** Fewer distinct characters than this after the prefix is a filler (`AKIA` and sixteen of the same letter), not a key. */
const MIN_DISTINCT = 6;

const isPlaceholder = (match: string): boolean => PLACEHOLDER.test(match) || new Set(match.slice(-24)).size < MIN_DISTINCT;

/** The kind of the first thing in the text that looks like a key or a token, or undefined. */
const secretKindOf = (text: string): AiSecretKind | undefined => {
    for (const { kind, pattern } of FORMATS) {
        let seen = 0;

        for (const match of text.matchAll(pattern)) {
            seen += 1;

            if (!isPlaceholder(match[0])) {
                return kind;
            }

            if (seen >= MAX_MATCHES) {
                break;
            }
        }
    }

    return undefined;
};

export { secretKindOf };
