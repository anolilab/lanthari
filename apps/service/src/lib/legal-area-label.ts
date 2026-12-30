import { msg } from "@lingui/core/macro";

/** The answers to "Welches Recht gilt für diese Website?", for `i18n._()`. The keys are the stored values (`lunora/lib/legal-area.ts`). */
export const LEGAL_AREA_LABEL = {
    at: msg`Österreich`,
    ch: msg`Schweiz`,
    de: msg`Deutschland`,
} as const;
