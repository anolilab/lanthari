/**
 * What the export of an organisation's own data (`lunora/data-export.ts`) contains and what it leaves out, as plain data so the
 * terms, the settings page and the tests can read it. Free of the Worker and `_generated`, like `permissions.ts`.
 *
 * Every table the schema shards by `organizationId` is on exactly one of the two table lists below.
 * `tests/unit/data-export.test.ts` fails when the schema gains a sharded table that is on neither, and when a table of
 * the first list is missing from the file the export builds, so a new table cannot be forgotten.
 */

/** A table whose rows (a chosen set of their columns) are in the file, under `tables.<table>`. `note` says what the section holds. */
export interface ExportedTable {
    note: string;
    table: string;
}

/** A table, or a kind of data that is no table of the organisation's shard, and why it is not in the file. */
export interface NotExported {
    name: string;
    reason: string;
}

/** The tables of the organisation's shard that are in the file. */
export const EXPORTED_TABLES: readonly ExportedTable[] = [
    { note: "Die Benachrichtigungswege: Art, Ziel-Host und die letzten Zeichen der Adresse, nie die Adresse selbst, ein Token oder ein Schlüssel.", table: "alert_channels" },
    { note: "Wie viele Prüfungen auf Anforderung je Monat gezählt wurden.", table: "check_allowance" },
    { note: "Die Ansprechpartner der Kunden (Kennung der Person, Kunde, Datum).", table: "client_contacts" },
    { note: "Die offenen Einladungen von Ansprechpartnern: Adresse, Kunden, Ablauf.", table: "client_invites" },
    { note: "Welche Monatsberichte an Kunden verschickt wurden.", table: "client_reports" },
    { note: "Die Kunden der Organisation.", table: "clients" },
    { note: "Der Stand jedes Befunds mit Notiz und zuständiger Person. „verifiedAt“ ist der Zeitpunkt der Prüfung, bei der ein Befund auf den gelesenen Seiten nicht mehr gefunden wurde, kein Nachweis, dass er behoben ist.", table: "finding_states" },
    { note: "Die gespeicherten letzten Fassungen von Impressum und Datenschutzerklärung jeder Website.", table: "legal_texts" },
    { note: "Die Ergebnisse der manuellen Tests.", table: "manual_checks" },
    { note: "Die Einstellungen der Organisation: Berichtsname, ob ein Logo da ist (nicht das Bild) und der Tarif.", table: "org_settings" },
    { note: "Die Änderungen an den Seiten, die die Prüfungen festgehalten haben.", table: "page_changes" },
    { note: "Die Abmeldungen vom Monatsbericht.", table: "report_opt_outs" },
    { note: "Das Aktivitätsprotokoll der Organisation.", table: "saas_activity" },
    { note: "Die Seitenliste jeder Website: jede Seite, die eine Prüfung kennt.", table: "site_inventory" },
    { note: "Die Linkliste jeder Website mit dem Stand jedes Links.", table: "site_links" },
    { note: "Die festgelegten Seiten jeder Website.", table: "site_pages" },
    { note: "Die Websites mit allen Einstellungen, Empfängern und dem Stand der Bestätigung.", table: "sites" },
    { note: "Die Antworten für die Erklärung zur Barrierefreiheit (der Entwurfstext steht unter statementDrafts).", table: "statement_answers" },
    { note: "Die Annahme der Nutzungsbedingungen beim Anlegen der Organisation.", table: "terms_acceptances" },
    { note: "Die Antworten auf spätere Fassungen der Nutzungsbedingungen: Fassung, zugestimmt oder nicht, wer und wann.", table: "terms_answers" },
];

/** The tables of the organisation's shard that are not in the file, each with the reason. */
export const NOT_EXPORTED_TABLES: readonly NotExported[] = [
    { name: "page_facts", reason: "Arbeitsstand der Änderungserkennung (die letzten Werte je Seite); die erkannten Änderungen selbst stehen unter page_changes." },
    { name: "run_reports", reason: "Die Berichte der Prüfungen gibt es einzeln über den Export eines Berichts (JSON und CSV), mit den Kennungen der Bilder." },
    { name: "runs", reason: "Die Prüfungen mit ihren Befunden gibt es einzeln über den Export eines Berichts (JSON und CSV)." },
    { name: "saas_projects", reason: "Demo-Ressource des Grundgerüsts; die Anwendung legt dort keine Daten an." },
    { name: "site_a11y_pages", reason: "Reihenfolge, in der die Seiten für die Prüfung der Barrierefreiheit drankommen: reine Ablaufdaten ohne eigene Eingabe." },
    { name: "site_check_headers", reason: "Der geheime Wert des Headers X-Lanthari-Check, den die Prüfungen einer bestätigten Website an diese Website senden: verschlüsselt gespeichert und wird nie ausgegeben, auch nicht in dieser Datei. Nur Inhaber und Administratoren der Organisation sehen ihn in den Einstellungen der Website." },
    { name: "site_logins", reason: "Gespeicherte Test-Zugänge mit Passwort: verschlüsselt gespeichert und werden nie ausgegeben, auch nicht in dieser Datei. Die Bestätigung des Test-Zugangs (wer, wann, welche Fassung der Bedingungen) wird in derselben Zeile vermerkt und steht ebenfalls nicht in der Datei." },
];

/** What is no table of the organisation's shard, or never leaves the service, and is not in the file. */
export const NOT_EXPORTED_OTHER: readonly NotExported[] = [
    { name: "Bilddateien der Seitenelemente und das Logo", reason: "Binärdaten, nicht Teil der Datei; der Export eines Berichts enthält die Kennungen der Bilder, die Datei sagt, ob ein Logo da ist." },
    { name: "Zugangsdaten der Benachrichtigungswege", reason: "Webhook-Adressen, Signaturschlüssel und Bot-Token sind Geheimnisse und werden nie ausgegeben." },
    { name: "Angenommene, widerrufene, abgelehnte und abgelaufene Einladungen ins Team", reason: "Ihre Adressen stehen auf keiner Seite der Anwendung; die Datei enthält nur die offenen, noch nicht abgelaufenen Einladungen. Teams über 500 Mitglieder oder offene Einladungen werden gekürzt und unter „truncated“ als team.members und team.invitations genannt." },
    { name: "Auszahlungsdaten für Empfehlungen", reason: "Bankdaten sind Geheimnisse und werden nie ausgegeben." },
    { name: "Interne Regeldefinitionen der Prüfung", reason: "Sie gehören zum Dienst und sind keine Eingabe der Organisation." },
    { name: "Zähler gegen Missbrauch und Anwesenheitsanzeige", reason: "Flüchtige Betriebsdaten des Dienstes ohne eigene Eingabe." },
    { name: "Daten des Pro-Tests", reason: "Sie gehören zum Testangebot des Dienstes, nicht zu den Eingaben der Organisation." },
    { name: "Provisionsbuch der Empfehlungen anderer Organisationen", reason: "Es betrifft andere Organisationen und gehört nicht zu den Daten dieser einen." },
    { name: "Sitzungen, persönliche Token und API-Schlüssel", reason: "Zugangsmittel einzelner Personen und der Organisation sind Geheimnisse und werden nie ausgegeben." },
    { name: "Sitzplatz-Reservierungen für Einladungen und Zahlungsdaten", reason: "Buchhaltung der Abrechnung, keine Eingabe der Organisation." },
];

/** Everything left out, tables first: the list the file carries as `notExported` and the terms can print. */
export const NOT_EXPORTED: readonly NotExported[] = [...NOT_EXPORTED_TABLES, ...NOT_EXPORTED_OTHER];

/** The table names of {@link EXPORTED_TABLES}. */
export const EXPORTED_TABLE_NAMES: readonly string[] = EXPORTED_TABLES.map((entry) => entry.table);
