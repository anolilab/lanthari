import { describe, expect, it, vi } from "vitest";

import { memberEmails, ownersAndAdmins } from "../../lunora/lib/org-emails";

/**
 * Who is mailed in an organisation with many members (clients are members too). better-auth's adapter answers 100 rows when no
 * limit is given, and D1 binds at most 100 parameters in one statement: neither may cut the recipients.
 */

interface Where {
    field: string;
    operator?: string;
    value: unknown;
}

const log = vi.hoisted(() => ({ users: [] as number[] }));

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("../../lunora/auth/index", () => {
    const members = Array.from({ length: 130 }, (_, index) => ({ id: `m${index + 1}`, organizationId: "org_1", role: index + 1 === 120 ? "owner" : "client", userId: `u${index + 1}` }));
    const users = members.map((member) => ({ email: `${member.userId}@Mail.example`, id: member.userId, ...(member.userId === "u120" ? { locale: "en" } : member.userId === "u121" ? { locale: "fr" } : {}) }));
    const tables: Record<string, Record<string, unknown>[]> = { member: members, organization: [{ id: "org_1", name: "Agentur" }], user: users };

    return {
        getAuth: () => ({
            $context: Promise.resolve({
                adapter: {
                    findMany: async (query: { limit?: number; model: string; offset?: number; where?: Where[] }) => {
                        const ids = query.where?.find((clause) => clause.operator === "in")?.value as unknown[] | undefined;

                        if (ids !== undefined) {
                            log.users.push(ids.length);
                        }

                        const rows = (tables[query.model] ?? []).filter((row) => (query.where ?? []).every((clause) => (clause.operator === "in" ? (clause.value as unknown[]).includes(row[clause.field]) : row[clause.field] === clause.value)));

                        return rows.slice(query.offset ?? 0, (query.offset ?? 0) + (query.limit ?? 100));
                    },
                    findOne: async (query: { model: string; where: Where[] }) => (tables[query.model] ?? []).find((row) => query.where.every((clause) => row[clause.field] === clause.value)) ?? null,
                },
            }),
        }),
    };
});

describe("the recipients of an organisation with 130 members", () => {
    it("mails the owner who is member 120, past better-auth's default of 100 rows", async () => {
        log.users.length = 0;

        expect(await ownersAndAdmins("org_1")).toEqual({ emails: ["u120@Mail.example"], locales: { "u120@Mail.example": "en" }, name: "Agentur" });
    });

    it("reads every member's address, in chunks of at most 50 ids", async () => {
        log.users.length = 0;

        const emails = await memberEmails("org_1");

        expect(emails).toHaveLength(130);
        expect(emails).toContain("u120@mail.example");
        expect(Math.max(...log.users)).toBeLessThanOrEqual(50);
    });
});
