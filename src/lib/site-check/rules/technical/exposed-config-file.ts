import type { HttpScan } from "@/lib/site-check/http-types";
import { exposedResults } from "@/lib/site-check/rules/technical/exposed-files";
import { DSGVO_32 } from "@/lib/site-check/rules/technical/exposed-files-sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Exposed files, one rule for each kind of file (`probe/exposed-files.ts` holds the paths and the signatures). A path counts only when the first bytes of its answer match the file's signature,
 * so an error page that answers 200 does not. The finding names the address and nothing of the file. The probe runs in a check of a verified domain only.
 */

const exposedConfigFile: RuleDefinition<HttpScan> = {
    basis: [DSGVO_32],
    evaluate: (scan) => exposedResults(scan, ["config-file"], false),
    fix: {
        change: {
            de: "Konfigurationsdateien wie .env oder Sicherungskopien von wp-config.php außerhalb des veröffentlichten Verzeichnisses ablegen oder ihren Abruf am Webserver sperren. Alle Passwörter und Schlüssel, die in der Datei standen, ändern, weil sie als bekannt gelten müssen.",
            en: "Keep configuration files such as .env or backup copies of wp-config.php outside the published directory or block requests for them on the web server. Change every password and key that was in the file, because they must be treated as known.",
        },
        location: "server",
        requiresHumanReview: true,
        verify: {
            de: "Der Aufruf der genannten Adresse im Browser liefert 403 oder 404 und nicht den Anfang der Datei.",
            en: "Requesting the named address in the browser returns 403 or 404 and not the start of the file.",
        },
    },
    group: "technical",
    id: "technical-exposed-config-file",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Unter `{url}` ist eine Konfigurationsdatei abrufbar, ihr Anfang passt zum Aufbau dieser Datei, bei einer .env-Datei sind das Zeilen im Format SCHLÜSSEL=Wert. Solche Dateien enthalten häufig Passwörter und Schlüssel. Die Prüfung hat nur den Anfang der Datei gelesen und nichts davon gespeichert.",
            recommendation:
                "Die Datei aus dem veröffentlichten Verzeichnis nehmen oder ihren Abruf am Webserver sperren. Passwörter und Schlüssel, die darin standen, ändern.",
            title: "Eine Konfigurationsdatei ist abrufbar",
        },
        en: {
            observation:
                "A configuration file can be requested at `{url}`, and its start matches the layout of that file. For a .env file these are lines in the format KEY=value. Such files often hold passwords and keys. The check read only the start of the file and stored none of it.",
            recommendation:
                "Move the file out of the published directory or block requests for it on the web server. Change the passwords and keys that were in it.",
            title: "A configuration file can be requested",
        },
    },
    needsLegalReview: true,
    severity: "high",
    stepKey: "technical-exposed-files",
};

export default exposedConfigFile;
