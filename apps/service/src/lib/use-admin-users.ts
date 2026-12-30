import { useLingui } from "@lingui/react/macro";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import type { AdminUserRow } from "../../lunora/saas-ui/core";
import { authClient } from "../auth-client";
import type { AdminFailure } from "./admin";
import { adminErrorMessage, isRefusal } from "./admin";

/** Users per page. */
export const USERS_PAGE = 25;

/** How many matches each search is asked for. Better-auth searches one field at a time, and the server is case-sensitive, so a search reads several. */
const SEARCH_CAP = 100;

interface UsersState {
    /** A search found more than it loaded: the list is the newest `SEARCH_CAP` per query. */
    capped: boolean;
    error?: string;
    /** The page on screen, from 0. */
    page: number;
    status: "busy" | "error" | "idle";
    /** The term the rows on screen answer, `""` when none. */
    term: string;
    /** Matches on the server without a search; the loaded matches with one. */
    total?: number;
    users?: ReadonlyArray<AdminUserRow>;
}

interface Listed {
    data?: { total?: number | undefined; users: ReadonlyArray<AdminUserRow> } | null | undefined;
    error?: AdminFailure | null | undefined;
}

const createdTime = (user: AdminUserRow): number => (user.createdAt === undefined ? 0 : new Date(user.createdAt).getTime());

/** The newest first, each person once: the e-mail and the name search can find the same one. */
const mergeMatches = (...lists: ReadonlyArray<ReadonlyArray<AdminUserRow>>): ReadonlyArray<AdminUserRow> => {
    const byId = new Map(lists.flat().map((user) => [user.id, user]));

    return [...byId.values()].toSorted((a, b) => createdTime(b) - createdTime(a));
};

/**
 * The spellings a name is searched under. The server compares case-sensitively, so "anna" would never find "Anna Beispiel":
 * the term as typed, in lower case, with each word capitalised, and in upper case.
 */
const nameVariants = (term: string): ReadonlyArray<string> => [
    ...new Set([term, term.toLowerCase(), term.toLowerCase().replaceAll(/(^|\s)\p{L}/gu, (match) => match.toUpperCase()), term.toUpperCase()]),
];

const list = async (query: { limit: number; offset: number; searchField?: "email" | "name"; searchValue?: string }): Promise<Listed> => {
    try {
        const { data, error } = await authClient.admin.listUsers({
            query: {
                limit: query.limit,
                offset: query.offset,
                sortBy: "createdAt",
                sortDirection: "desc",
                ...(query.searchField === undefined ? {} : { searchField: query.searchField, searchOperator: "contains", searchValue: query.searchValue ?? "" }),
            },
        });

        return {
            data: data === null ? null : { total: "total" in data ? data.total : undefined, users: data.users },
            error,
        };
    } catch {
        // better-auth answers its own failures in `error`; a rejection is the network.
        return { error: {} };
    }
};

/**
 * The platform admin's user list: better-auth's `admin` client, paged 25 at a time. Without a search the server pages. With
 * one, the e-mail and the name are searched separately (better-auth takes one field), the matches merged newest first and
 * paged here.
 *
 * What the kit's controller guaranteed stays: an answer for a search that has since changed is dropped, one write runs at a
 * time, nothing is optimistic, and a suspension or its lifting is followed by a re-read before the row is shown again.
 * Impersonation ends in a full page load, because the session now belongs to someone else.
 */
export const useAdminUsers = ({ onRefused, search }: { onRefused: () => void; search: string }) => {
    const { i18n } = useLingui();
    const [state, setState] = useState<UsersState>({ capped: false, page: 0, status: "busy", term: "" });
    const ticket = useRef(0);
    const writing = useRef(false);
    const matches = useRef<{ capped: boolean; rows: ReadonlyArray<AdminUserRow>; term: string }>(undefined);
    /** The page and term last asked for: what a re-read after a write has to show, whatever render opened the dialog. */
    const asked = useRef({ page: 0, term: "" });

    const fail = (failure: AdminFailure | null | undefined): void => {
        if (isRefusal(failure)) {
            onRefused();
        }

        setState((previous) => ({ ...previous, error: adminErrorMessage(failure, i18n), status: "error" }));
    };

    const show = (page: number, term: string): void => {
        const found = matches.current;

        if (found === undefined || found.term !== term) {
            return;
        }

        // A page emptied since it was counted (people removed) shows the last one that still has rows.
        const last = Math.max(0, Math.ceil(found.rows.length / USERS_PAGE) - 1);
        const shown = Math.min(page, last);

        asked.current = { page: shown, term };
        setState({ capped: found.capped, page: shown, status: "idle", term, total: found.rows.length, users: found.rows.slice(shown * USERS_PAGE, (shown + 1) * USERS_PAGE) });
    };

    /**
     * Read `page` for `term`. `fresh` rereads a search instead of paging through the matches already loaded. Answers whether
     * it showed the rows, failed, or was overtaken by a newer read (whose rows then stand).
     */
    const load = async (page: number, term: string, fresh = false): Promise<"failed" | "overtaken" | "shown"> => {
        ticket.current += 1;

        const mine = ticket.current;

        asked.current = { page, term };

        setState((previous) => ({ ...previous, error: undefined, status: "busy" }));

        if (term === "") {
            const result = await list({ limit: USERS_PAGE, offset: page * USERS_PAGE });

            if (mine !== ticket.current) {
                return "overtaken";
            }

            if (result.error || !result.data) {
                fail(result.error);

                return "failed";
            }

            // A page emptied since it was counted (people removed) goes back to the one before.
            if (result.data.users.length === 0 && page > 0) {
                return load(page - 1, term);
            }

            setState({ capped: false, page, status: "idle", term, total: result.data.total, users: result.data.users });

            return "shown";
        }

        if (!fresh && matches.current?.term === term) {
            show(page, term);

            return "shown";
        }

        const results = await Promise.all([
            // Addresses are stored in lower case; names are as people typed them.
            list({ limit: SEARCH_CAP, offset: 0, searchField: "email", searchValue: term.toLowerCase() }),
            ...nameVariants(term).map(async (variant) => list({ limit: SEARCH_CAP, offset: 0, searchField: "name", searchValue: variant })),
        ]);

        if (mine !== ticket.current) {
            return "overtaken";
        }

        const failed = results.find((result) => result.error || !result.data);

        if (failed) {
            fail(failed.error);

            return "failed";
        }

        const lists = results.map((result) => result.data?.users ?? []);

        matches.current = { capped: lists.some((users) => users.length >= SEARCH_CAP), rows: mergeMatches(...lists), term };
        show(page, term);

        return "shown";
    };

    // A new term starts at the first page; the first load is this effect's too.
    const restart = useEffectEvent((term: string) => {
        void load(0, term);
    });

    useEffect(() => {
        restart(search.trim());
    }, [search]);

    /**
     * One write at a time, then (when it changed what the list shows) a re-read of the page and term on screen now. The
     * refusal, as a sentence, or `undefined` when it went through. No `try`: `run` and `load` answer failures, they do not throw.
     */
    const write = async (run: () => Promise<{ error?: AdminFailure | null | undefined }>, reread: boolean): Promise<string | undefined> => {
        if (writing.current) {
            return adminErrorMessage(undefined, i18n);
        }

        writing.current = true;

        const { error } = await run().catch(() => ({ error: {} as AdminFailure }));

        if (error) {
            writing.current = false;

            return adminErrorMessage(error, i18n);
        }

        if (reread) {
            // Every cached search predates the write: a term typed again later must not bring the old status back.
            matches.current = undefined;

            const { page, term } = asked.current;

            // The write landed but the rows on screen predate it: do not show them as current. A newer read that overtook
            // this one shows its own rows, which are already fresh.
            if ((await load(page, term, true)) === "failed") {
                setState((previous) => ({ ...previous, total: undefined, users: undefined }));
            }
        }

        writing.current = false;

        return undefined;
    };

    return {
        ban: async (userId: string, reason: string, seconds: number | undefined) => {
            const trimmed = reason.trim();

            return write(
                async () =>
                    authClient.admin.banUser({
                        userId,
                        ...(trimmed === "" ? {} : { banReason: trimmed }),
                        ...(seconds === undefined ? {} : { banExpiresIn: seconds }),
                    }),
                true,
            );
        },
        impersonate: async (userId: string) => {
            const problem = await write(async () => authClient.admin.impersonateUser({ userId }), false);

            if (problem === undefined) {
                // A full load: the session now belongs to the impersonated user.
                globalThis.location.assign("/dashboard");
            }

            return problem;
        },
        next: () => {
            void load(state.page + 1, state.term);
        },
        previous: () => {
            void load(Math.max(0, state.page - 1), state.term);
        },
        reload: () => {
            void load(state.page, state.term, true);
        },
        state,
        unban: async (userId: string) => write(async () => authClient.admin.unbanUser({ userId }), true),
    };
};
