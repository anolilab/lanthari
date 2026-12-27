import type { Locale } from "@/lib/site-check/types";

/**
 * The texts of the reason codes only the legal rules use. `report/not-run.ts` spreads them into its list. `no-legal-page`,
 * `browser-unavailable`, `truncated`, `malformed` and the request reasons are defined there.
 */

const LEGAL_NOT_RUN_REASONS: Record<
    "form-not-in-source" | "form-read-limit" | "no-text" | "not-german" | "not-triggered" | "page-built-by-script",
    Record<Locale, string>
> = {
    "form-not-in-source": {
        de: "Die Seite lädt ein Formular von einem Formulardienst, baut eines mit einem Skript auf oder zeigt eines in einem eingebetteten Frame oder Shadow-DOM. Ein solches Formular steht nicht im Quelltext der Seite und wurde deshalb nicht gelesen. Was dazu fehlt, ist kein Beweis, dass es nicht vorhanden ist.",
        en: "The page loads a form from a form service, builds one with a script or shows one in an embedded frame or shadow root. Such a form is not in the page source and was therefore not read. What is missing about it is no proof that it is absent.",
    },
    "form-read-limit": {
        de: "Ein Formular oder die Seite war größer, als die Prüfung liest, deshalb wurde nicht alles gelesen. Was dort fehlt, ist kein Beweis, dass es nicht vorhanden ist.",
        en: "A form or the page was larger than the check reads, so not everything was read. What is missing there is no proof that it is absent.",
    },
    "no-text": {
        de: "Die Seite enthält fast keinen Text im Quelltext, sie wird wohl erst durch ein Skript aufgebaut. Was fehlt, ist deshalb kein Beweis, dass es nicht vorhanden ist.",
        en: "The page holds almost no text in its source and is probably built by a script. What is missing is therefore no proof that it is absent.",
    },
    "page-built-by-script": {
        de: "Die Seite wird erst durch ein Skript aufgebaut, ihr Quelltext enthält nur eine leere Hülle. Ein Formular darin steht nicht im Quelltext und wurde deshalb nicht gelesen. Was dazu fehlt, ist kein Beweis, dass es nicht vorhanden ist.",
        en: "The page is built by a script and its source holds only an empty shell. A form in it is not in the page source and was therefore not read. What is missing about it is no proof that it is absent.",
    },
    "not-german": {
        de: "Die Seite ist nicht auf Deutsch geschrieben, die Wortsuche dieser Prüfung kennt nur deutsche Begriffe.",
        en: "The page is not written in German, and the word search of this check knows German terms only.",
    },
    "not-triggered": {
        de: "Die Bedingung, unter der diese Prüfung gilt, wurde in der Textsuche nicht gefunden, deshalb gilt die Prüfung hier nicht.",
        en: "The text search did not find the condition under which this check applies, so it does not apply here.",
    },
};

export default LEGAL_NOT_RUN_REASONS;
