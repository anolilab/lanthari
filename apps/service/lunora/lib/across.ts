/**
 * The filters of the list of observations across websites, and the one function that applies them, so the screen and the
 * CSV file made from it can never disagree about what "the current filters" select.
 */
import type { FindingStatus } from "./finding-status.js";

export type AcrossSeverity = "high" | "low" | "medium";

export interface AcrossFilter {
    /** One member's id, or `"none"` for what nobody works on; no value is everyone's. */
    assignee?: string | undefined;
    /** A client's id. */
    client?: string | undefined;
    severity?: AcrossSeverity | undefined;
    /** `"alle"` is every status; no value is the default, open ones. */
    status?: FindingStatus | "alle" | undefined;
}

export interface AcrossFilterable {
    assigneeId: string | null;
    clientId: string | null;
    fresh: boolean;
    severity: AcrossSeverity;
    siteName: string;
    status: FindingStatus;
}

const ORDER: Record<AcrossSeverity, number> = { high: 0, low: 2, medium: 1 };

/** The rows that pass the filter, new ones first, then by severity, then by website. */
export const applyAcross = <Row extends AcrossFilterable>(rows: readonly Row[], filter: AcrossFilter): Row[] => {
    const status = filter.status ?? "open";

    return rows
        .filter((row) => status === "alle" || row.status === status)
        .filter((row) => filter.severity === undefined || row.severity === filter.severity)
        .filter((row) => filter.assignee === undefined || (filter.assignee === "none" ? row.assigneeId === null : row.assigneeId === filter.assignee))
        .filter((row) => filter.client === undefined || row.clientId === filter.client)
        .sort((a, b) => Number(b.fresh) - Number(a.fresh) || ORDER[a.severity] - ORDER[b.severity] || a.siteName.localeCompare(b.siteName));
};
