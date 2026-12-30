import type { HttpScan } from "@/lib/site-check/http-types";
import { exposedResults } from "@/lib/site-check/rules/technical/exposed-files";
import { DSGVO_32 } from "@/lib/site-check/rules/technical/exposed-files-sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Exposed files, one rule for each kind of file (`probe/exposed-files.ts` holds the paths and the signatures). A path counts only when the first bytes of its answer match the file's signature,
 * so an error page that answers 200 does not. The finding names the address and nothing of the file. The probe runs in a check of a verified domain only.
 */

const exposedBackupFile: RuleDefinition<HttpScan> = {
    basis: [DSGVO_32],
    evaluate: (scan) => exposedResults(scan, ["backup-file"], false),
    fix: {
        change: {
            de: "Die Datei löschen oder aus dem veröffentlichten Verzeichnis verschieben, Sicherungen künftig an einem Ort speichern, den der Webserver nicht ausliefert, und Zugangsdaten ändern, die darin standen. Enthielt die Datei personenbezogene Daten, die Datenschutzbeauftragte oder den Datenschutzbeauftragten einbeziehen.",
            en: "Delete the file or move it out of the published directory, keep backups in a place the web server does not serve from now on, and change any access data that was in it. If the file held personal data, involve the data protection officer.",
        },
        location: "server",
        requiresHumanReview: true,
        verify: {
            de: "Der Aufruf der genannten Adresse im Browser liefert 403 oder 404 und nicht den Anfang der Datei.",
            en: "Requesting the named address in the browser returns 403 or 404 and not the start of the file.",
        },
    },
    group: "technical",
    id: "technical-exposed-backup-file",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Unter `{url}` ist eine Datei abrufbar, ihr Anfang passt zu einem Zip-Archiv oder zu einem SQL-Abzug einer Datenbank. Solche Dateien enthalten oft den gesamten Datenbestand einer Website. Die Prüfung hat nur den Anfang der Datei gelesen und nichts davon gespeichert.",
            recommendation:
                "Die Datei aus dem veröffentlichten Verzeichnis entfernen und Sicherungen an einem Ort ablegen, den der Webserver nicht ausliefert. Zugangsdaten, die in der Datei standen, ändern.",
            title: "Ein Zip-Archiv oder ein Datenbankabzug ist abrufbar",
        },
        en: {
            observation:
                "A file can be requested at `{url}`, and its start matches a zip archive or an SQL dump of a database. Such files often hold the whole data of a website. The check read only the start of the file and stored none of it.",
            recommendation:
                "Remove the file from the published directory and keep backups in a place the web server does not serve. Change any access data that was in the file.",
            title: "A zip archive or a database dump can be requested",
        },
    },
    needsLegalReview: true,
    severity: "high",
    stepKey: "technical-exposed-files",
};

export default exposedBackupFile;
