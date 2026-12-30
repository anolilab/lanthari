import { asSiteId } from "~/lib/ids";
import type { Id } from "../../lunora/_generated/dataModel";
import type { FindingStatus } from "../../lunora/lib/finding-status";
import { MAX_STATUS_BATCH } from "../../lunora/lib/finding-status";

/** A finding of a website, with the status it has. */
export interface StatusOf {
    anchor: string;
    siteId: string;
    status: FindingStatus;
}

/** A status a person has just set, with what it replaced: enough to take it back. */
export interface StatusChange {
    before: readonly StatusOf[];
    status: FindingStatus;
    title: string;
}

/** An anchor names a finding on one website only. */
export const findingKey = (finding: { anchor: string; siteId: string }): string => `${finding.siteId}:${finding.anchor}`;

/**
 * The keys with every repeat numbered, for the rows of a list. An anchor is a rule and what the finding names, so two findings of one rule
 * can share it (and their status); rows that share a key are left behind when the list changes.
 */
export const keysApart = (keys: readonly string[]): string[] => {
    const seen = new Map<string, number>();

    return keys.map((key) => {
        const nth = (seen.get(key) ?? 0) + 1;

        seen.set(key, nth);

        return nth === 1 ? key : `${key}#${String(nth)}`;
    });
};

/** The calls of `findings.setStatusMany` that give each finding the status named with it: one status a call, `MAX_STATUS_BATCH` findings at most. */
export const statusCalls = (findings: readonly StatusOf[]): { items: { anchor: string; siteId: Id<"sites"> }[]; status: FindingStatus }[] =>
    [...new Set(findings.map((finding) => finding.status))].flatMap((status) => {
        const items = findings.filter((finding) => finding.status === status).map(({ anchor, siteId }) => ({ anchor, siteId: asSiteId(siteId) }));

        return Array.from({ length: Math.ceil(items.length / MAX_STATUS_BATCH) }, (_, call) => ({
            items: items.slice(call * MAX_STATUS_BATCH, (call + 1) * MAX_STATUS_BATCH),
            status,
        }));
    });
