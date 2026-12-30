import { describe, expect, it, vi } from "vitest";

import type { TokenAdapter } from "../../lunora/lib/token-rows";
import { deleteMemberTokens, dropMemberTokens, IN_CHUNK, PAGE_SIZE, readOrganizationTokens } from "../../lunora/lib/token-rows";

/**
 * The adapter answers at most `limit` rows, so a read of 500 stopped silently at row 500. These tests use an adapter that behaves like
 * better-auth's over D1: it honours `limit`, `offset` and `sortBy`, and refuses a statement with more than 100 bound parameters.
 */

type Row = Record<string, unknown> & { id: string };
type Where = { field: string; operator?: "in"; value: string | string[] };

const D1_PARAMETERS = 100;

const fake = (tables: Record<string, Row[]>): TokenAdapter & { tables: Record<string, Row[]> } => {
    const matches = (row: Row, where: Where[] = []): boolean =>
        where.every((condition) => {
            const cell = row[condition.field];

            return condition.operator === "in" ? (condition.value as string[]).includes(cell as string) : cell === condition.value;
        });
    const bound = (where: Where[] = []): number => where.reduce((sum, condition) => sum + (Array.isArray(condition.value) ? condition.value.length : 1), 0);

    return {
        tables,
        deleteMany: async ({ model, where }) => {
            expect(bound(where)).toBeLessThanOrEqual(D1_PARAMETERS);
            tables[model] = (tables[model] ?? []).filter((row) => !matches(row, where));
        },
        findMany: async <T>({ limit = 100, model, offset = 0, sortBy, where }: Parameters<TokenAdapter["findMany"]>[0]) => {
            expect(bound(where)).toBeLessThanOrEqual(D1_PARAMETERS);

            const rows = (tables[model] ?? []).filter((row) => matches(row, where));

            if (sortBy) {
                rows.sort((a, b) => (a[sortBy.field] as string).localeCompare(b[sortBy.field] as string) * (sortBy.direction === "asc" ? 1 : -1));
            }

            return rows.slice(offset, offset + limit) as unknown as T[];
        },
    };
};

const pad = (n: number): string => String(n).padStart(6, "0");
const token = (n: number, referenceId: string, organizationId: string): Row => ({ id: `key-${pad(n)}`, metadata: JSON.stringify({ organizationId }), referenceId });

describe("deleteMemberTokens", () => {
    it("deletes every token of the person for that organisation past the first page, and no one else's", async () => {
        const total = PAGE_SIZE + 3;
        const adapter = fake({
            apikey: [
                ...Array.from({ length: total }, (_, index) => token(index, "user-1", "org-a")),
                token(1000, "user-1", "org-b"),
                token(1001, "user-2", "org-a"),
                { id: "key-no-metadata", referenceId: "user-1" },
            ],
        });

        await expect(deleteMemberTokens(adapter, "user-1", "org-a")).resolves.toBe(total);
        expect(adapter.tables["apikey"]?.map((row) => row.id).sort()).toStrictEqual(["key-001000", "key-001001", "key-no-metadata"]);
    });

    it("deletes exactly one full page, and nothing when there is none", async () => {
        const adapter = fake({ apikey: Array.from({ length: PAGE_SIZE }, (_, index) => token(index, "user-1", "org-a")) });

        await expect(deleteMemberTokens(adapter, "user-1", "org-a")).resolves.toBe(PAGE_SIZE);
        await expect(deleteMemberTokens(adapter, "user-1", "org-a")).resolves.toBe(0);
        expect(adapter.tables["apikey"]).toHaveLength(0);
    });

    it("answers 0 and touches nothing when the person has no token here", async () => {
        const adapter = fake({ apikey: [token(1, "user-1", "org-b")] });

        await expect(deleteMemberTokens(adapter, "user-1", "org-a")).resolves.toBe(0);
        expect(adapter.tables["apikey"]).toHaveLength(1);
    });
});

describe("readOrganizationTokens", () => {
    it("lists the tokens of every member past 500 members, in chunks the database accepts", async () => {
        const members = PAGE_SIZE + IN_CHUNK + 7;
        const adapter = fake({
            apikey: Array.from({ length: members }, (_, index) => token(index, `user-${pad(index)}`, "org-a")),
            member: Array.from({ length: members }, (_, index) => ({ id: `member-${pad(index)}`, organizationId: "org-a", userId: `user-${pad(index)}` })),
            user: Array.from({ length: members }, (_, index) => ({ id: `user-${pad(index)}`, name: `Name ${String(index)}` })),
        });
        const rows = await readOrganizationTokens(adapter, "user-000000", "org-a", true);

        expect(rows).toHaveLength(members);
        expect(rows.find((row) => row.referenceId === `user-${pad(members - 1)}`)?.ownerName).toBe(`Name ${String(members - 1)}`);
    });

    it("lists more than 500 tokens of one person", async () => {
        const total = PAGE_SIZE + 5;
        const adapter = fake({
            apikey: Array.from({ length: total }, (_, index) => token(index, "user-1", "org-a")),
            user: [{ id: "user-1", name: "Eins" }],
        });

        expect(await readOrganizationTokens(adapter, "user-1", "org-a", false)).toHaveLength(total);
    });

    it("leaves out another organisation's tokens", async () => {
        const adapter = fake({ apikey: [token(1, "user-1", "org-a"), token(2, "user-1", "org-b")], user: [{ id: "user-1", name: "Eins" }] });

        expect((await readOrganizationTokens(adapter, "user-1", "org-a", false)).map((row) => row.id)).toStrictEqual(["key-000001"]);
    });
});

describe("dropMemberTokens", () => {
    it("tells the feed how many tokens went, once, even past the first page", async () => {
        const adapter = fake({ apikey: Array.from({ length: PAGE_SIZE + 1 }, (_, index) => token(index, "user-1", "org-a")) });
        const record = vi.fn(async () => undefined);

        await dropMemberTokens(adapter, "user-1", "org-a", record);

        expect(record).toHaveBeenCalledExactlyOnceWith(PAGE_SIZE + 1);
    });

    it("says nothing when no token was deleted: a join or a promotion would fill the feed", async () => {
        const record = vi.fn(async () => undefined);

        await dropMemberTokens(fake({ apikey: [token(1, "user-1", "org-b")] }), "user-1", "org-a", record);
        await dropMemberTokens(fake({}), "user-1", "org-a", record);

        expect(record).not.toHaveBeenCalled();
    });
});
