import { msg } from "@lingui/core/macro";

/** The answers to "Gilt das BFSG für diese Website?", for `i18n._()`. The keys are the stored values (`lunora/lib/bfsg-scope.ts`). */
export const BFSG_SCOPE_LABEL = {
    applies: msg`Ja`,
    "micro-enterprise": msg`Nein, Kleinstunternehmen`,
    "no-consumer-service": msg`Nein, keine Dienstleistung für Verbraucher`,
    unknown: msg`Weiß nicht`,
} as const;
