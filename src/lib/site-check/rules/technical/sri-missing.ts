import type { HttpScan } from "@/lib/site-check/http-types";
import { truncateQuote } from "@/lib/site-check/message";
import { sameOriginUrl } from "@/lib/site-check/probe/script-secrets";
import { withStartPage } from "@/lib/site-check/rules/technical/start";
import { parsedBody } from "@/lib/site-check/scan/html";
import type { RuleDefinition } from "@/lib/site-check/types";

/** External scripts and stylesheets without a Subresource Integrity hash: the browser runs whatever the other host serves. */

const MAX_NAMED = 3;

/** An address that does not parse stays same-origin, as before: an invalid asset address is not reported as a foreign script. */
const sameOrigin = (address: string, base: string): boolean => (URL.canParse(address, base) ? sameOriginUrl(address, base) !== undefined : true);

const sriMissing: RuleDefinition<HttpScan> = {
    basis: [
        {
            kind: "guidance",
            readOn: "2026-12-29",
            reference: "W3C Subresource Integrity",
            referenceDe: "W3C Subresource Integrity",
            url: "https://www.w3.org/TR/SRI/",
        },
    ],
    evaluate: (scan) =>
        withStartPage(
            scan,
            (start) => {
                const loaded = parsedBody(start).assets.filter((asset) => !asset.integrity && !sameOrigin(asset.url, start.finalUrl));

                if (loaded.length === 0) {
                    return [];
                }

                const named = loaded.slice(0, MAX_NAMED).map((asset) => truncateQuote(asset.url, 120));

                return [
                    {
                        page: start.finalUrl,
                        state: "found",
                        values: {
                            count: loaded.length,
                            items: `${named.join(", ")}${loaded.length > MAX_NAMED ? " …" : ""}`,
                            url: start.finalUrl,
                        },
                    },
                ];
            },
            { needsHtml: true },
        ),
    fix: {
        change: {
            de: "Statische Skripte und Stylesheets von anderen Hosts mit einem `integrity`-Attribut und `crossorigin` einbinden. Der Hash passt zur ausgelieferten Datei und muss bei jeder Aktualisierung der Datei neu gesetzt werden. Dynamisch erzeugte Skripte lassen sich so nicht prüfen.",
            en: "Include static scripts and stylesheets from other hosts with an `integrity` attribute and `crossorigin`. The hash matches the delivered file and has to be updated whenever the file changes. Dynamically generated scripts cannot be checked this way.",
        },
        examples: [{ code: '<script src="https://cdn.example.com/app.js" integrity="sha384-…" crossorigin="anonymous"></script>', language: "html" }],
        location: "html",
        verify: {
            de: "Jedes Skript und Stylesheet von einem anderen Host trägt ein `integrity`-Attribut mit dem Hash der Datei und lädt im Browser fehlerfrei.",
            en: "Every script and stylesheet from another host carries an `integrity` attribute with the file's hash and loads in the browser without error.",
        },
    },
    group: "technical",
    id: "technical-sri-missing",
    kind: "measured",
    messages: {
        de: {
            observation: "`{url}` bindet {count} Skripte oder Stylesheets von anderen Hosts ohne Integritätsprüfung ein: {items}.",
            recommendation: "Für fremde statische Skripte und Stylesheets Subresource Integrity setzen, damit der Browser nur die erwartete Fassung ausführt.",
            title: "Fremde Skripte und Stylesheets werden ohne Integritätsprüfung geladen",
        },
        en: {
            observation: "`{url}` includes {count} scripts or stylesheets from other hosts without an integrity check: {items}.",
            recommendation: "Set Subresource Integrity for third-party static scripts and stylesheets so the browser only runs the expected version.",
            title: "Third-party scripts and stylesheets load without an integrity check",
        },
    },
    needsLegalReview: false,
    severity: "low",
    stepKey: "technical-hardening",
};

export default sriMissing;
