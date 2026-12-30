import { afterEach, describe, expect, it, vi } from "vitest";

import * as ops from "../../lunora/ops";

const workerEnv = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));

vi.mock("cloudflare:workers", () => ({
    get env() {
        return workerEnv.current;
    },
}));

const backupKey = (at: number): string => {
    const iso = new Date(at).toISOString();

    return `backups/lunora-backup-${iso.replaceAll(":", "-").replace(".", "-")}.ndjson`;
};

const invoke = async (): Promise<{ ageMs: number | null; newestAt: number | null }> =>
    (ops.checkBackupFreshness as unknown as { handler: (ctx: unknown, args: unknown) => Promise<{ ageMs: number | null; newestAt: number | null }> }).handler({}, {});

afterEach(() => {
    workerEnv.current = {};
    vi.restoreAllMocks();
});

const run = async (objects: string[], options: { pageSize?: number } = {}) => {
    const logged: unknown[][] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
        logged.push(args);
    });
    const pageSize = options.pageSize ?? Math.max(1, objects.length);
    const list = vi.fn(async ({ cursor }: { cursor?: string } = {}) => {
        const offset = Number(cursor ?? 0);
        const page = objects.slice(offset, offset + pageSize).map((key) => ({ key }));
        const next = offset + page.length < objects.length ? String(offset + page.length) : undefined;

        return { ...(next === undefined ? {} : { cursor: next }), objects: page, truncated: next !== undefined };
    });

    workerEnv.current = { BACKUP_BUCKET: { list } };

    const result = await invoke();

    spy.mockRestore();

    return { events: logged.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>), list, result };
};

describe("the nightly backup freshness check", () => {
    it("is quiet when the latest snapshot is fresh", async () => {
        const { events, result } = await run([backupKey(Date.now() - 2 * 3_600_000)]);

        expect(events).toEqual([]);
        expect(result.newestAt).toBeTypeOf("number");
    });

    it("reports a stale snapshot with its age, reads every page of the bucket, and reports a missing one on an empty bucket", async () => {
        const newest = backupKey(Date.now() - 2 * 3_600_000);
        const fresh = await run([newest, backupKey(Date.now() - 48 * 3_600_000)], { pageSize: 1 });

        expect(fresh.list).toHaveBeenCalledTimes(2);
        expect(fresh.events).toEqual([]);

        const staleOnly = await run([backupKey(Date.now() - 48 * 3_600_000)]);

        expect(staleOnly.events).toEqual([expect.objectContaining({ event: "backup.stale" })]);

        const missing = await run([]);

        expect(missing.events).toEqual([expect.objectContaining({ event: "backup.missing" })]);
    });

    it("reports a deployment without the bucket binding as not configured", async () => {
        workerEnv.current = {};
        const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);

        await invoke();

        expect(spy.mock.calls.flat().join(" ")).toContain("backup.not_configured");
        spy.mockRestore();
    });
});
