import type { AiSecretKind, ScriptSecretHit, ScriptSecretKind } from "@/lib/site-check/http-types";

/**
 * Whether text holds something that looks like a key or a token. `secretKindOf` recognises a few well-known formats with a fixed prefix and a length, and the header of a private key followed by key
 * material; it does not guess at entropy and ignores words like "secret" or "password". `scriptSecretsIn` also reports named assignments (`apiKey: "…"`, `password: "…"`) with a non-placeholder value
 * and adds the line. No match is ever kept: both answer with the kind and line only, never the value, so a secret cannot reach a result, a log line or an error. The patterns start with a literal and
 * have bounded repeats, so the cost grows with the length of the text and no more.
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

/** A name assignment in delivered code that looks like a credential, for example `apiKey: "…"`. Uses the same placeholder filter as the fixed formats. */
const GENERIC_SECRET =
    /\b(password|passwd|pwd|passphrase|client[_-]?secret|secret[_-]?key|secret|token|api[_-]?key|apikey|access[_-]?key|auth[_-]?token|bearer)\b\s*[:=]\s*["'`]([^"'`\s]{12,200})["'`]/gi;

const MAX_SCRIPT_HITS = 10;

const lineAt = (text: string, index: number): number => {
    let line = 1;

    for (let at = text.indexOf("\n"); at !== -1 && at < index; at = text.indexOf("\n", at + 1)) {
        line += 1;
    }

    return line;
};

/**
 * Every place in delivered script text that looks like a credential: the fixed formats with their kind, and a named assignment as `generic-secret`. Only the kind and the
 * line are returned, never the value or a piece of it. The list is capped, so a file full of matches costs no more than the cap.
 */
const scriptSecretsIn = (text: string): ScriptSecretHit[] => {
    const hits: ScriptSecretHit[] = [];
    const seen = new Set<string>();
    const knownLines = new Set<number>();
    const add = (kind: ScriptSecretKind, line: number): void => {
        const key = `${kind}\u0000${line}`;

        if (!seen.has(key) && hits.length < MAX_SCRIPT_HITS) {
            seen.add(key);
            hits.push({ kind, line });
        }
    };

    for (const { kind, pattern } of FORMATS) {
        let seenOfFormat = 0;

        for (const match of text.matchAll(pattern)) {
            seenOfFormat += 1;

            if (!isPlaceholder(match[0])) {
                const line = lineAt(text, match.index ?? 0);

                knownLines.add(line);
                add(kind, line);
            }

            if (seenOfFormat >= MAX_MATCHES || hits.length >= MAX_SCRIPT_HITS) {
                break;
            }
        }
    }

    if (hits.length < MAX_SCRIPT_HITS) {
        let seenGeneric = 0;

        for (const match of text.matchAll(GENERIC_SECRET)) {
            seenGeneric += 1;

            if (seenGeneric > MAX_MATCHES || hits.length >= MAX_SCRIPT_HITS) {
                break;
            }

            const value = match[2] ?? "";
            const line = lineAt(text, match.index ?? 0);

            if (knownLines.has(line) || PLACEHOLDER.test(value) || new Set(value).size < 8) {
                continue;
            }

            add("generic-secret", line);
        }
    }

    return hits;
};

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

export { scriptSecretsIn, secretKindOf };
