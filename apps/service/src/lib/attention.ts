import type { I18n } from "@lingui/core";
import { msg, plural } from "@lingui/core/macro";

import type { SiteDoc } from "~/components/app/org-data";

export interface AttentionItem {
    action: { label: string; siteId: string };
    detail: string;
    kind: "partial" | "high" | "pause" | "wait";
    site: string;
}

/**
 * What needs a person's attention, from the stored sites alone: a lost proof first (it stopped the
 * checks), then plan or owner pauses, then proofs still missing. Findings and partial runs join
 * the list when runs exist (Part 7).
 */
export const attentionFor = (sites: readonly SiteDoc[], i18n: I18n): AttentionItem[] => {
    const items: AttentionItem[] = [];

    for (const site of sites) {
        const action = (label: string) => ({ label, siteId: String(site._id) });
        const last = site.lastRun;

        if (last?.state === "partial" && !site.paused) {
            items.push({
                action: action(i18n._(msg`Prüfungen ansehen`)),
                detail: i18n._(msg`Nicht alles konnte geprüft werden. Die Beobachtungen gelten nur für die erreichten Seiten.`),
                kind: "partial",
                site: site.name,
            });
        }

        if (last && last.newCount > 0 && (last.counts?.high ?? 0) > 0 && last.state !== "failed") {
            items.push({
                action: action(i18n._(msg`Beobachtungen ansehen`)),
                detail: i18n._(
                    msg`${plural(last.newCount, { one: "# neue Beobachtung", other: "# neue Beobachtungen" })} im letzten Lauf, darunter ${last.counts?.high ?? 0} mit Schweregrad hoch.`,
                ),
                kind: "high",
                site: site.name,
            });
        }

        if (site.verification.state === "lost") {
            items.push({
                action: action(i18n._(msg`Nachweis prüfen`)),
                detail: i18n._(msg`Der Nachweis wurde auf der Website nicht mehr gefunden. Die Website ist pausiert, bis er wieder da ist.`),
                kind: "pause",
                site: site.name,
            });
        } else if (site.paused && site.pauseReason === "plan") {
            items.push({
                action: action(i18n._(msg`Website ansehen`)),
                detail: i18n._(msg`Der aktuelle Plan erlaubt weniger aktive Websites. Die Daten bleiben erhalten.`),
                kind: "pause",
                site: site.name,
            });
        } else if (site.paused && site.pauseReason === "owner") {
            items.push({ action: action(i18n._(msg`Website ansehen`)), detail: i18n._(msg`Die Prüfungen sind angehalten, bis du sie wieder startest.`), kind: "pause", site: site.name });
        } else if (site.verification.state === "pending") {
            items.push({
                action: action(i18n._(msg`Nachweis ansehen`)),
                detail: i18n._(msg`Die Domain ist noch nicht bestätigt. Bis dahin sind keine regelmäßigen Prüfungen möglich.`),
                kind: "wait",
                site: site.name,
            });
        }
    }

    // One row per website: a pause says what to do first and hides the rest; new findings and a partial run share a row.
    const bySite = new Map<string, AttentionItem[]>();

    for (const item of items) {
        bySite.set(item.action.siteId, [...(bySite.get(item.action.siteId) ?? []), item]);
    }

    const merged = [...bySite.values()].map((rows) => {
        const pause = rows.find((row) => row.kind === "pause");
        const high = rows.find((row) => row.kind === "high");
        const partial = rows.find((row) => row.kind === "partial");

        if (pause) {
            return pause;
        }

        if (high && partial) {
            return { ...high, detail: `${high.detail} ${i18n._(msg`Die Prüfung war nur teilweise möglich.`)}` };
        }

        return high ?? partial ?? (rows[0] as AttentionItem);
    });
    // Active websites first, paused ones after them: what can be acted on leads.
    const order: Record<AttentionItem["kind"], number> = { high: 0, partial: 1, wait: 2, pause: 3 };

    return merged.sort((a, b) => order[a.kind] - order[b.kind]);
};
