import type { Locale } from "@/lib/site-check/types";

/**
 * What the reader needs to know about how far the results of the group `ai` reach: they say what a request and a page show, give no score and no weights, and say nothing of the validity of a
 * reservation of rights. The group runs for a verified domain only.
 */
const AI_NOTICE: Record<Locale, string> = {
    de: "Die Prüfungen zu KI-Assistenten laufen nur für bestätigte Websites. Sie stellen fest, was Anfragen und Seiten zeigen, und geben weder eine Punktzahl noch eine Gewichtung. Eine fehlende Datei wie llms.txt ist keine Lücke. Ob ein Vorbehalt der Nutzung für KI-Training rechtlich wirksam ist, sagen sie nicht.",
    en: "The checks on AI assistants run for verified websites only. They state what requests and pages show and give neither a score nor weights. A missing file such as llms.txt is no gap. They do not say whether a reservation of use for AI training is valid in law.",
};

export default AI_NOTICE;
