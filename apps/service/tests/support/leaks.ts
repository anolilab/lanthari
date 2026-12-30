import { vi } from "vitest";

import schema from "../../lunora/schema";

/** What a harness gives a test: enough to reach its `ctx` and its tables. */
interface Runner {
    run: <T>(work: (ctx: never) => Promise<T> | T) => Promise<T>;
}

const LEVELS = ["debug", "error", "event", "fatal", "info", "log", "trace", "warn"] as const;

/**
 * Makes every `ctx.log` call of the harness land in `sink`, as `<level> <JSON of the arguments>`. The harness gives every function the same no-op logger object,
 * so one spy on it sees the calls of every procedure that runs afterwards; `vi.restoreAllMocks()` takes it off again.
 */
export const recordLogs = async (t: Runner, sink: string[]): Promise<void> => {
    const log = (await t.run(((ctx: { log: unknown }) => ctx.log) as never)) as Record<string, (...parts: unknown[]) => unknown>;

    for (const level of LEVELS) {
        vi.spyOn(log, level).mockImplementation((...parts: unknown[]) => {
            sink.push(`${level} ${JSON.stringify(parts)}`);
        });
    }
};

/** Every table the schema has, whichever shard holds it. */
export const TABLES = Object.keys((schema as unknown as { tables: Record<string, unknown> }).tables);

/** Every row of every table of the schema as JSON text, by table. A table the harness cannot read on this shard is `unreadable`, not skipped silently. */
export const allRows = async (t: Runner): Promise<Record<string, string>> =>
    Object.fromEntries(
        await Promise.all(
            TABLES.map(async (table) => {
                try {
                    return [`table:${table}`, JSON.stringify(await t.run(((ctx: { db: { query: (name: string) => { collect: () => Promise<unknown[]> } } }) => ctx.db.query(table).collect()) as never))] as const;
                } catch {
                    return [`table:${table}`, "unreadable"] as const;
                }
            }),
        ),
    );
