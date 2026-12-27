import { lunoraTest } from "@lunora/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { action } from "#lunora/_generated/server.js";
import schema from "../../lunora/schema";
import * as sessionCleanup from "../../lunora/session-cleanup";

/**
 * Sessions that expired more than a week ago are deleted every night: their rows hold the address and the browser of the sign-in. The
 * adapter is a stand-in for better-auth's over D1 that keeps the rows in memory and answers the two calls the job makes.
 */

interface Session {
    expiresAt: Date;
    id: string;
    ipAddress: string;
    userAgent: string;
}

const store = vi.hoisted(() => ({ sessions: [] as Session[] }));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("../../lunora/auth/index", () => ({
    getAuth: () => ({
        $context: Promise.resolve({
            adapter: {
                deleteMany: async ({ where }: { where: { field: string; operator: string; value: string[] }[] }) => {
                    const ids = new Set(where[0]?.value);

                    store.sessions = store.sessions.filter((session) => !ids.has(session.id));
                },
                findMany: async ({ limit, model, where }: { limit: number; model: string; where: { field: string; operator: string; value: Date }[] }) => {
                    expect(model).toBe("session");
                    expect(where).toHaveLength(1);
                    expect(where[0]).toMatchObject({ field: "expiresAt", operator: "lt" });

                    return store.sessions.filter((session) => session.expiresAt < (where[0]?.value as Date)).slice(0, limit);
                },
            },
        }),
    }),
}));

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 19, 3);

let current: ReturnType<typeof harness> | undefined;

/** A public door onto `session_cleanup.purge`, because the harness only enters an internal action through another function. */
const callPurge = action.action(async ({ ctx }): Promise<{ deleted: number }> => ctx.runAction(sessionCleanup.purge, {}));

const harness = () => lunoraTest(schema, { functions: { "session_cleanup:purge": sessionCleanup.purge }, shardKey: "__root__" });

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    store.sessions = [];
});

afterEach(() => {
    current?.close();
    current = undefined;
    vi.useRealTimers();
});

const session = (id: string, endedDaysAgo: number): Session => ({ expiresAt: new Date(NOW - endedDaysAgo * DAY), id, ipAddress: "203.0.113.7", userAgent: "Mozilla/5.0" });

const purge = async (t: ReturnType<typeof harness>): Promise<number> => (await t.action(callPurge, {})).deleted;

describe("the nightly purge of expired sessions", () => {
    it("deletes the sessions that expired more than 7 days ago and keeps the rest", async () => {
        const t = (current = harness());

        store.sessions = [session("old", 8), session("older", 90), session("recent", 6), session("live", -5)];

        expect(await purge(t)).toBe(2);
        expect(store.sessions.map((entry) => entry.id)).toEqual(["recent", "live"]);
    });

    it("does nothing when no session is that old", async () => {
        const t = (current = harness());

        store.sessions = [session("a", 1), session("b", -1)];

        expect(await purge(t)).toBe(0);
        expect(store.sessions).toHaveLength(2);
        expect(t.scheduler.list()).toHaveLength(0);
    });

    it("works through a backlog in batches and schedules the rest when a run's rounds are used up", async () => {
        const t = (current = harness());

        store.sessions = Array.from({ length: 1_001 }, (_, index) => session(`s${String(index)}`, 30));
        store.sessions.push(session("live", -1));

        // 20 rounds of 50.
        expect(await purge(t)).toBe(1_000);
        expect(store.sessions).toHaveLength(2);
        expect(t.scheduler.list().map((job) => job.functionPath)).toEqual(["session_cleanup:purge"]);

        expect(await purge(t)).toBe(1);
        expect(store.sessions.map((entry) => entry.id)).toEqual(["live"]);
    });
});
