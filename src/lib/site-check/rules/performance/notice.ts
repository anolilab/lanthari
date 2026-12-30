import type { Locale } from "@/lib/site-check/types";

/** The text that says how far the page speed results reach. Text only, so the report can show it without loading the rules. */

const PERFORMANCE_NOTICE: Record<Locale, string> = {
    de: "Die Ladezeit wurde im Labor gemessen, nicht bei echten Besuchern: auf der Startseite und bis zu vier angepinnten Seiten, jeweils einmal, wie auf einem Mittelklasse-Handy über langsames 4G. Die Werte schwanken von Messung zu Messung um 10 bis 20 Prozent, und Einbettungen von anderen Websites wurden nicht geladen.",
    en: "The load time was measured in a lab, not with real visitors: on the start page and up to four pinned pages, once each, as on a mid-range phone over slow 4G. The values vary by 10 to 20 percent from one measurement to the next, and embeds from other sites were not loaded.",
};

export default PERFORMANCE_NOTICE;
