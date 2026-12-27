import type { MailLocale } from "./mail-locale.js";
import { storedLocale } from "./mail-locale.js";
import { isOwnerOrAdmin } from "./past-due-notice.js";
import { normalizeEmail } from "./referral.js";
import type { TokenAdapter } from "./token-rows.js";
import { readAll, readWhereIn } from "./token-rows.js";

/**
 * The addresses of every member of an organisation, lowercase, read through better-auth's adapter: its tables are not Lunora
 * tables, so a mutation cannot see them, and a caller reads them in an action and hands them to the mutation that compares.
 * The auth module and the Worker bindings are imported where they are used, because neither exists in the unit tests.
 */
export const memberEmails = async (organizationId: string): Promise<string[]> => {
    const [{ env }, { getAuth }] = await Promise.all([import("cloudflare:workers"), import("../auth/index.js")]);
    const { adapter } = await getAuth(env as never).$context;
    const members = await readAll<{ userId: string }>(adapter as unknown as TokenAdapter, "member", [{ field: "organizationId", value: organizationId }]);
    const users = await readWhereIn<{ email?: string | null }>(adapter as unknown as TokenAdapter, "user", "id", [...new Set(members.map((member) => member.userId))]);

    return [...new Set(users.flatMap((user) => normalizeEmail(user.email) ?? []))];
};

/**
 * An organisation's name and the addresses of its owners and admins, read from better-auth's tables (not Lunora tables, so
 * `ctx.db` cannot see them; the auth instance's adapter can, from a webhook or a queue as well, over the same D1 binding).
 * `locales` holds the language each person stored on their account, by address; a person who never chose one has no entry, and the mail then
 * says what it said before the language was kept: both languages, or the language of the organisation.
 */
export const ownersAndAdmins = async (organizationId: string): Promise<{ emails: string[]; locales: Record<string, MailLocale>; name: string }> => {
    const [{ env }, { getAuth }] = await Promise.all([import("cloudflare:workers"), import("../auth/index.js")]);
    const { adapter } = await getAuth(env as never).$context;
    // Every member, page by page: the adapter answers 100 rows when no limit is given, and an owner past them would get no mail.
    const [members, organization] = await Promise.all([
        readAll<{ role: string; userId: string }>(adapter as unknown as TokenAdapter, "member", [{ field: "organizationId", value: organizationId }]),
        adapter.findOne<{ name: string }>({ model: "organization", where: [{ field: "id", value: organizationId }] }),
    ]);
    const ids = [...new Set(members.filter((member) => isOwnerOrAdmin(member.role)).map((member) => member.userId))];
    const users = await readWhereIn<{ email: string; locale?: unknown }>(adapter as unknown as TokenAdapter, "user", "id", ids);
    const locales: Record<string, MailLocale> = {};

    for (const user of users) {
        const locale = storedLocale(user.locale);

        if (locale !== undefined) {
            locales[user.email] = locale;
        }
    }

    return { emails: [...new Set(users.map((user) => user.email))], locales, name: organization?.name ?? "Ihre Organisation" };
};
