import type { Basis } from "@/lib/site-check/types";

/**
 * The sources of a report, one row per address. A guidance document that eight findings cite at eight margin numbers
 * is one row with eight references, not eight rows with the same address. A source without an address stays a row of its own.
 */

interface SourceGroup {
    /** The kind of the first source, for a group of one. */
    kinds: Basis["kind"][];
    /** The newest date any of the group's sources was read. */
    readOn?: string | undefined;
    references: string[];
    url?: string | undefined;
}

const groupSources = (sources: ReadonlyArray<Basis>): SourceGroup[] => {
    const groups: SourceGroup[] = [];
    const byUrl = new Map<string, SourceGroup>();

    for (const source of sources) {
        const known = source.url === undefined ? undefined : byUrl.get(source.url);

        if (known) {
            known.references.push(source.reference);

            if (!known.kinds.includes(source.kind)) {
                known.kinds.push(source.kind);
            }

            if ((source.readOn ?? "") > (known.readOn ?? "")) {
                known.readOn = source.readOn;
            }
        } else {
            const group: SourceGroup = { kinds: [source.kind], readOn: source.readOn, references: [source.reference], url: source.url };

            groups.push(group);

            if (source.url !== undefined) {
                byUrl.set(source.url, group);
            }
        }
    }

    return groups;
};

export type { SourceGroup };
export { groupSources };
