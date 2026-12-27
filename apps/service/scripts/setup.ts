/**
 * Local setup: `pnpm service:setup` (or `pnpm run setup` here).
 *
 * Writes `.dev.vars` from `.dev.vars.example` with fresh secrets when it is missing. When it exists, adds only the keys the
 * example has and the file lacks, and never changes a value that is there. Running it again changes nothing.
 *
 * The local D1 and the Durable Object storage need no step: the dev server creates their tables on the first request.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Secrets generated per machine: the example holds an empty value or a placeholder for each. `DATA_ENCRYPTION_KEY_PREVIOUS` is
 * deliberately not here: it is only set while rotating `DATA_ENCRYPTION_KEY`, and setup adds it with no value. The same holds for
 * `ENGINE_SECRET_PREVIOUS`.
 */
const GENERATED: Record<string, () => string> = {
    BETTER_AUTH_SECRET: () => randomBytes(32).toString("base64"),
    DATA_ENCRYPTION_KEY: () => randomBytes(32).toString("base64"),
    DEV_PAYMENT_SECRET: () => randomBytes(32).toString("hex"),
    ENGINE_SECRET: () => randomBytes(32).toString("hex"),
    LUNORA_ADMIN_TOKEN: () => randomBytes(32).toString("hex"),
    LUNORA_RELAY_SECRET: () => randomBytes(32).toString("hex"),
};

const ASSIGNMENT = /^([A-Z][A-Z0-9_]*)=(.*)$/;

/** The active `KEY=value` lines of an env file, in order; comments and blank lines are skipped. */
export const assignments = (text: string): Map<string, string> =>
    new Map(
        text
            .split("\n")
            .map((line) => ASSIGNMENT.exec(line.trim()))
            .filter((match): match is RegExpExecArray => match !== null)
            .map((match) => [match[1] as string, match[2] as string]),
    );

const isPlaceholder = (value: string): boolean => value === "" || value === '""' || value.includes("replace-with");

/** The value a key gets on this machine: a fresh secret where the example has none, else the example's value. */
const valueFor = (key: string, exampleValue: string): string => {
    const generate = GENERATED[key];

    return generate !== undefined && isPlaceholder(exampleValue) ? `"${generate()}"` : exampleValue;
};

/** The new `.dev.vars` text and the keys it added, or the existing text unchanged when nothing is missing. */
export const setUp = (example: string, existing: string | undefined): { added: string[]; text: string } => {
    if (existing === undefined) {
        const exampleValues = assignments(example);
        const text = example
            .split("\n")
            .map((line) => {
                const match = ASSIGNMENT.exec(line.trim());

                return match ? `${match[1] as string}=${valueFor(match[1] as string, exampleValues.get(match[1] as string) ?? "")}` : line;
            })
            .join("\n");

        return { added: [...exampleValues.keys()], text };
    }

    const present = assignments(existing);
    const missing = [...assignments(example)].filter(([key]) => !present.has(key));

    if (missing.length === 0) {
        return { added: [], text: existing };
    }

    const lines = missing.map(([key, value]) => `${key}=${valueFor(key, value)}`);

    return { added: missing.map(([key]) => key), text: `${existing.replace(/\n*$/, "\n")}\n# Added by \`pnpm service:setup\`.\n${lines.join("\n")}\n` };
};

const isEntryPoint = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1];

if (isEntryPoint) {
    const target = new URL("../.dev.vars", import.meta.url);
    const existing = existsSync(target) ? readFileSync(target, "utf8") : undefined;
    const { added, text } = setUp(readFileSync(new URL("../.dev.vars.example", import.meta.url), "utf8"), existing);

    if (added.length === 0) {
        process.stdout.write(".dev.vars is complete; nothing changed.\n");
    } else {
        writeFileSync(target, text);
        process.stdout.write(`${existing === undefined ? "Wrote .dev.vars" : "Added to .dev.vars"}: ${added.join(", ")}\n`);
    }

    process.stdout.write("Next: pnpm service:dev (engine and app), then pnpm service:seed.\n");
}
