import type { AcrossRow } from "../../lunora/findings";
import type { FindingStatus } from "../../lunora/lib/finding-status";

/** One finding as a person reads the list: a rule's observation, on every website it was made on. */
export interface FindingGroup {
    /** Some website has it as new in its latest check. */
    fresh: boolean;
    /** Names of the clients of those websites, sorted; empty when none has a client. */
    clients: string[];
    key: string;
    rows: AcrossRow[];
    severity: AcrossRow["severity"];
    /** How many different websites it was found on; a website can have it on several pages. */
    sites: number;
    /** The status all of its rows share, or undefined when they differ. */
    status: FindingStatus | undefined;
    title: string;
}

const ORDER = { high: 0, low: 2, medium: 1 } as const;

/**
 * The rows cut into findings, by rule. The groups come in the order their first row came in, so a list that is sorted
 * (new first, then by severity) stays sorted. A rule that rates itself differently on two websites shows the higher one.
 */
export const groupFindings = (rows: readonly AcrossRow[]): FindingGroup[] => {
    const byRule = new Map<string, AcrossRow[]>();

    for (const row of rows) {
        const members = byRule.get(row.ruleId);

        if (members === undefined) {
            byRule.set(row.ruleId, [row]);
        } else {
            members.push(row);
        }
    }

    return [...byRule].map(([key, members]) => {
        const first = members[0] as AcrossRow;
        const statuses = new Set(members.map((row) => row.status));

        return {
            clients: [...new Set(members.map((row) => row.clientName).filter((label): label is string => label !== null))].sort(),
            fresh: members.some((row) => row.fresh),
            key,
            rows: members,
            severity: members.reduce((best, row) => (ORDER[row.severity] < ORDER[best] ? row.severity : best), first.severity),
            sites: new Set(members.map((row) => row.siteId)).size,
            status: statuses.size === 1 ? first.status : undefined,
            title: first.title,
        };
    });
};
