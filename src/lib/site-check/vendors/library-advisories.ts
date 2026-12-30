import advisoryData from "@/lib/site-check/data/library-advisories.generated.json" with { type: "json" };
import { PAGE_LIBRARIES } from "@/lib/site-check/data/page-libraries";

/**
 * Looks up which published vulnerabilities name a version of a front-end library, in an extract of the GitHub Advisory Database as OSV.dev
 * serves it (see `data/NOTICE-library-advisories.md`). An entry says that the release has the flaw. It does not say that a site is exposed:
 * that depends on how it uses the library.
 */

type Version = readonly number[];

/** The versions from `from` on, up to `through` or before `before`, or all later ones when the database names no end. */
interface AdvisoryRange {
    before?: string;
    from: string;
    through?: string;
}

interface LibraryAdvisory {
    /** The first fixed version of the line the asked version is in. Missing when the database names none. */
    fixedIn?: string | undefined;
    /** The CVE number, or GitHub's own when there is none. */
    id: string;
}

const PACKAGES: Readonly<Record<string, readonly { id: string; ranges: readonly AdvisoryRange[] }[]>> = advisoryData.packages;

/** Where the extracted data comes from: the one place the finding takes the name, licence and read date from. */
const ADVISORY_DATABASE = { licence: "CC BY 4.0", name: "GitHub Advisory Database", readOn: advisoryData.retrievedOn } as const;

/** The numbers of a version. A pre-release counts as its release: the page's version is read without the suffix as well. */
const readVersion = (text: string): Version => (/^\d+(?:\.\d+)*/.exec(text)?.[0] ?? "").split(".").map(Number);

const compareVersions = (version: Version, other: Version): number => {
    const length = Math.max(version.length, other.length);

    for (let index = 0; index < length; index += 1) {
        const difference = (version[index] ?? 0) - (other[index] ?? 0);

        if (difference !== 0) {
            return difference;
        }
    }

    return 0;
};

/** Whether `version` is past the last affected one. A release comes after its own pre-releases: 15.0.0 is past `15.0.0-canary.205`. */
const isPast = (version: Version, through: string): boolean => {
    const difference = compareVersions(version, readVersion(through));

    return through.includes("-") ? difference >= 0 : difference > 0;
};

const isInRange = (version: Version, { before, from, through }: AdvisoryRange): boolean =>
    compareVersions(version, readVersion(from)) >= 0 &&
    (before === undefined || compareVersions(version, readVersion(before)) < 0) &&
    (through === undefined || !isPast(version, through));

/** The advisories that name `version` of the library, by its name in `data/page-libraries.ts`, in the order of the extract. */
const advisoriesOf = (library: string, version: string): LibraryAdvisory[] => {
    const npm = PAGE_LIBRARIES.find((entry) => entry.name === library)?.npm;
    const asked = readVersion(version);

    return (npm === undefined ? [] : (PACKAGES[npm] ?? [])).flatMap((advisory) => {
        const range = advisory.ranges.find((entry) => isInRange(asked, entry));

        return range === undefined ? [] : [{ fixedIn: range.before, id: advisory.id }];
    });
};

/**
 * The first version after `version` that no advisory names, by going from one fix to the next: a later line can have the same flaw again, so the
 * highest fix of the version's own line is not enough. Undefined when the database names no fix on the way.
 */
const cleanVersionAfter = (library: string, version: string): string | undefined => {
    let candidate = version;

    for (let advisories = advisoriesOf(library, candidate); advisories.length > 0; advisories = advisoriesOf(library, candidate)) {
        const fixes = advisories.flatMap(({ fixedIn }) => (fixedIn === undefined ? [] : [readVersion(fixedIn)]));

        if (fixes.length < advisories.length) {
            return undefined;
        }

        candidate = fixes.reduce((a, b) => (compareVersions(a, b) < 0 ? b : a)).join(".");
    }

    return candidate;
};

export type { LibraryAdvisory, Version };
export { advisoriesOf, ADVISORY_DATABASE, cleanVersionAfter, compareVersions, readVersion };
