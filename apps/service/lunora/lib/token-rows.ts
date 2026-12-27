/**
 * Reading and deleting the stored rows of personal tokens (better-auth's `apikey`, `member` and `user` tables) without a silent
 * cut-off. The adapter answers at most `limit` rows, so every read here pages until a short page, with a stable order. Deleting
 * while paging by offset would skip rows, so a delete reads every id first. A list of ids in a `where` is chunked: D1 allows
 * only 100 bound parameters in one statement.
 */
import { tokenOrganization } from "./token-metadata.js";

export const PAGE_SIZE = 500;
/** Well under D1's 100 bound parameters per statement, which also hold the other conditions. */
export const IN_CHUNK = 50;

interface Where {
    field: string;
    operator?: "in";
    value: string | string[];
}

/** The part of better-auth's adapter this file uses. */
export interface TokenAdapter {
    deleteMany: (input: { model: string; where: Where[] }) => Promise<unknown>;
    findMany: <T>(input: { limit?: number; model: string; offset?: number; sortBy?: { direction: "asc" | "desc"; field: string }; where?: Where[] }) => Promise<T[]>;
}

const chunks = <T>(items: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size));

/** Every row matching `where`, page by page in id order. */
export const readAll = async <T>(adapter: TokenAdapter, model: string, where: Where[]): Promise<T[]> => {
    const rows: T[] = [];

    for (let offset = 0; ; offset += PAGE_SIZE) {
        const page = await adapter.findMany<T>({ limit: PAGE_SIZE, model, offset, sortBy: { direction: "asc", field: "id" }, where });

        rows.push(...page);

        if (page.length < PAGE_SIZE) {
            return rows;
        }
    }
};

/** Every row whose `field` is one of `ids`, in chunks of `IN_CHUNK`. */
export const readWhereIn = async <T>(adapter: TokenAdapter, model: string, field: string, ids: readonly string[]): Promise<T[]> =>
    (await Promise.all(chunks(ids, IN_CHUNK).map(async (chunk) => readAll<T>(adapter, model, [{ field, operator: "in", value: chunk }])))).flat();

interface TokenRow {
    id: string;
    metadata?: unknown;
    referenceId: string;
}

/** Deletes every personal token a person made for one organisation, however many there are. Answers how many went. */
export const deleteMemberTokens = async (adapter: TokenAdapter, userId: string, organizationId: string): Promise<number> => {
    const rows = await readAll<TokenRow>(adapter, "apikey", [{ field: "referenceId", value: userId }]);
    const ids = rows.filter((row) => tokenOrganization(row) === organizationId).map((row) => row.id);

    await Promise.all(chunks(ids, IN_CHUNK).map(async (chunk) => adapter.deleteMany({ model: "apikey", where: [{ field: "id", operator: "in", value: chunk }] })));

    return ids.length;
};

/** Deletes the tokens (`deleteMemberTokens`) and tells `record` how many went, only when it is at least one: every join runs this. */
export const dropMemberTokens = async (adapter: TokenAdapter, userId: string, organizationId: string, record: (count: number) => Promise<void>): Promise<void> => {
    const count = await deleteMemberTokens(adapter, userId, organizationId);

    if (count > 0) {
        await record(count);
    }
};

/** The tokens of one organisation that belong to `userId`, or to any member when `all`, with each owner's name. */
export const readOrganizationTokens = async <T extends TokenRow>(
    adapter: TokenAdapter,
    userId: string,
    organizationId: string,
    all: boolean,
): Promise<(T & { ownerName: string })[]> => {
    const members = all ? await readAll<{ userId: string }>(adapter, "member", [{ field: "organizationId", value: organizationId }]) : [{ userId }];
    const ids = [...new Set(members.map((member) => member.userId))];
    const [rows, users] = await Promise.all([readWhereIn<T>(adapter, "apikey", "referenceId", ids), readWhereIn<{ id: string; name?: string | null }>(adapter, "user", "id", ids)]);
    const names = new Map(users.map((user) => [user.id, user.name ?? ""]));

    return rows.filter((row) => tokenOrganization(row) === organizationId).map((row) => ({ ...row, ownerName: names.get(row.referenceId) ?? "" }));
};
