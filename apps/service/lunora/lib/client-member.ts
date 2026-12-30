import { CLIENT_ROLE } from "./permissions.js";
import { normalizeEmail } from "./referral.js";

/**
 * The role a person holds in an organisation, read from better-auth's member record: its tables are not Lunora tables, so a shard
 * cannot see them and an action reads them. `null` when the person is no member of that organisation, which is also what a user
 * of another organisation is. The auth module and the Worker bindings are imported where they are used, because neither exists in
 * the unit tests.
 */
export const memberRoleOf = async (organizationId: string, userId: string): Promise<string | null> => {
    const [{ env }, { getAuth }] = await Promise.all([import("cloudflare:workers"), import("../auth/index.js")]);
    const { adapter } = await getAuth(env as never).$context;
    const row = await adapter.findOne<{ role: string }>({
        model: "member",
        where: [
            { field: "organizationId", value: organizationId },
            { field: "userId", value: userId },
        ],
    });

    return row?.role ?? null;
};

/**
 * The addresses of those of `userIds` who are members of the organisation with exactly the client role, lowercase and without
 * duplicates. A person who left, or who holds another role, is left out without a word.
 */
export const clientEmails = async (organizationId: string, userIds: readonly string[]): Promise<string[]> => {
    if (userIds.length === 0) {
        return [];
    }

    const [{ env }, { getAuth }] = await Promise.all([import("cloudflare:workers"), import("../auth/index.js")]);
    const { adapter } = await getAuth(env as never).$context;
    const members = await adapter.findMany<{ role: string; userId: string }>({
        model: "member",
        where: [
            { field: "organizationId", value: organizationId },
            { field: "userId", operator: "in", value: [...userIds] },
        ],
    });
    const ids = members.filter((member) => member.role.trim() === CLIENT_ROLE).map((member) => member.userId);

    if (ids.length === 0) {
        return [];
    }

    const users = await adapter.findMany<{ email?: string | null }>({ model: "user", where: [{ field: "id", operator: "in", value: ids }] });

    return [...new Set(users.flatMap((user) => normalizeEmail(user.email) ?? []))];
};

/** The person who holds an address, or `null`: the signed link of a mail names an address, and the opt-out is kept by person. */
export const userIdOfEmail = async (email: string): Promise<string | null> => {
    const [{ env }, { getAuth }] = await Promise.all([import("cloudflare:workers"), import("../auth/index.js")]);
    const { adapter } = await getAuth(env as never).$context;
    const user = await adapter.findOne<{ id: string }>({ model: "user", where: [{ field: "email", value: email.trim().toLowerCase() }] });

    return user?.id ?? null;
};
