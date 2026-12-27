/**
 * What counts as a change of a page between two checks (plan 020, step 3): the rules, free of the database so they are tested on their own.
 *
 * A page keeps its last three recorded states of each fact, newest first. A change counts only when the new value differs from both of
 * the last two; the first time a page is seen there is nothing to differ from, so it is no change. What a check did not read it does not
 * touch, so no state is dropped for it (the per-page rule of `lib/settle-site.ts`).
 *
 * The ignore patterns of a site are plain substrings, or line prefixes when they start with `^`. They are never regular expressions: a
 * Worker cannot stop a runaway one, and the matching here is one `includes` or `startsWith` per line and pattern.
 */
import { LunoraError } from "@lunora/errors";
import { diffLines } from "diff";

export const CHANGE_KINDS = ["canonical", "imprint", "noindex", "privacy", "status", "title", "tracking"] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

/** The facts of one page, each with its own list of states. */
export type FactKind = "canonical" | "noindex" | "status" | "title" | "tracking";
/** The texts watched: the privacy policy and the imprint. */
export type TextKind = "imprint" | "privacy";

/** `additions` reports a text change only when a line was added, `removals` only when one was removed. */
export type TextMode = "additions" | "any" | "off" | "removals";

export interface ChangeSettings {
    canonical: boolean;
    ignore: string[];
    imprint: TextMode;
    noindex: boolean;
    privacy: TextMode;
    status: boolean;
    title: boolean;
    tracking: boolean;
}

/** A site with no settings of its own watches everything. */
export const DEFAULT_SETTINGS: ChangeSettings = { canonical: true, ignore: [], imprint: "any", noindex: true, privacy: "any", status: true, title: true, tracking: true };

export const MAX_PATTERNS = 20;
export const MAX_PATTERN_LENGTH = 200;
/** What one change keeps of a text's added and removed lines. */
export const MAX_DIFF_LINES = 50;
/** A kept line is cut here. */
export const MAX_DIFF_LINE = 300;
/** The most states kept of one fact of one page, and of one text. */
export const MAX_STATES = 3;

/** The settings of a site, with what it did not set filled in. */
export const settingsOf = (site: { changeWatch?: Partial<ChangeSettings> | undefined }): ChangeSettings => ({ ...DEFAULT_SETTINGS, ...site.changeWatch });

export interface FactState {
    at: number;
    runId: string;
    value: string;
}

/** Whether `next` differs from both of the last two recorded values. No recorded value, no change: the first sight of a page is not one. */
export const differsFromBoth = (previous: readonly string[], next: string): boolean => previous.length > 0 && previous.slice(0, 2).every((value) => value !== next);

/** The states after one more read, newest first, at most `MAX_STATES`. */
export const pushState = <S>(states: readonly S[], state: S): S[] => [state, ...states].slice(0, MAX_STATES);

export interface ChangeDraft {
    added: string[];
    addedCount: number;
    after: string;
    before: string;
    kind: ChangeKind;
    removed: string[];
    removedCount: number;
}

const draft = (kind: ChangeKind, before: string, after: string, extra: Partial<ChangeDraft> = {}): ChangeDraft => {
    return { added: [], addedCount: 0, after, before, kind, removed: [], removedCount: 0, ...extra };
};

const isNoindex = (robots: string): boolean => robots.split(",").includes("noindex");
const vendorsOf = (value: string): string[] => (value === "" ? [] : value.split("\n"));
const isOk = (status: string): boolean => status.startsWith("2");

/**
 * The change one fact shows, if it is one. `previous` holds the recorded values, newest first.
 *
 * - status: a page that answered 2xx now answers 4xx or 5xx;
 * - title: a title that was there is gone or other;
 * - noindex: a page that was indexable now says `noindex` in its robots meta tag or `X-Robots-Tag`;
 * - canonical: a canonical address that was there is gone or points elsewhere;
 * - tracking: a tracking vendor appeared or disappeared.
 */
export const factChange = (kind: FactKind, previous: readonly string[], next: string): ChangeDraft | undefined => {
    const [before = ""] = previous;

    switch (kind) {
        case "canonical": {
            return differsFromBoth(previous, next) && before !== "" ? draft(kind, before, next) : undefined;
        }
        case "noindex": {
            return differsFromBoth(previous.map((value) => String(isNoindex(value))), String(isNoindex(next))) && isNoindex(next) ? draft(kind, before, next) : undefined;
        }
        case "status": {
            return differsFromBoth(previous, next) && isOk(before) && Number(next) >= 400 ? draft(kind, before, next) : undefined;
        }
        case "title": {
            return differsFromBoth(previous, next) && before !== "" ? draft(kind, before, next) : undefined;
        }
        case "tracking": {
            if (!differsFromBoth(previous, next)) {
                return undefined;
            }

            const was = new Set(vendorsOf(before));
            const now = new Set(vendorsOf(next));
            const added = [...now].filter((vendor) => !was.has(vendor));
            const removed = [...was].filter((vendor) => !now.has(vendor));

            return added.length + removed.length === 0 ? undefined : draft(kind, [...was].join(", "), [...now].join(", "), { added, addedCount: added.length, removed, removedCount: removed.length });
        }
    }
};

interface BuiltIn {
    /** A line this long or longer is not matched: a sentence of the policy that happens to mention the phrase is not a date line. */
    maxLength: number;
    prefix?: boolean;
    text: string;
}

/**
 * Lines that change on their own and say nothing about the text: the date a page was last revised, and a session identifier. Matched
 * case-insensitively, only on short lines.
 */
export const BUILT_IN_IGNORES: readonly BuiltIn[] = [
    { maxLength: 80, prefix: true, text: "stand:" },
    { maxLength: 80, prefix: true, text: "stand vom" },
    { maxLength: 80, prefix: true, text: "stand der datenschutzerklärung" },
    { maxLength: 80, prefix: true, text: "stand dieser" },
    { maxLength: 80, prefix: true, text: "gültig ab" },
    { maxLength: 80, prefix: true, text: "letzte änderung" },
    { maxLength: 80, prefix: true, text: "zuletzt geändert" },
    { maxLength: 80, prefix: true, text: "last updated" },
    { maxLength: 80, prefix: true, text: "last modified" },
    { maxLength: 80, prefix: true, text: "effective date" },
    { maxLength: 80, text: "zuletzt aktualisiert" },
    { maxLength: 80, text: "letzte aktualisierung" },
    { maxLength: 80, text: "last updated" },
    { maxLength: 200, text: "phpsessid=" },
    { maxLength: 200, text: "jsessionid=" },
    { maxLength: 200, text: "sessionid=" },
];

interface Pattern {
    isPrefix: boolean;
    maxLength: number;
    text: string;
}

const fromBuiltIn = (entry: BuiltIn): Pattern => {
    return { isPrefix: entry.prefix === true, maxLength: entry.maxLength, text: entry.text };
};

/** The pattern as the owner wrote it: a leading `^` makes it a line prefix, anything else is a substring. */
const fromOwner = (pattern: string): Pattern => {
    const isPrefix = pattern.startsWith("^");

    return { isPrefix, maxLength: Number.POSITIVE_INFINITY, text: (isPrefix ? pattern.slice(1) : pattern).trim().toLowerCase() };
};

const BUILT_IN: readonly Pattern[] = BUILT_IN_IGNORES.map((entry) => fromBuiltIn(entry));

/**
 * The ignore patterns an owner may save: trimmed, none empty (an empty substring would match every line and mute the text without a
 * sound), at most 200 characters, no control characters, no repeats (ignoring case), at most 20. `^` only at the start.
 */
export const cleanIgnore = (patterns: readonly string[]): string[] => {
    const seen = new Set<string>();
    const kept: string[] = [];

    for (const entry of patterns) {
        const pattern = entry.trim();
        const text = pattern.startsWith("^") ? pattern.slice(1).trim() : pattern;

        if (text === "") {
            throw new LunoraError("VALIDATION_ERROR", "ignore: a pattern must not be empty");
        }

        if (pattern.length > MAX_PATTERN_LENGTH) {
            throw new LunoraError("VALIDATION_ERROR", `ignore: a pattern is at most ${MAX_PATTERN_LENGTH} characters`);
        }

        if (/\p{Cc}/u.test(pattern)) {
            throw new LunoraError("VALIDATION_ERROR", "ignore: a pattern must not hold control characters");
        }

        if (!seen.has(pattern.toLowerCase())) {
            seen.add(pattern.toLowerCase());
            kept.push(pattern);
        }
    }

    if (kept.length > MAX_PATTERNS) {
        throw new LunoraError("VALIDATION_ERROR", `ignore: at most ${MAX_PATTERNS} patterns`);
    }

    return kept;
};

const isIgnored = (line: string, patterns: readonly Pattern[]): boolean => {
    const lower = line.toLowerCase();

    return patterns.some((pattern) => line.length < pattern.maxLength && (pattern.isPrefix ? lower.startsWith(pattern.text) : lower.includes(pattern.text)));
};

/** The lines of a text left after the built-in list and the site's own patterns took theirs out. */
export const withoutIgnored = (lines: readonly string[], ignore: readonly string[]): string[] => {
    const patterns = [...BUILT_IN, ...ignore.map((pattern) => fromOwner(pattern))];

    return lines.filter((line) => !isIgnored(line, patterns));
};

export interface LineDiff {
    added: string[];
    removed: string[];
}

/** A run of lines that are in both texts, only in the old one or only in the new one. */
export interface DiffPart {
    lines: string[];
    state: "added" | "removed" | "same";
}

/** The most lines two texts may differ by before the diff stops looking for what they share. */
export const MAX_EDIT = 4000;

const linesOf = (value: string): string[] => value.split("\n").filter((line, index, all) => !(index === all.length - 1 && line === ""));

/**
 * How two texts differ, in order, line by line. The Myers diff of the `diff` package; a pair of texts further apart than `MAX_EDIT` lines
 * (a policy replaced as a whole) is taken as all removed and all added, which is what it is.
 */
export const diffParts = (before: readonly string[], after: readonly string[]): DiffPart[] => {
    const result = diffLines(before.map((line) => `${line}\n`).join(""), after.map((line) => `${line}\n`).join(""), { maxEditLength: MAX_EDIT });

    if (result === undefined) {
        return [
            ...(before.length === 0 ? [] : [{ lines: [...before], state: "removed" as const }]),
            ...(after.length === 0 ? [] : [{ lines: [...after], state: "added" as const }]),
        ];
    }

    return result.map((part) => {
        return { lines: linesOf(part.value), state: part.added ? ("added" as const) : part.removed ? ("removed" as const) : ("same" as const) };
    });
};

export const lineDiff = (before: readonly string[], after: readonly string[]): LineDiff => {
    const parts = diffParts(before, after);

    return { added: parts.filter((part) => part.state === "added").flatMap((part) => part.lines), removed: parts.filter((part) => part.state === "removed").flatMap((part) => part.lines) };
};

const cut = (lines: readonly string[]): string[] => lines.slice(0, MAX_DIFF_LINES).map((line) => line.slice(0, MAX_DIFF_LINE));

/**
 * The change a text shows, if it is one. `previous` holds the recorded versions, newest first; both sides go through the ignore lines
 * before they are compared, so a changed date on its own is no change, and the new text must differ from both of the last two.
 */
export const textChange = (kind: TextKind, previous: readonly (readonly string[])[], next: readonly string[], settings: ChangeSettings): ChangeDraft | undefined => {
    const mode = settings[kind];
    const [last] = previous;

    if (mode === "off" || last === undefined) {
        return undefined;
    }

    const kept = withoutIgnored(next, settings.ignore);
    const before = previous.slice(0, 2).map((lines) => withoutIgnored(lines, settings.ignore));

    if (!differsFromBoth(
        before.map((lines) => lines.join("\n")),
        kept.join("\n"),
    )) {
        return undefined;
    }

    const { added, removed } = lineDiff(before[0] ?? [], kept);

    if ((mode === "additions" && added.length === 0) || (mode === "removals" && removed.length === 0) || added.length + removed.length === 0) {
        return undefined;
    }

    return draft(kind, "", "", { added: cut(added), addedCount: added.length, removed: cut(removed), removedCount: removed.length });
};
