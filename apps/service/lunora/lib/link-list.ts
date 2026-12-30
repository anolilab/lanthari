/**
 * The link list of a site, below the functions of `lunora/runs.ts`: the addresses its pages link to that a check has found, and what
 * it learned of each. The link check goes through them in turn, the way the page list is rotated: a check asks for the ones never asked
 * first, then the ones asked longest ago, within the engine's budget (200 on the site, 100 elsewhere, 3 for one other host besides its
 * robots.txt), and a broken one is sent to every check, so a finding about it stays until the address is asked again and answers.
 *
 * The engine decides what is broken and writes the findings; this list only keeps the rotation and what the engine reported. A check
 * writes a row only when it asked for the address, found a page that links to it or learned that a page no longer does.
 */
import type { Doc, Id, MutationCtx, QueryCtx } from "#lunora/_generated/server.js";

import { pageKey } from "./page-key.js";

/** The most addresses one site's list holds. */
const MAX_LINK_ROWS = 5000;

/** The most addresses one check adds to the list. A site with more is taken in over several checks. */
export const MAX_NEW_LINKS = 500;

/**
 * Rows added past the caps, because their address was asked and found broken and a finding about it must be carried: at most this many for
 * one check, and the list never goes past `MAX_LINK_ROWS` by more than `MAX_OVER_CAP`.
 */
const MAX_FORCED = 300;
const MAX_OVER_CAP = 1000;

/** The engine's budget for one check (`src/lib/site-check/links/limits.ts`), which the window sent to it keeps to. */
export const WINDOW = { external: 100, internal: 200, perHost: 3 } as const;

/** How many other-site rows are read to fill the external window: more than it holds, because a host with many addresses leaves some out. */
const EXTERNAL_SCAN = 400;

/** The most known addresses sent to the engine (its limit): the window and the broken ones. */
const MAX_KNOWN = 800;

/** The most pages kept on a row, and the longest address of a page or a link the engine accepts. */
const MAX_PAGES_PER_LINK = 3;
const MAX_LINK_ADDRESS = 1024;
const MAX_LINK_PAGE_ADDRESS = 512;

export type LinkRow = Doc<"site_links">;

/** A known address as the engine takes it. */
export interface KnownLink {
    broken?: { problem: string; status?: number };
    pages: string[];
    url: string;
}

/** What the service sends the engine about the links: the window to ask, and every address it holds that matters this time. */
export interface LinkRotation {
    isKnownCut: boolean;
    known: KnownLink[];
    window: string[];
}

/** What the engine tells back about one address it asked for. */
interface AskedLink {
    isInternal: boolean;
    /** A few of the pages that link to it, as the check wrote them (a long address shortened), so the address has a page even when its page was cut from `found`. */
    pages?: string[];
    problem?: string;
    /** How many requests the address used, the host's robots.txt not counted. An address that used one and got no answer was still tried. */
    requests?: number;
    state: "broken" | "excluded" | "ok" | "unanswered" | "unclear";
    status?: number;
    url: string;
}

/** What the engine tells back about the links of a check. */
export interface LinkReport {
    asked: AskedLink[];
    dropped: { page: string; url: string }[];
    found: { page: string; targets: string[] }[];
    isFoundCut: boolean;
}

const WWW = /^www\./;

/**
 * The key of an address: the address as the page writes it, without its fragment. Scheme and host stay, because `http://h/x` and
 * `https://www.h/x` are two addresses that may answer differently. A row made under the earlier key (`pageKey`, which dropped scheme and
 * `www.`) is told by its key not being this one for its address.
 */
export const linkKey = (url: string): string => {
    if (!URL.canParse(url)) {
        return url;
    }

    const parsed = new URL(url);

    parsed.hash = "";

    return parsed.href;
};

const isLegacy = (row: Pick<LinkRow, "key" | "url">): boolean => row.key !== linkKey(row.url);

const isSendable = (row: Pick<LinkRow, "pages" | "url">): boolean => row.url.length <= MAX_LINK_ADDRESS && row.pages.every((page) => page.length <= MAX_LINK_PAGE_ADDRESS);

const knownOf = (row: LinkRow): KnownLink => {
    return { ...(row.state === "broken" && row.broken ? { broken: row.broken } : {}), pages: row.pages.slice(0, MAX_PAGES_PER_LINK), url: row.url };
};

/**
 * The addresses to ask first, from the rows that were asked longest ago: up to the budget on the site, and on other sites up to the
 * budget with at most `WINDOW.perHost` of one host. Rows the cap leaves out are not marked, so they come first next time.
 */
export const pickWindow = (internal: ReadonlyArray<LinkRow>, external: ReadonlyArray<LinkRow>): LinkRow[] => {
    const perHost = new Map<string, number>();
    const others = external
        .filter((row) => {
            // `www.h` and `h` are one host, as they are for the engine's cap.
            const host = row.host.replace(WWW, "");
            const count = perHost.get(host) ?? 0;

            if (count >= WINDOW.perHost) {
                return false;
            }

            perHost.set(host, count + 1);

            return true;
        })
        .slice(0, WINDOW.external);

    return [...internal.slice(0, WINDOW.internal), ...others].filter((row) => isSendable(row));
};

/** What to send the engine: the window, and with the window every broken address, so that no finding about a broken link is closed because its address was not asked. */
export const linkRotationFor = async (ctx: QueryCtx, siteId: Id<"sites">): Promise<LinkRotation> => {
    const [internal, external, broken] = await Promise.all([
        ctx.db
            .query("site_links")
            .withIndex("byRotation", (q) => q.eq("siteId", siteId).eq("scope", "internal"))
            .take(WINDOW.internal),
        ctx.db
            .query("site_links")
            .withIndex("byRotation", (q) => q.eq("siteId", siteId).eq("scope", "external"))
            .take(EXTERNAL_SCAN),
        ctx.db
            .query("site_links")
            .withIndex("byState", (q) => q.eq("siteId", siteId).eq("state", "broken"))
            .take(MAX_KNOWN + 1),
    ]);
    const window = pickWindow(internal, external);
    const inWindow = new Set(window.map((row) => row.key));
    const others = broken.filter((row) => !inWindow.has(row.key) && isSendable(row));
    const room = Math.max(0, MAX_KNOWN - window.length);
    // A broken address the engine would refuse (too long) cannot be sent, so the list is cut: its pages are not judged to be without it.
    const unsendable = broken.some((row) => !isSendable(row));

    return { isKnownCut: unsendable || others.length > room || broken.length > MAX_KNOWN, known: [...window, ...others.slice(0, room)].map((row) => knownOf(row)), window: window.map((row) => row.url) };
};

/** The row an address would have: on the site itself or elsewhere, and its host. */
const scopeOf = (url: string, siteHost: string): { host: string; scope: "external" | "internal" } | undefined => {
    if (!URL.canParse(url)) {
        return undefined;
    }

    const host = new URL(url).hostname.toLowerCase();

    return { host, scope: host.replace(WWW, "") === siteHost ? "internal" : "external" };
};

/** The fields of a row that a check can change. */
type Editable = Pick<LinkRow, "broken" | "lastAttemptedAt" | "lastCheckedAt" | "pages" | "state">;

interface Working {
    changed: Set<keyof Editable>;
    id?: Id<"site_links">;
    /** A page that was read again no longer links to the address, and the report says so: the row may go when no page is left. */
    isEmptied?: boolean;
    /** A row inserted past the caps because its address was asked and found broken. */
    isForced?: boolean;
    /** The row as it was held, to patch only what differs from it at the end. */
    original?: Omit<LinkRow, "_creationTime" | "_id">;
    row: Omit<LinkRow, "_creationTime" | "_id">;
}

interface LinkOps {
    deletes: Id<"site_links">[];
    inserts: Omit<LinkRow, "_creationTime" | "_id">[];
    patches: { id: Id<"site_links">; set: Partial<Editable> }[];
}

interface PlanInput {
    /** The rows of the addresses in the report, found under the key of their exact spelling. */
    existing: ReadonlyMap<string, LinkRow>;
    /** Rows of the addresses in the report that are kept under the key of the earlier rule: they are deleted, and learned again under the exact spelling. */
    legacy: ReadonlyArray<LinkRow>;
    now: number;
    organizationId: string;
    /** How many rows the site holds. */
    rows: number;
    report: LinkReport;
    siteHost: string;
    siteId: Id<"sites">;
}

/**
 * What a check's report does to the list, as the rows to insert, patch and delete. A row that is asked is marked as attempted, so it goes
 * to the back of the rotation, and, when the answer says something, as checked, with what it was found to be. An address that used a
 * request and got no answer is attempted too (a host's cap cut it, or the deadline), one that used none is left as it was. A found
 * address is added with the pages that link to it, up to the caps, except an address that was asked and found broken, which gets its row
 * past every cap: a finding about it must be carried. An address a page no longer links to loses that page, and the row goes when no page
 * is left. Only fields that changed are patched.
 */
export const planLinkOps = ({ existing, legacy, now, organizationId, report, rows, siteHost, siteId }: PlanInput): LinkOps => {
    const working = new Map<string, Working>([...existing].map(([key, row]) => [key, { changed: new Set(), id: row._id, original: { ...row }, row: { ...row } }]));
    let room = Math.min(MAX_NEW_LINKS, Math.max(0, MAX_LINK_ROWS - rows));
    let forcedRoom = Math.min(MAX_FORCED, Math.max(0, MAX_LINK_ROWS + MAX_OVER_CAP - rows));
    const set = <K extends keyof Editable>(entry: Working, key: K, value: Editable[K]): void => {
        if (JSON.stringify(entry.row[key]) !== JSON.stringify(value)) {
            (entry.row as Editable)[key] = value;
            entry.changed.add(key);
        }
    };

    for (const { page, url } of report.dropped) {
        const known = working.get(linkKey(url));

        if (known?.row.pages.includes(page) === true) {
            set(known, "pages", known.row.pages.filter((entry) => entry !== page));
            known.isEmptied = known.row.pages.length === 0;
        }
    }

    const askedKeys = new Set(report.asked.map((entry) => linkKey(entry.url)));
    const brokenKeys = new Set(report.asked.filter((entry) => entry.state === "broken").map((entry) => linkKey(entry.url)));
    // The addresses the check asked for come first, so the cap on new rows never leaves one it asked for without a row.
    const pairs = report.found.flatMap(({ page, targets }) => targets.filter((target) => target.length <= MAX_LINK_ADDRESS).map((url) => ({ page, url })));
    const ordered = [...pairs.filter(({ url }) => askedKeys.has(linkKey(url))), ...pairs.filter(({ url }) => !askedKeys.has(linkKey(url)))];

    const place = (url: string, pages: string[]): Working | undefined => {
        const key = linkKey(url);
        const where = scopeOf(url, siteHost);
        const isForced = brokenKeys.has(key);

        // An address asked and found broken is added past the cap on new rows, but not without limit (`forcedRoom`) and not without room (`room`).
        const isOverCap = room <= 0;

        if (where === undefined || url.length > MAX_LINK_ADDRESS * 2 || (isOverCap && !(isForced && forcedRoom > 0))) {
            return undefined;
        }

        if (isOverCap) {
            forcedRoom -= 1;
        } else {
            room -= 1;
        }

        // A row learned again from one under the earlier key keeps that row's pages: the page that linked to it may not have been read in this check.
        const earlier = legacy.find((row) => row.key === pageKey(url))?.pages ?? [];
        const named = [...new Set([...pages, ...earlier])].filter((page) => page.length <= MAX_LINK_PAGE_ADDRESS).slice(0, MAX_PAGES_PER_LINK);
        const entry: Working = { changed: new Set(), isForced, row: { firstSeenAt: now, host: where.host, key, lastAttemptedAt: 0, lastCheckedAt: 0, organizationId, pages: named, scope: where.scope, siteId, state: "new", url } };

        working.set(key, entry);

        return entry;
    };

    for (const { page, url } of ordered) {
        const known = working.get(linkKey(url));

        if (known === undefined) {
            place(url, [page]);
        } else if (!known.row.pages.includes(page) && known.row.pages.length < MAX_PAGES_PER_LINK && page.length <= MAX_LINK_PAGE_ADDRESS) {
            set(known, "pages", [...known.row.pages, page]);
        }
    }

    for (const asked of report.asked) {
        // An address asked and found broken that no page of `found` named (its page was cut) still gets its row, with the pages the engine sent.
        const known = working.get(linkKey(asked.url)) ?? (brokenKeys.has(linkKey(asked.url)) ? place(asked.url, asked.pages ?? []) : undefined);

        if (known === undefined) {
            continue;
        }

        if (asked.state === "unanswered") {
            if ((asked.requests ?? 0) > 0) {
                set(known, "lastAttemptedAt", now);
            }

            continue;
        }

        set(known, "lastAttemptedAt", now);

        if (asked.state === "excluded") {
            continue;
        }

        set(known, "lastCheckedAt", now);

        if (asked.state === "ok") {
            set(known, "state", "ok");

            if (known.row.broken) {
                set(known, "broken", null);
            }
        } else if (asked.state === "broken") {
            set(known, "state", "broken");
            set(known, "broken", { problem: asked.problem ?? "status", ...(asked.status === undefined ? {} : { status: asked.status }) });
        } else if (known.row.state !== "broken") {
            // An answer that says nothing leaves a broken address broken: nothing proves it works again.
            set(known, "state", "unclear");
        }
    }

    const ops: LinkOps = { deletes: legacy.map((row) => row._id), inserts: [], patches: [] };

    for (const entry of working.values()) {
        if (entry.id === undefined) {
            if (entry.row.pages.length > 0 || entry.isForced === true) {
                ops.inserts.push(entry.row);
            }
        } else if (entry.row.pages.length === 0 && entry.isEmptied === true) {
            ops.deletes.push(entry.id);
        } else {
            const differing = [...entry.changed].filter((field) => JSON.stringify(entry.row[field]) !== JSON.stringify(entry.original?.[field]));

            if (differing.length > 0) {
                ops.patches.push({ id: entry.id, set: Object.fromEntries(differing.map((field) => [field, entry.row[field]])) as Partial<Editable> });
            }
        }
    }

    return ops;
};

/** How many keys one batched lookup asks for. */
const LOOKUP_CHUNK = 200;

/** Applies a check's report to the site's link list. */
export const applyLinkReport = async (ctx: MutationCtx, site: Doc<"sites">, report: LinkReport): Promise<void> => {
    const urls = [...new Set([...report.found.flatMap((entry) => entry.targets), ...report.asked.map((entry) => entry.url), ...report.dropped.map((entry) => entry.url)])];
    const keys = [...new Set(urls.flatMap((url) => [linkKey(url), pageKey(url)]))];
    const pages = await Promise.all(
        Array.from({ length: Math.ceil(keys.length / LOOKUP_CHUNK) }, (_unused, index) => keys.slice(index * LOOKUP_CHUNK, (index + 1) * LOOKUP_CHUNK)).map(
            async (chunk) => (await ctx.db.site_links.findMany({ limit: chunk.length, where: { key: { in: chunk }, siteId: site._id } })).page,
        ),
    );
    const byKey = new Map(pages.flat().map((row) => [row.key, row]));
    const exact = urls.map((url) => byKey.get(linkKey(url)));
    const old = urls.map((url) => byKey.get(pageKey(url)));
    const rows = exact.filter((row): row is LinkRow => row !== undefined);
    // A row under the key of the earlier rule: found by the old key of an address, and not the row of that exact spelling.
    const legacy = [...new Map(old.filter((row): row is LinkRow => row !== undefined && isLegacy(row)).map((row) => [row._id, row])).values()];
    const ops = planLinkOps({
        existing: new Map(rows.map((row) => [row.key, row])),
        legacy,
        now: ctx.now,
        organizationId: site.organizationId,
        rows: site.linkCount ?? 0,
        report,
        siteHost: new URL(site.address.includes("://") ? site.address : `https://${site.address}`).hostname.toLowerCase().replace(WWW, ""),
        siteId: site._id,
    });

    await Promise.all([
        ...ops.inserts.map(async (row) => ctx.db.insert("site_links", row)),
        ...ops.patches.map(async ({ id, set }) => ctx.db.patch("site_links", id, set)),
        ...ops.deletes.map(async (id) => ctx.db.delete("site_links", id)),
    ]);

    if (ops.inserts.length !== ops.deletes.length) {
        await ctx.db.patch("sites", site._id, { linkCount: Math.max(0, (site.linkCount ?? 0) + ops.inserts.length - ops.deletes.length) });
    }
};

/** Deletes up to `limit` rows of a site; returns how many. For `runs.eraseSiteRuns`. */
export const eraseLinkRows = async (ctx: MutationCtx, siteId: Id<"sites">, limit: number): Promise<number> => {
    const rows = await ctx.db
        .query("site_links")
        .withIndex("bySiteKey", (q) => q.eq("siteId", siteId))
        .take(limit);

    await Promise.all(rows.map(async (row) => ctx.db.delete("site_links", row._id)));

    return rows.length;
};
