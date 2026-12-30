import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";

import type { FindingStatus } from "../../lunora/lib/finding-status";

export const STATUS_LABEL: Record<FindingStatus, MessageDescriptor> = {
    "false-positive": msg`Fehlalarm`,
    fixed: msg`erledigt`,
    ignored: msg`ignoriert`,
    open: msg`offen`,
};

/**
 * What a status "erledigt" that a later check wrote says, and what it does not. The same words as `NOT_FOUND_AGAIN` in
 * `lunora/lib/finding-status.ts` (the file and the agents read those); a test keeps them equal.
 */
export const NOT_FOUND_AGAIN_LABEL: MessageDescriptor = msg`Bei einer späteren Prüfung nicht mehr gefunden`;

export const NOT_FOUND_AGAIN_EXPLANATION: MessageDescriptor = msg`Die spätere Prüfung hat diese Beobachtung auf den Seiten, die sie gelesen hat, nicht mehr gefunden. Das ist kein Beweis, dass der Mangel behoben ist oder die Website die Vorgaben erfüllt. Seiten, die nicht gelesen wurden, und Regeln, die nicht liefen, sind nicht erfasst.`;
