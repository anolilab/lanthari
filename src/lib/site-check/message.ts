import type { MessageValues } from "@/lib/site-check/types";

/**
 * Turns a message template into segments the report renders as text and code, never as HTML. The template is ours;
 * the values come from the scanned site and are untrusted, so they only ever fill a slot as plain text.
 *
 * Template syntax: `{name}` is a value, `{name:one|other}` is the word `one` when the value is 1 and `other` otherwise
 * (the value itself is written with `{name}`), a pair of backticks marks a code span. A value may sit inside a code span
 * (`{host}` in backticks), which renders the value as code.
 */

type Segment = { kind: "code"; value: string } | { kind: "text"; value: string };

/** The longest quote a finding may carry (a policy sentence or a button label), in characters. */
const MAX_QUOTE_LENGTH = 200;

const PLACEHOLDER = /\{([a-z][\w-]*)(?::([^{}|`]*)\|([^{}|`]*))?\}/gi;

class MissingValueError extends Error {
    public readonly placeholder: string;

    public constructor(placeholder: string) {
        super(`No value for the placeholder {${placeholder}}`);
        this.placeholder = placeholder;
    }
}

/** The placeholder names a template uses, in order of first use. Catalog tests compare them with the values a rule returns. */
const placeholdersOf = (template: string): string[] => {
    const names = new Set<string>();

    for (const match of template.matchAll(PLACEHOLDER)) {
        names.add(match[1] ?? "");
    }

    return [...names];
};

const fill = (text: string, values: MessageValues): string =>
    text.replaceAll(PLACEHOLDER, (_whole, name: string, one: string | undefined, other: string | undefined) => {
        const value = values[name];

        if (value === undefined) {
            throw new MissingValueError(name);
        }

        if (one === undefined) {
            return String(value);
        }

        return value === 1 ? one : (other ?? "");
    });

const formatMessage = (template: string, values: MessageValues): Segment[] =>
    template
        .split("`")
        .map((part, index): Segment => {
            return { kind: index % 2 === 1 ? "code" : "text", value: fill(part, values) };
        })
        .filter((segment) => segment.value !== "");

/** Cuts a quote to the limit and marks the cut. Quotes go through this before they become a value. */
const truncateQuote = (text: string, maxLength = MAX_QUOTE_LENGTH): string => {
    const clean = text.replaceAll(/\s+/g, " ").trim();

    return clean.length <= maxLength ? clean : `${clean.slice(0, maxLength - 1).trimEnd()}…`;
};

export type { Segment };
export { formatMessage, MAX_QUOTE_LENGTH, MissingValueError, placeholdersOf, truncateQuote };
