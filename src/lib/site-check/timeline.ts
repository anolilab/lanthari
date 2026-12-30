import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Where a check's time goes: spans of named phases against a clock, counts and notes by name, and the process memory at the ends of the phases. The
 * engine makes one timeline per check and puts the check in it (`withTimeline`); the steps of the check record into the one they run in
 * (`measured`, `counted`, `noted`) and do nothing outside one, so a step needs no parameter for it and the results of a step never carry a time.
 * Consent, the accessibility scan and a second check run side by side, which is why the timeline is the context of an async call and no global.
 *
 * Only durations, counts, fixed codes and limits are recorded, never an address or a word of a page: a name is a phase, and a note's values are
 * numbers, flags and codes the code itself chooses.
 */

/** A phase from `startMs` to `endMs`, in milliseconds from the start of the timeline. */
interface Span {
    endMs: number;
    phase: string;
    startMs: number;
}

type NoteValue = boolean | number | string;

interface TimelineData {
    counts: Record<string, number>;
    /** The process memory (`rss`) when the timeline started, and the most seen at the end of a phase. The browsers' own processes are not counted. */
    memory: { maxRssBytes: number; startRssBytes: number };
    notes: Record<string, Record<string, NoteValue>>;
    spans: Span[];
    /** Milliseconds from the start of the timeline to the moment it was read. */
    totalMs: number;
}

interface Timeline {
    count: (name: string, by?: number) => void;
    /** Runs `work` and records its span, also when it throws. */
    measure: <T>(phase: string, work: () => Promise<T> | T) => Promise<T>;
    note: (name: string, fields: Record<string, NoteValue>) => void;
    read: () => TimelineData;
}

interface TimelineOptions {
    /** Defaults to `Date.now`, the clock the check's own budgets are counted on. */
    now?: () => number;
    /** Defaults to the memory of this process. */
    rss?: () => number;
}

const createTimeline = ({ now = Date.now, rss = process.memoryUsage.rss }: TimelineOptions = {}): Timeline => {
    const startedAt = now();
    const startRssBytes = rss();
    const data: TimelineData = { counts: {}, memory: { maxRssBytes: startRssBytes, startRssBytes }, notes: {}, spans: [], totalMs: 0 };

    return {
        count: (name, by = 1) => {
            data.counts[name] = (data.counts[name] ?? 0) + by;
        },
        measure: async (phase, work) => {
            const startMs = now() - startedAt;

            try {
                return await work();
            } finally {
                data.spans.push({ endMs: now() - startedAt, phase, startMs });
                data.memory.maxRssBytes = Math.max(data.memory.maxRssBytes, rss());
            }
        },
        note: (name, fields) => {
            data.notes[name] = { ...data.notes[name], ...fields };
        },
        read: () => structuredClone({ ...data, totalMs: now() - startedAt }),
    };
};

const active = new AsyncLocalStorage<Timeline>();

/** Runs `work` in `timeline`: every `measured`, `counted` and `noted` below it, across awaits and side by side, records into it. */
const withTimeline = async <T>(timeline: Timeline, work: () => Promise<T>): Promise<T> => active.run(timeline, work);

/** Runs `work`, and records its span when a timeline is in force. */
const measured = async <T>(phase: string, work: () => Promise<T> | T): Promise<T> => {
    const timeline = active.getStore();

    return timeline === undefined ? work() : timeline.measure(phase, work);
};

const counted = (name: string, by?: number): void => {
    active.getStore()?.count(name, by);
};

const noted = (name: string, fields: Record<string, NoteValue>): void => {
    active.getStore()?.note(name, fields);
};

export type { NoteValue, Span, Timeline, TimelineData };
export { counted, createTimeline, measured, noted, withTimeline };
