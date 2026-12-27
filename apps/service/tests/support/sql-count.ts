import { DatabaseSync } from "node:sqlite";

/**
 * Counts the statements the in-memory test database runs: a `read` is a SELECT (and the rows it returns), a `write` is an INSERT,
 * UPDATE or DELETE (and the rows it changes, as far as the statement reports them). The harness keeps its data in `node:sqlite`, so
 * wrapping the statements sees every query and write a function makes, whatever it goes through.
 */
export interface SqlCount {
    reads: number;
    rowsRead: number;
    rowsWritten: number;
    writes: number;
}

type Fn = (...args: unknown[]) => unknown;

const probe = new DatabaseSync(":memory:");
const statementPrototype = Object.getPrototypeOf(probe.prepare("select 1")) as Record<string, Fn>;
const databasePrototype = DatabaseSync.prototype as unknown as Record<string, Fn>;

probe.close();

const WRITE = /^\s*(?:insert|update|delete|replace)/i;
const READ = /^\s*(?:select|with)/i;

/** Runs `work` and returns what it cost in statements. Not re-entrant. */
export const countSql = async (work: () => Promise<void>): Promise<SqlCount> => {
    const count: SqlCount = { reads: 0, rowsRead: 0, rowsWritten: 0, writes: 0 };
    const sqlOf = new WeakMap<object, string>();
    const prepare = databasePrototype["prepare"] as Fn;
    const originals: Record<"all" | "get" | "run", Fn> = { all: statementPrototype["all"] as Fn, get: statementPrototype["get"] as Fn, run: statementPrototype["run"] as Fn };
    const tally = (statement: object, rows: number): void => {
        const sql = sqlOf.get(statement) ?? "";

        if (WRITE.test(sql)) {
            count.writes += 1;
            count.rowsWritten += rows;
        } else if (READ.test(sql)) {
            count.reads += 1;
            count.rowsRead += rows;
        }
    };

    databasePrototype["prepare"] = function wrappedPrepare(this: unknown, sql: unknown, ...rest: unknown[]) {
        const statement = prepare.call(this, sql, ...rest) as object;

        sqlOf.set(statement, String(sql));

        return statement;
    };
    statementPrototype["all"] = function wrappedAll(this: object, ...args: unknown[]) {
        const rows = originals.all.apply(this, args) as unknown[];

        tally(this, rows.length);

        return rows;
    };
    statementPrototype["get"] = function wrappedGet(this: object, ...args: unknown[]) {
        const row = originals.get.apply(this, args);

        tally(this, row === undefined ? 0 : 1);

        return row;
    };
    statementPrototype["run"] = function wrappedRun(this: object, ...args: unknown[]) {
        const result = originals.run.apply(this, args) as { changes?: number | bigint };

        tally(this, Number(result.changes ?? 0));

        return result;
    };

    try {
        await work();
    } finally {
        databasePrototype["prepare"] = prepare;
        statementPrototype["all"] = originals.all;
        statementPrototype["get"] = originals.get;
        statementPrototype["run"] = originals.run;
    }

    return count;
};
