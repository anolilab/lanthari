import type { HttpScan } from "@/lib/site-check/http-types";
import { exposedResults } from "@/lib/site-check/rules/technical/exposed-files";
import { DSGVO_32 } from "@/lib/site-check/rules/technical/exposed-files-sources";
import type { RuleDefinition } from "@/lib/site-check/types";

/**
 * Exposed files, one rule for each kind of file (`probe/exposed-files.ts` holds the paths and the signatures). A path counts only when the first bytes of its answer match the file's signature,
 * so an error page that answers 200 does not. The finding names the address and nothing of the file. The probe runs in a check of a verified domain only. This rule also carries the row `not tested` of every path of the family that could not be judged, and of a check that did not probe.
 */

const exposedRepository: RuleDefinition<HttpScan> = {
    basis: [DSGVO_32],
    evaluate: (scan) => exposedResults(scan, ["repository"], true),
    fix: {
        change: {
            de: "Die Ordner `.git` und `.svn` nicht mit auf den Webserver übertragen, sondern nur die gebauten Dateien, oder ihren Abruf am Webserver mit einer Regel sperren. Zugangsdaten, Schlüssel und Passwörter, die jemals im Verlauf der Versionsverwaltung standen, ändern, weil sie als bekannt gelten müssen.",
            en: "Do not deploy the `.git` and `.svn` folders to the web server, only the built files, or block requests for them with a rule on the web server. Change any access data, keys and passwords that were ever in the version history, because they must be treated as known.",
        },
        examples: [
            {
                code: "location ~ /\\.(git|svn) {\n    deny all;\n}",
                language: "nginx",
                note: {
                    de: "Beispiel für nginx, bei anderen Webservern gibt es eine gleichwertige Regel.",
                    en: "An example for nginx, other web servers have an equivalent rule.",
                },
            },
        ],
        location: "server",
        requiresHumanReview: true,
        verify: {
            de: "Der Aufruf der genannten Adresse im Browser liefert 403 oder 404 und nicht den Anfang der Datei.",
            en: "Requesting the named address in the browser returns 403 or 404 and not the start of the file.",
        },
    },
    group: "technical",
    id: "technical-exposed-repository",
    kind: "measured",
    messages: {
        de: {
            observation:
                "Unter `{url}` ist eine Datei der Versionsverwaltung abrufbar, ihr Anfang passt zum Aufbau dieser Datei. Aus einem solchen Ordner lässt sich oft der Quelltext der Website samt früherer Fassungen und darin enthaltener Zugangsdaten rekonstruieren. Die Prüfung hat nur den Anfang der Datei gelesen und nichts davon gespeichert.",
            recommendation:
                "Die Ordner der Versionsverwaltung (.git, .svn) aus dem veröffentlichten Verzeichnis entfernen oder ihren Abruf am Webserver sperren. Zugangsdaten, die je darin standen, ändern.",
            title: "Ein Ordner der Versionsverwaltung ist abrufbar",
        },
        en: {
            observation:
                "A file of a version control system can be requested at `{url}`, and its start matches the layout of that file. Such a folder often allows the source code of the website to be rebuilt, with earlier versions and any access data in them. The check read only the start of the file and stored none of it.",
            recommendation:
                "Remove the version control folders (.git, .svn) from the published directory or block requests for them on the web server. Change any access data that was ever in them.",
            title: "A version control folder can be requested",
        },
    },
    needsLegalReview: true,
    severity: "high",
    stepKey: "technical-exposed-files",
};

export default exposedRepository;
