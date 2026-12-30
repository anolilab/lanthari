import a11ySteps from "@/lib/site-check/rules/a11y/steps";
import consentSteps from "@/lib/site-check/rules/consent/steps";
import legalSteps from "@/lib/site-check/rules/legal/steps";
import performanceSteps from "@/lib/site-check/rules/performance/steps";
import shopSteps from "@/lib/site-check/rules/shop/steps";
import type { StepDefinition } from "@/lib/site-check/types";

/** The report's priority list. A step appears only when a finding carries its key; steps are listed in priority order. */
const searchAndTechnicalSteps: ReadonlyArray<StepDefinition> = [
    {
        key: "technical-exposed-files",
        text: {
            de: "Dateien, die nicht öffentlich sein sollen (Ordner der Versionsverwaltung, Konfigurationsdateien, Sicherungen, Datenbankabzüge, Verzeichnislisten), aus dem veröffentlichten Verzeichnis entfernen oder am Webserver sperren und die Zugangsdaten ändern, die darin standen.",
            en: "Remove files that should not be public (version control folders, configuration files, backups, database dumps, directory listings) from the published directory or block them on the web server, and change the access data that was in them.",
        },
        title: { de: "Abrufbare Dateien schließen", en: "Close files that can be requested" },
    },
    {
        key: "technical-expiry",
        text: {
            de: "Das Zertifikat und die Domain rechtzeitig vor dem Enddatum erneuern und die automatische Erneuerung einschalten, damit die Website nicht plötzlich unerreichbar wird.",
            en: "Renew the certificate and the domain well before their end date and turn on automatic renewal, so the site does not suddenly become unreachable.",
        },
        title: { de: "Zertifikat und Domain verlängern", en: "Renew the certificate and the domain" },
    },
    {
        key: "technical-mail",
        text: {
            de: "Beim DNS-Anbieter einen SPF-Eintrag mit den erlaubten Absendern anlegen und einen DMARC-Eintrag setzen, zuerst beobachtend, dann mit der Richtlinie quarantine oder reject.",
            en: "At the DNS provider, add an SPF record with the allowed senders and set a DMARC record, first watching only, then with the policy quarantine or reject.",
        },
        title: { de: "Absender der E-Mails absichern", en: "Protect the domain's e-mail senders" },
    },
    {
        key: "seo-metadata",
        text: {
            de: "Meta-Beschreibungen kürzen, Überschriften und Vorschaubild setzen und falsche Angaben in Titeln und Beschreibungen korrigieren.",
            en: "Shorten meta descriptions, fix headings and the preview image, and correct wrong details in titles and descriptions.",
        },
        title: { de: "Angaben in Suchergebnissen korrigieren", en: "Fix what search results show" },
    },
    {
        key: "technical-mixed-content",
        text: {
            de: "Skripte, Frames, Stylesheets, Bilder und Medien nur über HTTPS einbinden, damit Browser sie nicht blockieren und die Seite vollständig lädt.",
            en: "Load scripts, frames, stylesheets, images and media over HTTPS only, so browsers do not block them and the page loads completely.",
        },
        title: { de: "Inhalte über HTTP auf HTTPS umstellen", en: "Move content from HTTP to HTTPS" },
    },
    {
        key: "seo-links",
        text: {
            de: "Links, die auf fehlende Seiten oder nicht erreichbare Websites zeigen, auf die richtige Adresse ändern oder entfernen, und für gelöschte Seiten dieser Website eine Weiterleitung einrichten.",
            en: "Change links that point to missing pages or unreachable sites to the right address or remove them, and set up a redirect for deleted pages of this site.",
        },
        title: { de: "Defekte Links beheben", en: "Fix broken links" },
    },
    {
        key: "technical-cookie-flags",
        text: {
            de: "Cookies mit den Attributen Secure und HttpOnly absichern, wo es passt, und SameSite=None nur zusammen mit Secure verwenden.",
            en: "Protect cookies with the Secure and HttpOnly attributes where they fit, and use SameSite=None only together with Secure.",
        },
        title: { de: "Cookie-Eigenschaften prüfen", en: "Check cookie attributes" },
    },
    {
        key: "seo-structured-data",
        text: {
            de: "Strukturierte Daten als gültiges JSON-LD schreiben, jedem Eintrag einen Typ geben und die Pflichtangaben ergänzen, die Google für den Typ nennt.",
            en: "Write structured data as valid JSON-LD, give every entry a type, and add the required properties that Google names for the type.",
        },
        title: { de: "Strukturierte Daten korrigieren", en: "Fix structured data" },
    },
    {
        key: "seo-hreflang",
        text: {
            de: "Die Sprachangaben (hreflang) auf allen Sprachfassungen gleich ausgeben: gültige Codes, jede Fassung nennt sich selbst und die anderen, und die anderen nennen sie zurück.",
            en: "Output the language annotations (hreflang) the same on all language versions: valid codes, every version names itself and the others, and the others name it back.",
        },
        title: { de: "Sprachangaben korrigieren", en: "Fix language annotations" },
    },
    {
        key: "seo-sitemap",
        text: {
            de: "Die Sitemap neu erzeugen, sodass sie nur Seiten nennt, die mit Status 200 antworten, und jede Seite aus der Navigation aufnehmen.",
            en: "Regenerate the sitemap so it lists only pages that answer with status 200, and add every page from the navigation.",
        },
        title: { de: "Sitemap erneuern", en: "Renew the sitemap" },
    },
    {
        key: "seo-default-content",
        text: {
            de: "Test-, Beispiel- und Platzhalterseiten löschen oder per noindex aus dem Index nehmen und aus der Sitemap entfernen.",
            en: "Delete test, sample and placeholder pages, or take them out of the index with noindex, and remove them from the sitemap.",
        },
        title: { de: "Test- und Standardseiten entfernen", en: "Remove test and default pages" },
    },
    {
        key: "technical-basics",
        text: {
            de: "Sicherheits-Header setzen, Weiterleitungen auf einen Schritt kürzen, Komprimierung einschalten und Canonical-, Sprach- und Indexierungsangaben ergänzen oder berichtigen.",
            en: "Set security headers, shorten redirects to one step, turn on compression, and add or correct the canonical, language and indexing details.",
        },
        title: { de: "Technische Grundlagen prüfen", en: "Check the technical basics" },
    },
    {
        key: "technical-hardening",
        text: {
            de: "Die Content-Security-Policy als erzwingenden Header schärfen, fremde statische Skripte und Stylesheets mit Subresource Integrity einbinden, Links mit `target=_blank` mit `rel`-Schutz versehen und die optionalen Isolations-Header setzen, wo sie passen.",
            en: "Tighten the Content-Security-Policy as an enforcing header, include third-party static scripts and stylesheets with Subresource Integrity, protect links with `target=_blank` through `rel` and set the optional isolation headers where they fit.",
        },
        title: { de: "Schutz vor eingebetteten Inhalten und fremden Skripten ergänzen", en: "Add protection against embedded content and third-party scripts" },
    },
    {
        key: "technical-scripts",
        text: {
            de: "Zugangsdaten aus ausgelieferten Skripten entfernen und beim Anbieter widerrufen. Source Maps nicht in Produktion ausliefern oder die Map-Adressen sperren.",
            en: "Remove credentials from delivered scripts and revoke them with the provider. Do not ship source maps in production or block their addresses.",
        },
        title: { de: "Ausgelieferte Skripte auf Zugangsdaten prüfen", en: "Check delivered scripts for credentials" },
    },
    {
        key: "technical-domain-records",
        text: {
            de: "Beim DNS-Anbieter einen CAA-Eintrag für die Zertifizierungsstelle anlegen und, wo der Anbieter es anbietet, DNSSEC einschalten.",
            en: "At the DNS provider, add a CAA record for the certificate authority and, where the provider offers it, turn on DNSSEC.",
        },
        title: { de: "Domain-Einträge im DNS ergänzen", en: "Complete the domain's DNS records" },
    },
    {
        key: "technical-mail-transport",
        text: {
            de: "Beim DNS-Anbieter einen MTA-STS-Eintrag samt Richtliniendatei und einen TLS-RPT-Eintrag anlegen, damit E-Mails an die Domain nur verschlüsselt zugestellt werden und Fehler gemeldet werden.",
            en: "At the DNS provider, add an MTA-STS record with its policy file and a TLS-RPT record, so e-mail to the domain is delivered only encrypted and failures are reported.",
        },
        title: { de: "Verschlüsselte Zustellung von E-Mails absichern", en: "Secure the encrypted delivery of e-mail" },
    },
    {
        key: "technical-tls",
        text: {
            de: "Am Server TLS 1.3 einschalten und, wo die Software es erlaubt, die hybride Gruppe X25519MLKEM768 für den Schlüsselaustausch zulassen. Zertifikate mit Schlüsseln unter 2048 Bit oder mit SHA-1 erneuern.",
            en: "Turn on TLS 1.3 on the server and, where the software allows it, allow the hybrid group X25519MLKEM768 for the key exchange. Renew certificates with keys under 2048 bits or with SHA-1.",
        },
        title: { de: "Verschlüsselung der Verbindung zukunftsfest machen", en: "Make the connection's encryption future-proof" },
    },
    {
        key: "technical-libraries",
        text: {
            de: "Geladene JavaScript-Bibliotheken auf die aktuelle Version aktualisieren und die Seiten danach im Browser prüfen.",
            en: "Update loaded JavaScript libraries to the current version and check the pages in a browser afterwards.",
        },
        title: { de: "JavaScript-Bibliotheken aktualisieren", en: "Update JavaScript libraries" },
    },
    {
        key: "technical-security-txt",
        text: {
            de: "Unter /.well-known/security.txt eine Datei mit Kontaktadresse und Ablaufdatum bereitstellen und das Datum vor Ablauf erneuern, damit Hinweise auf Sicherheitslücken ankommen.",
            en: "Provide a file with a contact address and an expiry date at /.well-known/security.txt and renew the date before it passes, so reports of security flaws arrive.",
        },
        title: { de: "security.txt bereitstellen", en: "Provide a security.txt" },
    },
    {
        key: "ai-readable",
        text: {
            de: "Den Text der Startseite in das ausgelieferte HTML schreiben, Seiten, die in Suche und KI-Antworten erscheinen sollen, von `noindex` und `nosnippet` befreien und eine Anfrage nach Markdown nicht mit einem Fehler beantworten.",
            en: "Write the start page's text into the HTML that is sent, free the pages that should appear in search and AI answers from `noindex` and `nosnippet`, and do not answer a request for Markdown with an error.",
        },
        title: { de: "Inhalte für KI-Assistenten lesbar machen", en: "Make the content readable for AI assistants" },
    },
    {
        key: "ai-agent-files",
        text: {
            de: "Eine Datei für KI-Agenten, die nicht dem Standard entspricht, reparieren oder entfernen, und einen Schlüssel oder ein Token, das in einer solchen Datei steht, sofort beim Anbieter widerrufen und durch einen neuen ersetzen.",
            en: "Repair or remove a file for AI agents that does not match its standard, and revoke at once a key or token that is in such a file with its provider and replace it with a new one.",
        },
        title: { de: "Dateien für KI-Agenten in Ordnung bringen", en: "Put the files for AI agents in order" },
    },
    {
        key: "ai-rights",
        text: {
            de: "Entscheiden, ob die Inhalte für das Training von KI genutzt werden dürfen, und diese Angabe in robots.txt, Headern und der Datei tdmrep.json gleich ausgeben. Die rechtliche Wirkung eines Vorbehalts klärt eine Anwältin oder ein Anwalt.",
            en: "Decide whether the content may be used for training AI and output that statement the same in robots.txt, headers and the tdmrep.json file. The legal effect of a reservation is for a lawyer to clarify.",
        },
        title: { de: "Angaben zum KI-Training widerspruchsfrei machen", en: "Make the statements about AI training consistent" },
    },
];

const steps: ReadonlyArray<StepDefinition> = [...consentSteps, ...legalSteps, ...shopSteps, ...a11ySteps, ...performanceSteps, ...searchAndTechnicalSteps];

export default steps;
