import type { HttpScan } from "@/lib/site-check/http-types";
import { exposedResults } from "@/lib/site-check/rules/technical/exposed-files";
import { DSGVO_32 } from "@/lib/site-check/rules/technical/exposed-files-sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Exposed files, one rule for each kind of file (`probe/exposed-files.ts` holds the paths and the signatures). A path counts only when the first bytes of its answer match the file's signature,
 * so an error page that answers 200 does not. The finding names the address and nothing of the file. The probe runs in a check of a verified domain only.
 */

const exposedDirectoryListing: RuleDefinition<HttpScan> = {
    basis: [DSGVO_32],
    evaluate: (scan) => exposedResults(scan, ["directory-listing"], false),
    fix: {
        change: {
            de: "Die Anzeige von Verzeichnislisten am Webserver abschalten (bei Apache die Option Indexes entfernen, bei nginx autoindex ausschalten), .DS_Store-Dateien löschen und prüfen, ob im Ordner Dateien liegen, die nicht öffentlich sein sollen.",
            en: "Turn off directory listings on the web server (on Apache remove the Indexes option, on nginx turn autoindex off), delete .DS_Store files and check whether the folder holds files that should not be public.",
        },
        location: "server",
        requiresHumanReview: true,
        verify: {
            de: "Der Aufruf der genannten Adresse im Browser zeigt keine Liste von Dateien mehr, sondern 403 oder 404.",
            en: "Requesting the named address in the browser no longer shows a list of files but 403 or 404.",
        },
    },
    group: "technical",
    id: "technical-exposed-directory-listing",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Unter `{url}` ist eine Liste von Dateinamen abrufbar, entweder die Verzeichnisliste des Servers oder eine .DS_Store-Datei. Die Liste zeigt, welche Dateien im Ordner liegen, auch solche, auf die keine Seite verlinkt. Die Prüfung hat nur den Anfang der Antwort gelesen und nichts davon gespeichert.",
            recommendation:
                "Die Verzeichnisliste am Webserver abschalten und .DS_Store-Dateien aus dem veröffentlichten Verzeichnis entfernen. Dateien, die nicht öffentlich sein sollen, aus dem Ordner nehmen.",
            title: "Eine Liste von Dateinamen ist abrufbar",
        },
        en: {
            observation:
                "A list of file names can be requested at `{url}`, either the directory listing of the server or a .DS_Store file. It shows which files are in the folder, including ones no page links to. The check read only the start of the answer and stored none of it.",
            recommendation:
                "Turn off the directory listing on the web server and remove .DS_Store files from the published directory. Move files that should not be public out of the folder.",
            title: "A list of file names can be requested",
        },
    },
    needsLegalReview: true,
    severity: "medium",
    stepKey: "technical-exposed-files",
};

export default exposedDirectoryListing;
