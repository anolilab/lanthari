import type { I18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";

/** The words for the three severities, for `i18n._()`. The keys are the shapes' names, not what a reader sees. */
export const SEVERITY_WORD = { hoch: msg`hoch`, mittel: msg`mittel`, niedrig: msg`niedrig` } as const;

/** The severity as the mark and the word catalog know it; the engine writes `high`, `medium` and `low`. */
export const SEVERITY = { high: "hoch", low: "niedrig", medium: "mittel" } as const;

/** The word for a severity the engine wrote (`high`, `medium`, `low`). */
export const severityWord = (i18n: I18n, severity: keyof typeof SEVERITY): string => i18n._(SEVERITY_WORD[SEVERITY[severity]]);
