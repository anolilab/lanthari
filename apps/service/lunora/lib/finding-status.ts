/**
 * A finding's triage status, as stored and as people set it. Derived from the schema's `finding_states` table, so a new status
 * there is a compile error wherever the list below or a label map misses it. Browser-safe: the schema import is a type only.
 */
import type { Doc } from "#lunora/_generated/dataModel.js";

export type FindingStatus = Doc<"finding_states">["status"];

/** Every status, in the order a status picker shows them. The type check below fails when one is missing. */
export const FINDING_STATUSES = ["open", "fixed", "ignored", "false-positive"] as const satisfies readonly FindingStatus[];

type Missing = Exclude<FindingStatus, (typeof FINDING_STATUSES)[number]>;
const everyStatusListed: [Missing] extends [never] ? true : never = true;

void everyStatusListed;

/** At most this many findings per `findings.setStatusMany` call: each reads the site's latest run and writes a state and a feed row, in one transaction. */
export const MAX_STATUS_BATCH = 25;

/**
 * A status "erledigt" that a person did not set, but that a later check wrote when it no longer found the finding (`verifiedAt`;
 * `null` once the finding is no longer fixed). Deliberately modest: it says what that check saw, never that the defect is gone
 * or that the website complies (terms § 5). The texts below are also the catalogue entries of `src/lib/finding-status.ts`; a test
 * keeps the two in step and keeps the words of a guarantee out of them.
 */
export const notFoundAgainAt = (state: { status: FindingStatus; verifiedAt?: number | null | undefined }): number | undefined => (state.status === "fixed" && typeof state.verifiedAt === "number" ? state.verifiedAt : undefined);

export const NOT_FOUND_AGAIN = {
    de: { explanation: "Die spätere Prüfung hat diese Beobachtung auf den Seiten, die sie gelesen hat, nicht mehr gefunden. Das ist kein Beweis, dass der Mangel behoben ist oder die Website die Vorgaben erfüllt. Seiten, die nicht gelesen wurden, und Regeln, die nicht liefen, sind nicht erfasst.", label: "Bei einer späteren Prüfung nicht mehr gefunden" },
    en: { explanation: "The later check did not see this observation again on the pages it read. This is no proof that the defect is gone or that the website complies. Pages that were not read and rules that did not run are not covered.", label: "Not found in a later check" },
} as const;

/** The date of that check as a day, for a file. */
export const notFoundAgainDay = (verifiedAt: number): string => new Date(verifiedAt).toISOString().slice(0, 10);
