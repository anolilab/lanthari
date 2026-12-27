import type { AttentionItem } from "~/lib/attention";
import type { SiteRow } from "~/lib/site-row";

/** A site as the overview lists it: its row, and what needs a person's attention there, if anything. */
export interface OverviewRow {
    attention?: AttentionItem;
    row: SiteRow;
}

/**
 * A block of the overview's list. Without clients there are two blocks, what needs attention and what is fine; with clients
 * there is one block per client (`client` is empty for the sites that have none), the ones with something to do first.
 */
export interface SiteGroup {
    /** The client's name; undefined for the blocks that are not a client's, and for the sites without one. */
    client: string | undefined;
    /** The client's id (what a `?client=` link carries). */
    clientKey?: string | undefined;
    kind: "attention" | "client" | "fine";
    rows: OverviewRow[];
    /** All sites of this client, not only the listed ones. */
    total: number;
}

const keyOf = (row: SiteRow): string => row.clientKey;

/**
 * What the overview lists: every site that needs attention, then the others in their stored order up to `limit` sites in all,
 * cut into blocks. The rows of a block keep that order, so what needs a person comes first inside a client too.
 */
export const groupSites = (rows: readonly SiteRow[], attention: readonly AttentionItem[], limit = 12): SiteGroup[] => {
    const needsAttention = new Set(attention.map((item) => item.action.siteId));
    const needing = attention.flatMap((item) => {
        const row = rows.find((entry) => entry.id === item.action.siteId);

        return row === undefined ? [] : [{ attention: item, row }];
    });
    const others = rows.filter((row) => !needsAttention.has(row.id)).map((row) => ({ row }));
    const listed: OverviewRow[] = [...needing, ...others].slice(0, Math.max(limit, needing.length));

    if (!rows.some((row) => row.client !== "")) {
        const withAttention = listed.filter((entry) => entry.attention !== undefined);
        const fine = listed.filter((entry) => entry.attention === undefined);

        return [
            ...(withAttention.length > 0 ? [{ client: undefined, kind: "attention" as const, rows: withAttention, total: withAttention.length }] : []),
            ...(fine.length > 0 ? [{ client: undefined, kind: "fine" as const, rows: fine, total: fine.length }] : []),
        ];
    }

    const byClient = new Map<string, OverviewRow[]>();

    for (const entry of listed) {
        const key = keyOf(entry.row);

        byClient.set(key, [...(byClient.get(key) ?? []), entry]);
    }

    return [...byClient].map(([key, entries]) => ({
        client: entries[0]?.row.client === "" ? undefined : entries[0]?.row.client,
        clientKey: key === "" ? undefined : key,
        kind: "client" as const,
        rows: entries,
        total: rows.filter((row) => keyOf(row) === key).length,
    }));
};
