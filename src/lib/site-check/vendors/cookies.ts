import cookieData from "@/lib/site-check/data/cookies.generated.json" with { type: "json" };

/**
 * Looks a cookie name up in the Open Cookie Database extract (see `data/NOTICE-open-cookie-database.md`). The database
 * says what a cookie name is usually used for. It does not say what a given site does with it, so a result is a
 * suggestion for the report, never proof.
 */

type CookieCategory = "Analytics" | "Functional" | "Marketing" | "Necessary" | "Personalization" | "Security";

interface CookieDatabaseEntry {
    category: CookieCategory;
    name: string;
    retention: string;
    vendor: string;
    wildcard?: boolean | undefined;
}

interface CookieMatch {
    category: CookieCategory;
    retention: string;
    vendor: string;
}

interface CookieClassification {
    /** Every database entry that matches. Several entries share a name when different vendors use it. */
    candidates: CookieMatch[];
    /** The category when all candidates agree, `undefined` when they disagree. */
    category: CookieCategory | undefined;
    /** `exact` for a fixed name, `prefix` for a wildcard pattern the name starts with. */
    match: "exact" | "prefix";
    /** The wildcard pattern that matched, for a `prefix` match. */
    pattern?: string | undefined;
    /** Where the data comes from, ready to show next to a result. */
    source: string;
    /** The vendor when all candidates agree, `undefined` when they disagree. */
    vendor: string | undefined;
}

const CATEGORIES: ReadonlySet<string> = new Set(["Analytics", "Functional", "Marketing", "Necessary", "Personalization", "Security"]);

const isEntry = (entry: { category: string }): entry is CookieDatabaseEntry => CATEGORIES.has(entry.category);

const entries = cookieData.entries.filter((entry) => isEntry(entry));

/** Where the extracted data comes from: the one place the report and the source note take the name, licence and read date from. */
const COOKIE_DATABASE = {
    licence: "Apache-2.0",
    name: "Open Cookie Database",
    readOn: cookieData.retrievedOn,
} as const;

const SOURCE_NOTE = `${COOKIE_DATABASE.name} (${COOKIE_DATABASE.licence}), ${cookieData.source}, read on ${COOKIE_DATABASE.readOn}`;

/**
 * Wildcard patterns shorter than this, or short ones without a trailing separator, would match unrelated names (a
 * two-character pattern matches thousands of names). Such patterns are skipped, not guessed.
 */
const MIN_PATTERN_LENGTH = 3;
const MIN_PATTERN_LENGTH_WITHOUT_SEPARATOR = 4;

const isUsablePattern = (pattern: string): boolean => {
    if (pattern.length < MIN_PATTERN_LENGTH) {
        return false;
    }

    return pattern.endsWith("_") || pattern.endsWith("-") || pattern.length >= MIN_PATTERN_LENGTH_WITHOUT_SEPARATOR;
};

const groupBy = (list: CookieDatabaseEntry[]): Map<string, CookieMatch[]> => {
    const groups = new Map<string, CookieMatch[]>();

    for (const { category, name, retention, vendor } of list) {
        groups.set(name, [...(groups.get(name) ?? []), { category, retention, vendor }]);
    }

    return groups;
};

const exactNames = groupBy(entries.filter((entry) => entry.wildcard !== true));

/** Wildcard patterns, longest first, so the most specific pattern wins. */
const longestFirst = (groups: Map<string, CookieMatch[]>): [string, CookieMatch[]][] => {
    const usable = [...groups].filter(([pattern]) => isUsablePattern(pattern));

    usable.sort(([a], [b]) => b.length - a.length);

    return usable;
};

const wildcardPatterns = longestFirst(groupBy(entries.filter((entry) => entry.wildcard === true)));

const unanimous = <Value>(values: Value[]): Value | undefined => {
    const [first] = values;

    return values.every((value) => value === first) ? first : undefined;
};

const result = (candidates: CookieMatch[], match: CookieClassification["match"], pattern?: string): CookieClassification => {
    return {
        candidates,
        category: unanimous(candidates.map((candidate) => candidate.category)),
        match,
        pattern,
        source: SOURCE_NOTE,
        vendor: unanimous(candidates.map((candidate) => candidate.vendor)),
    };
};

/** Cookie names are case-sensitive, so the lookup is too. An exact entry beats a wildcard pattern. */
const classifyCookie = (name: string): CookieClassification | undefined => {
    const exact = exactNames.get(name);

    if (exact) {
        return result(exact, "exact");
    }

    const wildcard = wildcardPatterns.find(([pattern]) => name.startsWith(pattern));

    return wildcard ? result(wildcard[1], "prefix", wildcard[0]) : undefined;
};

export type { CookieCategory, CookieClassification, CookieMatch };
export { classifyCookie, COOKIE_DATABASE };
