import type { Basis } from "@/lib/site-check/types";

/**
 * The reason code of a `not-tested` result that states how far the check reaches: what the method does not look at, such as closed
 * menus, the criteria without an automated rule, a linked file that is no web page or a frame the browser does not load. Nothing
 * failed and nothing could be retried. The rule's own text says what was left out, so the report keeps it instead of a shared one.
 */
const METHOD_NOTE = "method-note";

/** The basis of a rule that only says how far the page speed measurement reaches: an observation, no source. */
const MEASUREMENT_REACH_BASIS: Basis[] = [
    {
        kind: "note",
        reference: "Nur eine Beobachtung zur Reichweite der Messung. Keine Quelle ist dafür nötig",
        referenceEn: "Observation only, about how far the measurement reaches. No source is needed for it",
    },
];

export { MEASUREMENT_REACH_BASIS, METHOD_NOTE };
