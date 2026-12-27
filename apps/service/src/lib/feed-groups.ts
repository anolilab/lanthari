import type { FeedEntry } from "../../lunora/activity";

/** A run of entries that say the same thing: never empty, so the first one is always there to show and to link. */
export type FeedGroup = [FeedEntry, ...FeedEntry[]];

/** What makes two entries the same kind of entry; the meta that names one finding or one run is left out, as are the place and the time. */
const sameKind = (entry: FeedEntry): string =>
    JSON.stringify([entry.action, entry.actorId, Object.entries(entry.meta).filter(([key]) => key !== "anchor" && key !== "runId")]);

/**
 * The entries, newest first, with each run of neighbours that say the same thing (one person ignoring three findings) cut
 * into one group. A group keeps its entries newest first, so its first entry is the one to show and to link.
 */
export const mergeEntries = (entries: readonly FeedEntry[]): FeedGroup[] => {
    const groups: FeedGroup[] = [];

    for (const entry of entries) {
        const last = groups.at(-1);

        if (last !== undefined && sameKind(last[0]) === sameKind(entry)) {
            last.push(entry);
        } else {
            groups.push([entry]);
        }
    }

    return groups;
};

const startOfDay = (at: number): number => new Date(at).setHours(0, 0, 0, 0);

/** The calendar day of an entry in the viewer's zone, as "today", "yesterday" or the day's start in milliseconds. */
export const dayOf = (at: number, now: number): "today" | "yesterday" | number => {
    const day = startOfDay(at);
    const today = startOfDay(now);

    if (day === today) {
        return "today";
    }

    // Not `today - 24 h`: a day with a clock change is 23 or 25 hours long.
    return day === startOfDay(new Date(today).setDate(new Date(today).getDate() - 1)) ? "yesterday" : day;
};

export interface FeedDay {
    day: "today" | "yesterday" | number;
    groups: FeedGroup[];
}

/** The groups of `mergeEntries`, cut by the day of their entries; a run of the same thing does not reach across midnight. */
export const feedDays = (entries: readonly FeedEntry[], now: number): FeedDay[] => {
    const byDay = new Map<FeedDay["day"], FeedEntry[]>();

    for (const entry of entries) {
        const day = dayOf(entry.createdAt, now);

        byDay.set(day, [...(byDay.get(day) ?? []), entry]);
    }

    return [...byDay].map(([day, items]) => ({ day, groups: mergeEntries(items) }));
};
