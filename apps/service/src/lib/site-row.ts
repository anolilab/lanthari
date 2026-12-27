import type { I18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";

import type { SiteDoc } from "~/components/app/org-data";

/** What a table row needs; no run exists yet, so no counts and no last run (they arrive with Part 7). */
export interface SiteRow {
    address: string;
    /** The client's name; empty for a website that has none. */
    client: string;
    /** What the `?client=` links and filters carry: the client's id. */
    clientKey: string;
    counts?: readonly [number, number, number];
    id: string;
    lastRun?: string;
    name: string;
    newCount?: number;
    partial?: string;
    paused?: boolean;
    pausedNote?: string;
    verified: boolean;
}

const PAUSE_NOTE = {
    owner: msg`von dir pausiert`,
    plan: msg`der Plan erlaubt weniger Websites`,
    verification: msg`Nachweis ausstehend`,
} as const;

/** Date and time of a stored instant, in the viewer's zone and the active language. */
export const formatWhen = (at: number, i18n: I18n): string => i18n.date(new Date(at), { dateStyle: "medium", timeStyle: "short" });

export const toSiteRow = (site: SiteDoc, i18n: I18n): SiteRow => {
    const verified = site.verification.state === "verified";
    const waiting = !verified && site.pauseReason === "verification";
    const lost = site.verification.state === "lost";

    return {
        address: site.host,
        client: site.clientName ?? "",
        clientKey: site.clientId ?? "",
        counts: site.lastRun?.counts ? [site.lastRun.counts.high, site.lastRun.counts.medium, site.lastRun.counts.low] : undefined,
        id: String(site._id),
        lastRun: site.lastRun ? formatWhen(site.lastRun.at, i18n) : undefined,
        name: site.name,
        newCount: site.lastRun?.newCount,
        partial: site.lastRun?.partial ? i18n._(msg`nicht alles konnte geprüft werden`) : undefined,
        paused: site.paused && !waiting,
        pausedNote: lost ? i18n._(msg`Nachweis nicht mehr gefunden`) : site.pauseReason == null ? undefined : i18n._(PAUSE_NOTE[site.pauseReason]),
        verified,
    };
};
