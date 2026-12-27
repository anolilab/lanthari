/**
 * The section of a page: the part of a site it belongs to. A section is the first path segment together with the next one,
 * where numbers and slugs are folded into a placeholder, so `/blog/123-titel` and `/blog/456-anders` are one section
 * (`/blog/:id`) and `/produkte/schuhe/air-max-90` belongs to `/produkte/schuhe`. A page directly below the root
 * (`/impressum`, `/kontakt`) belongs to the root section `/`: single pages are not parts of a site.
 */

const NUMERIC = /^\d+$/;
const DIGIT = /\d/;
const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const LONG_HEX = /^[\da-f]{12,}$/i;
/** Three or more words joined by hyphens or underscores: a title turned into an address. */
const SLUG = /^[^_-]+(?:[_-][^_-]+){2,}$/;
const MAX_LITERAL_LENGTH = 30;
const SECTION_DEPTH = 2;
const ROOT = "/";

/**
 * The first segment names the section, so only an id is folded there; a long title is a name there, not a slug. After it, a
 * segment with a number in it (`123-titel`, `artikel-7`, `v2`) is an id, and a title turned into an address is a slug.
 */
const fold = (segment: string, isFirst: boolean): string => {
    if (NUMERIC.test(segment) || UUID.test(segment) || LONG_HEX.test(segment) || (!isFirst && DIGIT.test(segment))) {
        return ":id";
    }

    return !isFirst && (SLUG.test(segment) || segment.length > MAX_LITERAL_LENGTH) ? ":slug" : segment;
};

const decoded = (segment: string): string => {
    try {
        return decodeURIComponent(segment);
    } catch {
        return segment;
    }
};

/** The section of an address, or the root section for an address that is not a URL. */
const sectionOf = (url: string): string => {
    if (!URL.canParse(url)) {
        return ROOT;
    }

    const segments = new URL(url).pathname
        .split("/")
        .filter((segment) => segment !== "")
        .map((segment, index) => fold(decoded(segment).toLowerCase(), index === 0));

    return segments.length <= 1 ? ROOT : `/${segments.slice(0, SECTION_DEPTH).join("/")}`;
};

/** More sections than this (five) below one first segment are names of single pages (`/cities/berlin`, `/cities/amberg`), not kinds of page. */
const MAX_SIBLING_SECTIONS = 5;

/**
 * The section of every address of a site, with the sections that crowd one first segment folded into one: a first segment
 * with more than five sections below it (a city page for each city, an article with a one-word title) is one section,
 * `/cities/:slug`, so the sample takes a page of the kind and not one of each name. The test takes the section `sectionOf`
 * gave an address and gives the one that counts for this site.
 */
const foldCrowdedSections = (sections: Iterable<string>): ((section: string) => string) => {
    const byFirst = new Map<string, Set<string>>();

    for (const section of sections) {
        const first = section.split("/", 2)[1] ?? "";

        byFirst.set(first, (byFirst.get(first) ?? new Set<string>()).add(section));
    }

    const crowded = new Set([...byFirst].filter(([first, members]) => first !== "" && members.size > MAX_SIBLING_SECTIONS).map(([first]) => first));

    return (section) => {
        const first = section.split("/", 2)[1] ?? "";

        return crowded.has(first) ? `/${first}/:slug` : section;
    };
};

export { foldCrowdedSections, ROOT as ROOT_SECTION, sectionOf };
