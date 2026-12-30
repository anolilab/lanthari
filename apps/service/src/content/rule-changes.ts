/**
 * The rule changes customers see (plan 009, Part 15). One entry per change to what a check reports: a rule added,
 * tightened, relaxed or removed. Newest first. Add an entry in the same change that bumps the engine's rules version; the
 * `/ruleset-changes` page and the link from a run whose rules version changed read this list.
 */
export interface RuleChange {
    /** What the change means for the findings of a site that was checked before it. */
    effect: string;
    /** ISO date, the day the change went live. */
    date: string;
    /** The change in one short sentence, for the lists where the full summary does not fit. */
    headline: string;
    /** The rule it concerns, or `null` for a change to the rule set as a whole. */
    ruleId: string | null;
    /** What changed, in a sentence a site owner understands. */
    summary: string;
    /** The rules version that carries the change. */
    version: number;
}

/** The rules version the service runs today. The newest entry below is for this version. */
export const CURRENT_RULES_VERSION = 69;

export const RULE_CHANGES: readonly RuleChange[] = [
    {
        date: "2026-12-30",
        headline: "Neu sind vier Prüfungen der Rechtsseiten: eine Umsatzsteuer-Identifikationsnummer in falscher Form, das alte Teledienstegesetz oder der alte Mediendienste-Staatsvertrag im Impressum und nicht ausgefüllte Vorlagentexte.",
        effect: "Die vier Prüfungen können ab der ersten Prüfung nach der Umstellung erscheinen, auch wenn sich an der Website nichts geändert hat. Die Prüfungen zur Nummer und zu Vorlagentexten haben die Dringlichkeit mittel, die zu den alten Gesetzesnamen niedrig. Vorlagentexte in der Datenschutzerklärung werden bei Websites aus Deutschland und Österreich gemeldet, die drei anderen nur bei Websites aus Deutschland. Hat die Nummer im Impressum die falsche Form, entfällt die bisherige Frage, ob es eine gibt. Weil die Regeln sich ändern, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: null,
        summary:
            "Eine deutsche Umsatzsteuer-Identifikationsnummer besteht aus DE und neun Ziffern. Die Prüfung vergleicht nur diese Form und fragt nicht nach, ob die Nummer vergeben ist. Das Teledienstegesetz und der Mediendienste-Staatsvertrag sind seit dem 1. März 2007 aufgehoben, ein geschichtlicher Hinweis darauf löst keinen Befund aus. Als Vorlagentext zählen nur eindeutige Stellen wie „[hier eintragen]“ oder „Max Mustermann“, nicht jede eckige Klammer. Es bleibt eine Schlagwortsuche und keine Rechtsprüfung.",
        version: 69,
    },
    {
        date: "2026-12-29",
        headline: "Der Hinweis zu veralteten Bibliotheken kennt jetzt 28 Bibliotheken und nennt veröffentlichte Sicherheitslücken.",
        effect: "Es kommt keine Prüfung hinzu, und die Dringlichkeit bleibt niedrig. Der Hinweis kann neu erscheinen, wenn die Startseite zum Beispiel eine alte Version von jQuery UI, Lodash, Moment.js, Handlebars oder Next.js lädt, und auch bei Bootstrap 3.4.1. Bei jQuery, Bootstrap und AngularJS nennt der Text zusätzlich die Lücken. Weil die Regeln sich ändern, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: "technical-outdated-library",
        summary:
            "Viele Bibliotheken nennen ihre Version selbst, sobald sie im Browser laufen. Die Prüfung liest diese Angabe jetzt bei 28 statt drei Bibliotheken und vergleicht sie mit einem Auszug der GitHub Advisory Database (CC BY 4.0, Stand 29. Dezember 2026), der im Regelwerk liegt. Während einer Prüfung wird dafür kein fremder Dienst gefragt. Lücken mit niedriger Einstufung und zurückgezogene Einträge lässt der Auszug weg. Eine veröffentlichte Lücke heißt nicht, dass die Website angreifbar ist: Das hängt davon ab, wie sie die Bibliothek nutzt.",
        version: 68,
    },
    {
        date: "2026-12-29",
        headline: "Der Hinweis zu veralteten Bibliotheken liest die Version jetzt auch aus der laufenden Seite.",
        effect: "Es kommt keine Prüfung hinzu, und die Dringlichkeit bleibt niedrig. Der Hinweis kann neu erscheinen, wenn eine alte Version von jQuery, Bootstrap oder AngularJS in einem gebündelten Skript steckt oder ihre Adresse keine Version nennt. Er kann wegfallen, wenn nur ein Parameter wie ?ver= eine alte Version nannte und die Seite selbst eine aktuelle angibt. Weil die Regeln sich ändern, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: "technical-outdated-library",
        summary:
            "Bisher erkannte die Prüfung eine Bibliothek nur an der Adresse ihres Skripts oder Stylesheets. jQuery, Bootstrap und AngularJS nennen ihre Version aber auch selbst, sobald sie geladen sind. Diese Angabe liest die Prüfung jetzt beim ersten Laden der Startseite im Browser, ohne etwas auf der Seite zu verändern. Die Adresse bleibt die zweite Quelle, auch wenn kein Browser lief. Eine Bibliothek, die ein Bundle ganz für sich behält, nennt keine Version und wird weiterhin nicht gefunden.",
        version: 67,
    },
    {
        date: "2026-12-29",
        headline: "Neu sind drei Prüfungen der Einwilligung: TCF-Zeichenketten mit Einwilligungen vor der Auswahl oder nach dem Ablehnen und Aufrufe von Fingerprinting-Schnittstellen vor der Auswahl.",
        effect: "Die beiden Prüfungen zur TCF-Zeichenkette haben die Dringlichkeit hoch, die Prüfung zu Fingerprinting-Schnittstellen mittel. Sie erscheinen ab der ersten Prüfung nach der Umstellung, auch wenn sich an der Website nichts geändert hat. Die Prüfung liest die Zeichenkette im Browser und speichert sie nicht im Bericht. Sie sagt nicht, ob ein Besucher wiedererkannt wurde. Weil die Regeln sich ändern, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: null,
        summary:
            "Die Prüfung liest die TCF-Zeichenkette aus Cookies und lokalem Speicher der Startseite und zählt die Zwecke und Anbieter, denen sie zustimmt. Eine Zeichenkette mit Einwilligungen vor jeder Auswahl oder nach dem Ablehnen erscheint als Befund. Zusätzlich zählt ein vor dem Laden der Seite eingesetzter Wächter Aufrufe von canvas.toDataURL und die Erzeugung eines Audio-Kontexts vor jeder Auswahl. Er speichert keine Aufrufwerte und blockiert nichts. Die Prüfung nennt nur Zahlen und sagt nicht, ob eine Wiedererkennung stattfand.",
        version: 66,
    },
    {
        date: "2026-12-29",
        headline: "Neu sind zwei Prüfungen ausgelieferter Skripte: mögliche Zugangsdaten in Skripten und in Produktion erreichbare Source Maps.",
        effect: "Die Prüfung auf mögliche Zugangsdaten hat bei bekannten Schlüsselformaten die Dringlichkeit hoch und bei benannten Zuweisungen wie einem Passwort- oder API-Schlüssel-Wert mittel. Die Prüfung auf erreichbare Source Maps hat die Dringlichkeit niedrig. Externe gleichursprüngliche Skripte liest die Prüfung nur bei bestätigten Websites, Inline-Skripte auf der Startseite auch bei der kostenlosen Prüfung. Werte werden nie gespeichert oder ausgegeben. Beide Prüfungen können ab der ersten Prüfung nach der Umstellung erscheinen. Weil die Regeln sich ändern, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: null,
        summary:
            "Die Prüfung liest die Skripte der Startseite auf bekannte Schlüssel- und Tokenformate und auf benannte Zuweisungen, deren Wert nicht wie ein Platzhalter aussieht. Gemeldet werden nur Datei, Zeile und Art des Musters, nie ein Teil des Werts. Bei bestätigten Websites liest sie dafür höchstens acht gleichursprüngliche Skripte und fragt für die Source-Map-Suche höchstens fünf Map-Adressen ab, jeweils ohne Weiterleitung und bis 256 KiB. Eine erreichbare Source Map, die als JSON eine Version und Quelldateien nennt, erscheint als niedriger Hinweis. Fremde Hosts werden nicht abgefragt.",
        version: 65,
    },
    {
        date: "2026-12-29",
        headline: "Neu sind vier Hinweise zur Härtung der Startseite: eine schwache oder nur beobachtende Content-Security-Policy, fremde Skripte ohne Integritätsprüfung, Links in neuen Tabs ohne noopener und fehlende optionale Isolations-Header.",
        effect: "Die vier neuen Hinweise haben die Dringlichkeit niedrig und können ab der ersten Prüfung nach der Umstellung erscheinen, auch wenn sich an der Website nichts geändert hat. Sie sagen nicht, dass ein Angriff möglich ist. Eine vorhandene, aber nur als Report-Only gesendete Content-Security-Policy wird zusätzlich zum fehlenden Header gemeldet. Weil die Regeln sich ändern, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: null,
        summary:
            "Die Prüfung liest die Content-Security-Policy der Startseite und meldet, wenn nur die Report-Only-Fassung gesendet wird, wenn script-src und default-src fehlen oder wenn script-src auf unsichere Quellen wie unsafe-inline ohne Nonce oder Hash, unsafe-eval oder * vertraut. Fremde Skripte und Stylesheets, die ohne integrity-Attribut eingebunden sind, meldet sie als fehlende Integritätsprüfung. Links mit target=_blank ohne noopener oder noreferrer im rel-Attribut erscheinen als Härtungshinweis, wobei aktuelle Browser den neuen Tab ohnehin trennen. Fehlende Cross-Origin-Opener-Policy, Cross-Origin-Embedder-Policy und Cross-Origin-Resource-Policy erscheinen als optionale Isolations-Header. Die Hinweise nennen die betroffenen Adressen und wiederholen keine eingebetteten Inhalte.",
        version: 64,
    },
    {
        date: "2026-12-29",
        headline: "Neu ist ein Wartungshinweis für eine Startseite, die eine veraltete Version von jQuery, Bootstrap oder AngularJS lädt.",
        effect: "Der neue Hinweis hat die Dringlichkeit niedrig und erscheint höchstens je Bibliothek und Version auf der Startseite. Er kann ab der ersten Prüfung nach der Umstellung erscheinen, auch wenn sich an der Website nichts geändert hat. Er bewertet die Version als Wartungshinweis und behauptet nicht, dass eine Schwachstelle ausgenutzt werden kann. Weil die Regeln sich ändern, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: "technical-outdated-library",
        summary:
            "Die Prüfung liest die Adressen der Skripte und Stylesheets der Startseite und erkennt daran bekannte Bibliotheken mit Versionsangabe, etwa jquery-1.12.4.min.js, jquery.min.js?ver=3.3.7, bootstrap/4.3.0/bootstrap.min.css oder angular-1.8.2.min.js. Gemeldet werden nur Versionen unterhalb der bekannten Sicherheitskorrekturen von jQuery (3.5.0) und Bootstrap (3.4.1 und 4.3.1) sowie jede 1.x-Version von AngularJS, dessen Unterstützung 2022 endete. Andere Bibliotheken, aktuelle Versionen und Dateien, deren Name nur mit dem Bibliotheksnamen beginnt, meldet sie nicht.",
        version: 63,
    },
    {
        date: "2026-12-29",
        headline: "Der Hinweis zu gespeicherten Einträgen vor jedem Klick nennt, was die Open Cookie Database über den Namen eines Cookies sagt.",
        effect: "Es kommt kein Befund hinzu, und keine Dringlichkeit ändert sich. Der Text eines bestehenden Befunds zu einem Cookie nennt zusätzlich die Kategorie und den Anbieter aus der Open Cookie Database, wenn der Name dort steht, oder einen Strich, wenn nicht. Der Eintrag gilt nur dem Namen, nicht diesem Cookie, und sagt nicht, ob eine Einwilligung nötig ist. Weil die Regeln sich ändern, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: "consent-storage-before-click",
        summary:
            "Die Prüfung sieht sich vor einem Klick im Banner die Cookies an, die der Browser hält. Für den Namen eines Cookies schaut sie jetzt in der Open Cookie Database nach (Apache-2.0, Stand 27. November 2026), einer Liste, welche Kategorie und welcher Anbieter zu einem Cookie-Namen gehören. Namen wie lang oder uid kommen dort bei anderen Anbietern vor, deshalb steht im Text, dass der Eintrag den Namen betrifft und nicht beweist, wem dieses Cookie gehört. Die Kategorie ist keine rechtliche Einordnung: Auch ein Eintrag als Functional oder Necessary sagt nicht, ob eine Einwilligung nötig ist. Der Text weist die Quelle und die Lizenz der Liste ausdrücklich als Hinweis aus. Ein Cookie oder ein Wert wird nicht aus dem Speicher gelesen und die Liste nicht verlassen.",
        version: 62,
    },
    {
        date: "2026-12-28",
        headline: "Neu sind zwei Prüfungen zu veralteten Gesetzesnamen, nämlich zum EU-US Privacy Shield in der Datenschutzerklärung und zum Rundfunkstaatsvertrag im Impressum.",
        effect: "Die beiden neuen Prüfungen können ab der ersten Prüfung nach der Umstellung erscheinen, auch wenn sich an der Website nichts geändert hat. Beide haben eine niedrige Dringlichkeit. Das Privacy Shield wird nur bei Websites aus Deutschland und Österreich gemeldet, der Rundfunkstaatsvertrag nur bei Websites aus Deutschland. Ein Hinweis, dass das alte Abkommen oder der alte Staatsvertrag nicht mehr gilt, oder dass ein Nachfolger an seine Stelle getreten ist, löst keinen Befund aus. Weil die Regeln sich ändern, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: null,
        summary:
            "Das EU-US Privacy Shield wurde am 16. Juli 2020 vom Gerichtshof der Europäischen Union für ungültig erklärt, Nachfolger ist das EU-US Data Privacy Framework. Der Rundfunkstaatsvertrag wurde am 7. November 2020 vom Medienstaatsvertrag abgelöst, die Angabe des verantwortlichen Redakteurs steht heute in § 18 Abs. 2 MStV. Die Prüfung sucht in Textsätzen nach diesen alten Namen, wenn sie als geltende Rechtsgrundlage stehen, und lässt geschichtliche Erwähnungen aus. Es bleibt eine Schlagwortsuche und keine Rechtsprüfung.",
        version: 61,
    },
    {
        date: "2026-12-28",
        headline: "Die Prüfung liest Impressum und Datenschutzerklärung genauer und meldet deshalb weniger, was in Wahrheit auf der Seite steht.",
        effect: "Viele Hinweise der Rechtsseiten fallen weg, weil die Angabe jetzt gefunden wird, etwa bei Umlauten in alter Schreibweise, bei geschützten E-Mail-Adressen und bei einer gemeinsamen Seite für Impressum und Datenschutz. Bei einer solchen gemeinsamen Seite wird die Datenschutzerklärung jetzt mitgeprüft, dort können deshalb neue Hinweise erscheinen. Nennt eine Datenschutzerklärung eine Übermittlung in ein Drittland wie die USA, aber keine Garantie dafür, meldet die Prüfung das jetzt immer, bisher nur bei vorsichtigen Formulierungen. Neu gestellt werden auch zwei Fragen, zu automatisierten Entscheidungen und zur Pflicht, Daten bereitzustellen, wenn der Text dazu nichts sagt. Weil die Regeln sich ändern, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: null,
        summary:
            "Wir haben die Ergebnisse mit den Rechtsseiten von 127 Websites aus Deutschland, Österreich und anderen Ländern der EU verglichen und die Ursachen falscher Hinweise behoben. Die Prüfung erkennt jetzt auch Anschriften, Registernummern und Umsatzsteuer-Nummern aus Österreich und der Schweiz. Sie unterscheidet die Rechtsform des Anbieters von der einer Versicherung oder eines Bildnachweises, liest im Impressum keine Berufe mehr aus dem Menü und deutet „Kunden gewinnen“ nicht mehr als Hinweis auf Gewinnspiele. Bei Shops liest sie auch Widerrufsbelehrung, AGB und Versandseite, wenn sie nach Fristen und Lieferzeiten sucht. Es bleibt eine Textsuche und keine Rechtsprüfung.",
        version: 60,
    },
    {
        date: "2026-12-27",
        headline: "Neu sind zwei Prüfungen der Rechtsseiten, nämlich zum alten Gesetzesnamen TTDSG in der Datenschutzerklärung und zu einem Platzhalter statt der Umsatzsteuer-Identifikationsnummer im Impressum.",
        effect: "Die beiden neuen Prüfungen können ab der ersten Prüfung nach der Umstellung erscheinen, auch wenn sich an der Website nichts geändert hat. Der alte Gesetzesname hat eine niedrige Dringlichkeit, der Platzhalter eine mittlere. Beide erscheinen höchstens einmal je Website und nur bei Websites aus Deutschland. Eine Nummer wie DE123456789 zählte bisher als vorhandene Umsatzsteuer-Identifikationsnummer und wird jetzt als Platzhalter gemeldet. Weil die Regeln sich ändern, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: null,
        summary:
            "Das TTDSG heißt seit dem 14. Mai 2024 TDDDG, und § 25 zu Cookies hat seine Nummer behalten. Die Prüfung meldet den alten Namen in der Datenschutzerklärung. Steht der neue Name direkt daneben, etwa als Erklärung der Umbenennung, meldet sie ihn nicht. Im Impressum erkennt sie Nummern aus Vorlagen, also DE mit neun gleichen Ziffern, mit neunmal X oder mit einer einfachen Zahlenreihe. Ob eine andere Nummer gültig ist und wem sie gehört, prüft sie nicht. Beides liest sie aus Seiten, die sie ohnehin abruft.",
        version: 59,
    },
    {
        date: "2026-12-25",
        headline: "Neu sind drei Prüfungen zu den Attributen von Cookies, nämlich zu Secure, zu SameSite=None ohne Secure und zu HttpOnly bei Cookies, die nach Sitzung oder Anmeldung aussehen.",
        effect: "Die drei neuen Prüfungen können ab der ersten Prüfung nach der Umstellung erscheinen, auch wenn sich an der Website nichts geändert hat. Eigene Cookies ohne Secure sind ein einziger Befund je Website mit niedriger Dringlichkeit, oder mit mittlerer, wenn der Server ein Cookie ohne das Attribut setzt, dessen Name nach Sitzung oder Anmeldung aussieht. Die beiden anderen haben eine mittlere Dringlichkeit und erscheinen je Cookie. Weil die Regeln sich ändern, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: null,
        summary:
            "Die Prüfung liest die Attribute der Cookies, die der Browser auf der Startseite ohnehin sieht, vor einem Klick im Banner und nach dem Zustimmen. Sie sendet dafür keine weitere Anfrage. Ein Cookie, das die Startseite mit SameSite=None ohne Secure setzt, meldet sie nur, wenn der Browser es wirklich verworfen hat. Nach HttpOnly fragt sie nur bei Cookies, die der Server setzt, weil ein Skript dieses Attribut nicht vergeben kann. In den Bericht kommen nur die Namen der Cookies, nie ihre Werte.",
        version: 58,
    },
    {
        date: "2026-12-25",
        headline: "Neu sind ein Befund zu Bildern, die nicht laden, und zwei Fragen zu Werbeaussagen, nämlich zu Umweltaussagen wie „klimaneutral“ und zur Werbung mit einer Spitzenstellung wie „die Nr. 1“.",
        effect: "Die drei neuen Prüfungen können ab der ersten Prüfung nach der Umstellung erscheinen, auch wenn sich an der Website nichts geändert hat. Fehlende Bilder sind ein Befund mit mittlerer Dringlichkeit, einer je Seite. Die beiden Fragen haben eine niedrige Dringlichkeit und erscheinen höchstens einmal je Website. Weil die Regeln sich ändern, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: null,
        summary:
            "Auf den Seiten, deren Ladezeit gemessen wird, meldet die Prüfung Bilder, die im Browser leer bleiben und deren Adresse mit 404, 410 oder einem Serverfehler antwortet. Ein Bild, zu dem die Prüfung keinen Zugang bekommt oder das noch nicht geladen wurde, zählt nicht. Bei Websites aus Deutschland und Österreich sucht sie außerdem nach allgemeinen Umweltaussagen und nach Aussagen zu einer Spitzenstellung und fragt, womit sie sich belegen lassen. Anlass der ersten Frage sind die Nummern 4a und 4c im Anhang des UWG beider Länder, mit Übergangsregeln für Waren, die vor dem 27. September 2026 in Verkehr gebracht wurden. Rechtsseiten und Artikel werden ausgelassen. Die Prüfung findet nur Wörter und sagt nicht, dass eine Aussage falsch oder verboten ist.",
        version: 57,
    },
    {
        date: "2026-12-23",
        headline: "Die Gruppe „KI-Assistenten“ zeigt, wie die Startseite einer bestätigten Website antwortet, wenn sie unter dem Namen von KI-Crawlern abgerufen wird. Das ist eine Information und nie ein Befund.",
        effect: "Eine neue Zeile erscheint in der Gruppe „KI-Assistenten“ einer bestätigten Website, sobald der Besuch einmal stattgefunden hat, mit dem Datum des Besuchs und der Dringlichkeit „in Ordnung“. Sie sagt, welche der beiden Namen eingelassen oder abgewiesen wurden oder sich nicht beurteilen ließen. Ein Befund entsteht nie, und ein Besuch, der sich nicht beurteilen lässt, macht keine Prüfung zu einer teilweise geprüften. Die Zeile sagt auch, dass die Prüfung von einer anderen Adresse kommt als die echten Crawler, dass die Betreiber raten, ihren Crawler nach Namen und nach veröffentlichten Adressen zuzulassen, und dass eine Abweisung bei einer gut geschützten Website normal ist und nicht beweist, dass der echte Crawler ausgesperrt ist. Der Besuch findet nur bei bestätigten Websites statt, höchstens einmal in 30 Tagen. Dazwischen zeigt die Zeile das letzte Ergebnis mit seinem Datum. Die einmalige kostenlose Prüfung sendet nie eine dieser Anfragen. Weil die Regeln sich ändern, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: null,
        summary:
            "Als letzten Schritt ruft die Prüfung bei einer bestätigten Website die Startseite zusätzlich mit dem User-Agent von OAI-SearchBot (OpenAI) und PerplexityBot (Perplexity) ab, so wie die Betreiber ihn in ihrer Dokumentation nennen, und zum Vergleich mit dem eigenen Namen der Prüfung. Es sind höchstens vier Anfragen nacheinander, jede mit GET, ohne Weiterleitung und mit nur den ersten Bytes der Antwort. Die Anfragen kommen weiterhin von der Adresse der Prüfung und senden den geheimen Header der Prüfung nicht. Ein Name, den die robots.txt für die Startseite sperrt, wird nicht abgerufen, und bei einer nicht lesbaren robots.txt oder einer Website, die um Ruhe gebeten hat, gibt es keinen Besuch. Die Anfragen laufen im selben Zeitfenster wie die übrigen festen Adressen, zusammen sind es höchstens 30. Von jeder Antwort behält die Prüfung nur das Urteil. Es gibt keine Punktzahl.",
        version: 56,
    },
    {
        date: "2026-12-23",
        headline: "Die Gruppe „KI-Assistenten“ nennt auch, welche Dateien für KI-Agenten eine bestätigte Website hat, und meldet eine Datei, die nicht stimmt, einen Schlüssel in einer solchen Datei und eine Fähigkeit, die nicht zu ihrem Fingerabdruck passt.",
        effect: "Fünf neue Prüfungen erscheinen ab der ersten Prüfung einer bestätigten Website nach der Umstellung, auch wenn sich an der Website nichts geändert hat. Eine davon ist ein Hinweis mit der Dringlichkeit „in Ordnung“ und nennt in einer Zeile, welche Dateien und Angaben für KI-Agenten die Website hat, oder sagt, dass es keine gibt und nichts zu tun ist. Eine fehlende Datei ist nie ein Befund. Vier melden eine Beobachtung: eine Datei ist da und nicht gültig (niedrige Dringlichkeit), eine Angabe in der Beschreibung eines OAuth-Servers oder einer geschützten Ressource passt nicht zur Adresse der Datei (niedrig), eine Fähigkeit passt nicht zu dem Fingerabdruck, den ihr Verzeichnis nennt (niedrig), und in einer der abgerufenen Dateien steht etwas, das wie ein Schlüssel oder Token aussieht (mittlere Dringlichkeit). Eine Antwort, die kein JSON ist, eine HTML-Seite, ein Fehlerobjekt, das viele Websites für jede Adresse zurückgeben, oder eine Weiterleitung zählt als nicht vorhanden. Was die Prüfung nicht beurteilen konnte, steht unter „nicht geprüft“, und ein früherer Befund bleibt dann offen. Für Shops fragt die Prüfung zusätzlich die Dateien der Protokolle UCP und ACP ab. Erkennt eine spätere Prüfung die Website nicht mehr als Shop, bleibt ein früherer Befund zu diesen beiden Dateien offen. Die Gruppe läuft nur für bestätigte Websites. Die kostenlose Prüfung sendet keine dieser Anfragen und zeigt keine Zeile dazu. Weil die Regeln sich ändern, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: null,
        summary:
            "Die Prüfung fragt bei bestätigten Websites sechs weitere feste Adressen ab, alle unter /.well-known/: api-catalog (RFC 9727), oauth-authorization-server (RFC 8414), oauth-protected-resource (RFC 9728), ai-catalog.json (der KI-Katalog, über den MCP-Server gefunden werden), agent-card.json (die Visitenkarte eines A2A-Agenten) und agent-skills/index.json (das Verzeichnis von Agenten-Fähigkeiten). Bei einem Shop kommen ucp und acp.json dazu, bei einem Verzeichnis mit Fingerabdrücken höchstens drei der darin genannten Dateien auf derselben Website. Die Prüfung liest außerdem auf der Startseite, die sie ohnehin hat, ob ein Formular mit dem WebMCP-Attribut toolname ein Werkzeug für Agenten anbietet. Es sind höchstens elf Anfragen mehr, und zusammen mit den anderen Anfragen an feste Adressen höchstens 26, im selben Zeitfenster wie bisher. Von jeder Antwort behält die Prüfung nur das Urteil. Es gibt keine Punktzahl.",
        version: 55,
    },
    {
        date: "2026-12-23",
        headline: "Neue Gruppe „KI-Assistenten“ für bestätigte Websites: Ist der Text der Startseite ohne Skript lesbar, erlauben Seiten Textauszüge, was sagt die Website zum Training von KI, und gibt es eine llms.txt oder eine Markdown-Fassung.",
        effect: "Sechs neue Prüfungen erscheinen ab der ersten Prüfung einer bestätigten Website nach der Umstellung, auch wenn sich an der Website nichts geändert hat. Fünf melden eine Beobachtung, meist mit niedriger Dringlichkeit: Der Text der Startseite entsteht erst durch ein Skript, die Startseite trägt `noindex` (mittlere Dringlichkeit), sie oder eine Seite der Navigation trägt `nosnippet` oder `max-snippet:0`, zwei ausdrückliche Angaben zum Training von KI zeigen in verschiedene Richtungen, eine vorhandene llms.txt beginnt nicht mit der Überschrift, die das Format verlangt, und eine Anfrage nach Markdown wird mit einem Fehlerstatus beantwortet, obwohl die Seite sonst abrufbar ist. Die sechste ist ein Hinweis mit der Dringlichkeit „in Ordnung“ und nennt, welche ausdrücklichen Angaben zum Training von KI die Website macht. Eine fehlende llms.txt, eine fehlende Markdown-Fassung und eine fehlende Angabe zum Training sind nie ein Befund. Was die Prüfung nicht beurteilen konnte, steht unter „nicht geprüft“, und ein früherer Befund bleibt dann offen. Die Gruppe läuft nur für bestätigte Websites. Die kostenlose Prüfung sendet keine dieser Anfragen und zeigt keine Zeile dazu. Weil die Regeln sich ändern, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: null,
        summary:
            "Die Prüfung fragt bei bestätigten Websites nach der Datei /llms.txt, der Datei /.well-known/tdmrep.json und der Startseite mit dem Header Accept: text/markdown, also drei Anfragen mehr, in demselben Zeitfenster wie die Suche nach abrufbaren Dateien. Sie vergleicht den Text der Startseite im Browser mit dem im HTML, liest die Angaben zur Indexierung und zu Textauszügen und ordnet die ausdrücklichen Angaben zum KI-Training (Content-Signal, Content-Usage, tdm-reservation, Sperren einzelner Crawler in der robots.txt) ein, ohne zu sagen, ob ein Vorbehalt rechtlich wirksam ist: Der Bundesgerichtshof hat dem Gerichtshof der Europäischen Union am 17. Dezember 2026 die Frage vorgelegt, was maschinenlesbar heißt (I ZR 281/25). Es gibt keine Punktzahl.",
        version: 54,
    },
    {
        date: "2026-12-21",
        headline: "Fünf Formulierungen in den Regeltexten sind genauer gefasst: das Ende der EU-Plattform zur Online-Streitbeilegung, die Konformitätsvermutung bei der Barrierefreiheit, Warnhinweise zur Produktsicherheit und die Rücknahme von Altbatterien.",
        effect: "Es kommt kein Befund hinzu, und keine Schwelle ändert sich. Nur der Text einzelner Beobachtungen und Hinweise ist an den Wortlaut der Vorschriften angepasst. Weil die Regeln sich ändern, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: null,
        summary:
            "Die Plattform zur Online-Streitbeilegung nahm seit dem 20. März 2025 keine Beschwerden mehr an, die Verordnung (EU) Nr. 524/2013 ist seit dem 20. Juli 2025 aufgehoben. Bei der Barrierefreiheit nennen weder das BFSG noch das BaFG eine Norm, nach § 4 BFSG und § 5 BaFG wird die Erfüllung aber vermutet, wenn harmonisierte Normen eingehalten werden. Warnhinweise und Sicherheitsinformationen sind auf dem Produkt oder der Verpackung anzubringen oder in einer Begleitunterlage beizufügen, in einer Sprache, die der Mitgliedstaat festlegt. Die Rücknahme von Altbatterien richtet sich nach Art. 62 Abs. 1, 2 und 4 der Verordnung (EU) 2023/1542, und § 14 Abs. 2 BattDG verlangt geeignete Rückgabemöglichkeiten in zumutbarer Entfernung bei Geräte- und LV-Batterien.",
        version: 53,
    },
    {
        date: "2026-12-21",
        headline: "Die Fragen zur Produktsicherheit, zur WEEE-Registrierungsnummer, zum Alterscheck bei Tabakwaren, zu Abos und zur Herkunft von Bewertungen sind jetzt je eine feste Frage je Website, die ihre Beispielseite nennt.",
        effect: "Es kommt kein Befund hinzu, und keine Schwelle ändert sich. Bisher gehörte die Adresse der Beispielseite zur Kennung der Frage: Wählte eine spätere Prüfung eine andere Beispielseite, weil sie Seiten in anderer Reihenfolge las, stand dieselbe Frage zweimal im Bericht, oder eine bearbeitete Frage galt als erledigt, ohne dass sich an der Website etwas geändert hatte. Jetzt bleibt es dieselbe Frage, die Beispielseite ist die erste in der Reihenfolge der Adressen, und die Frage gilt erst als erledigt, wenn eine Prüfung diese Seite wieder gelesen hat und die Frage nicht mehr stellt. Eine Einordnung, die jemand bei einer dieser Fragen gesetzt hat, gehört zur bisherigen Fassung: Die Frage erscheint einmal neu und muss neu eingeordnet werden. Weil die Regeln sich ändern, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: null,
        summary:
            "Die Beispielseite steht weiterhin im Text der Frage, aber nicht mehr als Teil ihrer Kennung. Es ist die erste Seite in der Reihenfolge der Adressen, nicht die zuerst gelesene, und das Ergebnis nennt diese Seite, damit eine Prüfung, die sie nicht gelesen hat, die Frage nicht als erledigt wertet.",
        version: 52,
    },
    {
        date: "2026-12-21",
        headline: "Neue Beobachtungen zu den DNS-Einträgen der Domain (CAA, MTA-STS, TLS-RPT, DNSSEC) und zur Verschlüsselung der Verbindung (TLS 1.3, hybrider Schlüsselaustausch gegen Quantencomputer, Schlüssel und Signaturen des Zertifikats).",
        effect: "Vierzehn neue Prüfungen erscheinen ab der ersten Prüfung nach der Umstellung, auch wenn sich an der Website nichts geändert hat. Acht davon melden eine Beobachtung mit niedriger Dringlichkeit, in allen drei Rechtsräumen: kein CAA-Eintrag, kein MTA-STS-Eintrag bei einer Domain mit Mailservern, kein TLS-RPT-Eintrag neben einem MTA-STS-Eintrag, kein DS-Eintrag für DNSSEC, ein veralteter DNSSEC-Algorithmus, TLS 1.2 statt TLS 1.3, bei TLS 1.3 keine hybride Gruppe ausgehandelt, und ein Zertifikat mit einem Schlüssel unter 2048 Bit oder einer SHA-1-Signatur. Die übrigen sechs sind Hinweise mit der Dringlichkeit „in Ordnung“ und nennen, was gefunden wurde, zum Beispiel den Algorithmus des Zertifikats mit dem Hinweis, dass Zertifikate gegen Quantencomputer für öffentliche Websites noch nicht verfügbar sind. Wo eine Abfrage keine Antwort lieferte, steht die Prüfung unter „nicht geprüft“ und nie unter „fehlt“. Das gilt auch für die DNSSEC-Prüfung der einmaligen kostenlosen Prüfung, die den DS-Eintrag nicht abfragt. Der Austausch der Verbindung wird bei diesem Abruf gelesen: ausgehandelt oder nicht ausgehandelt gilt nur für ihn.",
        ruleId: null,
        summary:
            "Die Prüfung liest jetzt die CAA-, MTA-STS-, TLS-RPT- und DS-Einträge der Domain. Den DS-Eintrag fragt sie nur bei den Prüfungen im Dienst ab, nicht bei der einmaligen kostenlosen, zuerst bei Cloudflare und nur dann bei Google, wenn Cloudflare keine Antwort gibt, nur nach der registrierbaren Domain, weil das normale DNS ihn nicht liefern kann. Aus der Verbindung zur Startseite, die die Prüfung ohnehin aufbaut, liest sie die ausgehandelte Gruppe für den Schlüsselaustausch und Schlüssel und Signaturen der Zertifikatskette. Es kommt keine zusätzliche Verbindung zur Website hinzu, und die Richtliniendatei von MTA-STS wird nicht abgerufen. Quellen sind die RFCs 8659, 8461, 8460, 4033 und 4034, die Listen der IANA, RFC 10024 und die Baseline Requirements des CA/Browser Forum, Stand 21. Dezember 2026.",
        version: 51,
    },
    {
        date: "2026-12-21",
        headline: "Drei neue Fragen an Shops: nach dem Energielabel, nach der Faserzusammensetzung von Textilerzeugnissen und nach den Informationen über Altbatterien, jeweils nur wenn eine Produktseite einen Anlass zeigt.",
        effect: "Es kommen drei Fragen an die Betreiberin oder den Betreiber hinzu, kein Befund, und keine bestehende Regel ändert sich. Alle drei gelten nur für Shops, die Waren versenden, und erscheinen nur, wenn eine gelesene Produktseite nach ihrer Überschrift, dem Namen in den strukturierten Daten oder ihrer Adresse ein Produkt der jeweiligen Gruppe nennt. Ein Wort im Fließtext einer Seite löst nichts aus. Als Produktseite gilt eine Seite mit Preis und Warenkorb-Schaltfläche, die kein Ratgeber oder Blogbeitrag ist und nicht mehrere Produkte auflistet. Die Wortlisten sind klein und bewusst eng, trotzdem kann die Prüfung in Einzelfällen auch eine Zubehörseite, einen Ratgeber mit Preis oder eine Kategorieseite mit nur einer Kachel erfassen. Die Frage nennt die Seite und den Namen des Produkts, sodass sich ein solcher Fall leicht ablehnen lässt. Sie gilt dem Shop und nicht einer einzelnen Seite: Bei einer späteren Prüfung bleibt es dieselbe Frage, auch wenn eine andere Produktseite als Beispiel genannt wird. Wurde keine Produktseite gelesen, stehen sie unter „nicht geprüft“. Erstens „Frage zum Energielabel und zum Produktdatenblatt im Angebot“ (Deutschland und Österreich): für Fernseher und Monitore, Waschmaschinen, Leuchtmittel, Kühl- und Gefriergeräte, Geschirrspüler, Wäschetrockner, Smartphones und Tablets, Backöfen und Dunstabzugshauben und Autoreifen. Sie nennt, auf wie vielen dieser Seiten im Text der Seite ohne die Elemente für Navigation und Fußzeile ein Wort für das Energielabel, die Energieeffizienzklasse, das Produktdatenblatt oder die Reifenkennzeichnung steht. Ein Label, das nur als Bild eingebunden ist, wird nicht gelesen. Zweitens „Frage zur Angabe der Faserzusammensetzung bei Textilerzeugnissen im Angebot“ (Deutschland und Österreich): für Kleidung, Stoffe und Heimtextilien. Sie nennt, auf wie vielen dieser Seiten eine Zahl mit einem Fasernamen, etwa „95 % Baumwolle“, und ein Wort für die Zusammensetzung steht. Drittens „Frage zu den Informationen über Altbatterien beim Verkauf von Batterien“ (nur Deutschland): für Produktseiten, die nach Überschrift, Namen oder Adresse eine Batterie oder einen Akku nennen. Sie nennt, auf wie vielen der gelesenen Seiten, Fußzeile und Rechtstexte eingeschlossen, ein Wort für Altbatterien, ihre Rückgabe oder die Batterieverordnung steht. Die Informationen dürfen der Warensendung auch beiliegen, ein fehlendes Wort zeigt also keinen Mangel. Die Regeln stellen fest, was eine Suche im Text findet, und sagen nicht, ob etwas fehlt oder richtig ist. Für eine Website mit dem Rechtsraum Schweiz werden alle drei nicht ausgeführt und stehen unter „nicht anwendbar“, die Batteriefrage auch für Österreich. Das sagt nicht, dass dort keine Pflicht besteht, sondern, dass die entsprechenden Vorschriften nicht gelesen wurden. Bei der Batteriefrage nennt der Bericht den Grund genauer: Die Pflicht für die eigene Internetseite steht in einem deutschen Gesetz. Für Österreich steht dort zusätzlich, dass die Verordnung unmittelbar gilt und das österreichische Gesetz nicht gelesen wurde. Die Angabe des Betreibers, dass die Website Personen in der EU angeboten wird, schaltet nur die Prüfungen nach der DSGVO zu, nicht diese. Weil die Regeln sich ändern, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: null,
        summary:
            "Händler zeigen nach Art. 5 Abs. 1 der Verordnung (EU) 2017/1369 das Energielabel von Produkten, die ein delegierter Rechtsakt erfasst, auch im Online-Fernabsatz und stellen das Produktdatenblatt zur Verfügung. Nach Art. 16 Abs. 1 der Verordnung (EU) 1007/2011 muss die Faserzusammensetzung eines Textilerzeugnisses für Verbraucher vor dem Kauf deutlich sichtbar sein, auch beim Kauf im Internet. Nach § 24 Abs. 3 BattDG geben Händler, die Batterien im Fernabsatz an Endnutzer abgeben, die Informationen nach Art. 74 der Verordnung (EU) 2023/1542 leicht auffindbar auf der Internetseite oder legen sie der Sendung bei. Die Prüfung fragt bei Shops mit entsprechenden Produkten, ob das der Fall ist.",
        version: 50,
    },
    {
        date: "2026-12-21",
        headline: "Die Prüfung des Domain-Ablaufs liest die Domain nach der Public Suffix List: Websites auf geteilten Hosting-Namen bekommen keinen Hinweis mehr.",
        effect: "Bei einer Website unter einem geteilten Namen wie meineseite.github.io oder meineseite.netlify.app entfällt der Hinweis „Die Domain läuft bald ab“, der bisher das Ablaufdatum des Anbieters nannte. Bei einer Domain unter Endungen wie example.co.uk oder example.nom.es wird nun die richtige Domain beim Register abgefragt, nicht mehr deren Endung. Ein Hinweis kann also neu erscheinen oder wegfallen. Alle anderen Befunde bleiben, wie sie waren.",
        ruleId: "technical-domain-expiry",
        summary:
            "Die Prüfung fragt das Register nach dem Ablaufdatum der Domain der Website. Bisher wurde die Domain aus den letzten zwei Namensteilen geraten, mit einer kurzen Liste bekannter Endungen. Jetzt gilt die Public Suffix List: Die Domain ist die öffentliche Endung plus ein Namensteil. Eine Website unter einem geteilten Namen wie github.io oder netlify.app gehört dem Anbieter und nicht dem Betreiber. Das Ablaufdatum des Registers wäre das des Anbieters und sagt nichts über die Website. Für sie gibt es keinen Hinweis und keine Abfrage.",
        version: 49,
    },
    {
        date: "2026-12-21",
        headline: "Eine neue Beobachtung, wenn die Website das Widget eines Anbieters von Overlay-Tools für Barrierefreiheit lädt, und vier neue Beobachtungen zur Seite mit den Informationen zur Barrierefreiheit.",
        effect: "Fünf neue Prüfungen erscheinen ab der ersten Prüfung nach der Umstellung, auch wenn sich an der Website nichts geändert hat. Erstens „Ein Overlay-Widget für Barrierefreiheit wurde gefunden“ (niedrige Dringlichkeit, für Websites jedes Rechtsraums): Die Prüfung erscheint, wenn eine gelesene Seite die Adresse des Widgets von accessiBe, UserWay, AudioEye, EqualWeb oder Recite Me enthält (in einem Skript, einem Frame oder einem Skript, das die Adresse aus einem Text lädt), oder wenn der Browser vor jedem Klick einen Host dieser Anbieter gesehen hat. Ein Datenblock (zum Beispiel JSON oder ein Template) zählt nicht. Ein Skript, das ein Einwilligungswerkzeug mit seiner Kennzeichnung zurückhält, zählt, weil die Website das Widget nutzt, auch wenn die Prüfung vor dem Klick es dann nicht sieht. Ein Widget, das ohne eine solche Kennzeichnung erst nach einer Einwilligung geladen wird, sieht die Prüfung nicht, und dass keines gefunden wird, heißt nicht, dass keines geladen wird. Konnte die Startseite nicht gelesen werden oder hat der Browser sie vor dem Klick nicht erfasst und wurde sonst keines gefunden, steht die Prüfung unter „nicht geprüft“. Die Beobachtung sagt, was gesehen wurde, und gibt wieder, was die Bundesfachstelle Barrierefreiheit sowie das European Disability Forum mit der International Association of Accessibility Professionals über Overlays schreiben. Sie sagt nicht, dass die Website nicht barrierefrei ist oder dass das Widget schadet. Zweitens vier Beobachtungen zur Seite mit den Informationen zur Barrierefreiheit (niedrige Dringlichkeit, nur für Websites mit dem Rechtsraum Deutschland, wie die übrigen Regeln zu dieser Seite): Auf der Seite wurde per Textsuche kein Wort gefunden für „wie die Anforderungen erfüllt werden“ (Anlage 3 Nr. 1 Buchstabe c BFSG), für „bekannte Barrieren“, für „einen Weg, Barrieren zu melden“ und für „ein Beschwerde- oder Schlichtungsverfahren“. Die Wortlisten sind weit gefasst: Auch ein Wort wie Kontakt, eine E-Mail-Adresse, ein mailto- oder tel-Link, die Marktüberwachungsbehörde oder die Erklärung, die Website sei vollständig barrierefrei, zählt als Fund. Die drei letzten folgen dem Muster der Erklärung zur Barrierefreiheit öffentlicher Stellen des Bundes (§ 12b Abs. 2 BGG) und sagen ausdrücklich, dass das keine Pflicht eines privaten Anbieters nach dem BFSG ist. Gegen einen privaten Anbieter kann ein Verbraucher nach § 32 BFSG einen Antrag bei der Marktüberwachungsbehörde und nach § 34 BFSG einen Antrag bei der Schlichtungsstelle stellen, was der Text der letzten Regel nennt. Nur der Haupttext der Seite zählt, nicht Kopfzeile, Navigation und Fußzeile. Alle vier suchen nur Wörter auf der Seite und beurteilen nicht, ob die Angaben vollständig und richtig sind. Andere Seiten und Dokumente liest die Prüfung nicht. Wurde die Seite nicht gelesen, nur zum Teil, ist sie keine Webseite, hat sie zu wenig Text oder handelt nicht von Barrierefreiheit, wird sie erst durch ein Skript aufgebaut, verweist sie auf ein PDF- oder Word-Dokument zur Barrierefreiheit oder lief die Prüfung der Barrierefreiheit nicht, stehen sie unter „nicht geprüft“. Für Websites mit den Rechtsräumen Österreich und Schweiz erscheinen die vier unter „nicht anwendbar“. Weil die Regelversion sich ändert, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: null,
        summary:
            "Nach Aussage der Bundesfachstelle Barrierefreiheit können Overlay-Tools einen Webauftritt nicht vollumfänglich barrierefrei machen. Die Prüfung meldet jetzt, wenn eine Website die Adresse des Widgets eines bekannten Anbieters enthält, ohne ein Urteil über die Website. Außerdem sucht sie auf der Seite mit den Informationen zur Barrierefreiheit nach Wörtern dafür, wie die Dienstleistung die Anforderungen erfüllt (Anlage 3 Nr. 1 Buchstabe c BFSG), und nach den Teilen der Erklärung öffentlicher Stellen, die für private Anbieter nur ein Muster sind: bekannte Barrieren, ein Weg, sie zu melden, und ein Beschwerde- oder Schlichtungsverfahren.",
        version: 48,
    },
    {
        date: "2026-12-21",
        headline: "Die Hinweise unter „nicht geprüft“, wenn eine Bot-Abwehr die Prüfung abgewiesen oder gebremst hat, sagen bei einer bestätigten Website, wie sich die Prüfung durchlassen lässt: mit dem Header X-Lanthari-Check, dessen Wert in den Einstellungen der Website steht.",
        effect: "Es kommt kein Befund hinzu, und keine Regel beurteilt etwas anderes als vorher. Geändert haben sich die Gründe unter „nicht geprüft“, die eine Prüfseite gegen automatische Abrufe nennen und die Abweisung wegen zu vieler Anfragen: Sie erklären jetzt, dass die Prüfungen einer bestätigten Website den Header X-Lanthari-Check mit einem geheimen Wert senden, den die Betreiber in den Einstellungen der Website abrufen, und dass eine Regel in der Firewall oder Bot-Abwehr („Header hat diesen Wert: Bot-Prüfungen überspringen“) die Prüfung durchlässt, sofern die Bot-Abwehr solche Regeln erlaubt (der Bot Fight Mode der kostenlosen Stufe von Cloudflare lässt sich nicht überspringen), auch für die Browser-Besuche, die sich nicht mit dem User-Agent zu erkennen geben und von wechselnden Adressen kommen. Der Header geht nur über https an die bestätigte Adresse, mit oder ohne www, an keine andere Adresse und nicht nach einer Weiterleitung auf eine andere Adresse. Nicht jede Anfrage des Browsers trägt ihn. Für die einmalige kostenlose Prüfung sagen die Gründe, dass sie sich nicht durchlassen lässt. Ein früherer Bericht mit dem alten Text bleibt, wie er war. Weil die Regelversion sich ändert, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: null,
        summary:
            "Eine Website hinter einer Bot-Abwehr weist die Prüfung manchmal ab, und der Bericht sagt dann „nicht geprüft“. Die Betreiber einer bestätigten Website können das beheben, sofern ihre Bot-Abwehr solche Regeln erlaubt: Sobald sie den Wert zum ersten Mal abgerufen haben, senden die Seitenabfragen und Browser-Besuche ihrer Prüfungen den Header X-Lanthari-Check mit einem Wert, der nur für diese Website gilt und den nur Inhaber und Administratoren der Organisation sehen und neu erzeugen können. Der Bericht sagt das jetzt an der Stelle, an der er sonst nur das Ergebnis nennt.",
        version: 47,
    },
    {
        date: "2026-12-21",
        headline: "Die Prüfungen bestätigter Domains fragen als letzten Schritt höchstens 12 feste Adressen ab und melden abrufbare Dateien, die nicht öffentlich sein sollen, und eine fehlende oder abgelaufene security.txt.",
        effect: "Neun neue Prüfungen erscheinen ab der ersten Prüfung nach der Umstellung, auch wenn sich an der Website nichts geändert hat. Eine Beobachtung entsteht nur bei einer bestätigten Domain und nur dann, wenn der Anfang der Antwort zur Datei passt, die unter der Adresse zu erwarten ist: bei einem Ordner der Versionsverwaltung, einer Konfigurationsdatei, einem Zip-Archiv oder Datenbankabzug mit hoher Dringlichkeit, bei einer Liste von Dateinamen mit mittlerer. Eine Fehlerseite mit Status 200 zählt nicht. Eine Weiterleitung und die Antwort 401 oder 403 gelten bei diesen Dateien als nicht erreichbar, eine Antwort mit 429, ein Serverfehler und eine Prüfseite gegen automatische Abrufe als nicht geprüft. Bei der security.txt gilt jede dieser Antworten als nicht geprüft, nie als fehlend. Fehlt die security.txt, ihre Kontaktzeile oder ihr Ablaufdatum, oder liegt das Datum in der Vergangenheit, erscheint ein Hinweis mit niedriger Dringlichkeit. Steht ein Feld nicht in den ersten 200 Byte einer längeren Datei, entscheidet die Prüfung nach den Feldern, die sie sieht, und meldet dazu weder einen Fund noch eine Lücke. Die Prüfung fragt nur die bestätigte Adresse ab, mit oder ohne www: Führt die Startseite auf eine andere Adresse, steht unter „nicht geprüft“ ein Hinweis, und es geht keine Anfrage dorthin. Ein früherer Befund bleibt für genau die Adressen stehen, die eine spätere Prüfung nicht beurteilen konnte, und schließt sich für die übrigen, etwa wenn die Datei jetzt mit 403 oder 404 antwortet. Die kostenlose Prüfung fragt keine dieser Adressen ab und führt die Prüfungen unter „nicht geprüft“ mit diesem Grund.",
        ruleId: null,
        summary:
            "Die Prüfung fragt bei einer bestätigten Domain höchstens 12 feste Adressen ab, auf die keine Seite verlinkt, mit GET für die ersten 200 Byte, ohne einer Weiterleitung zu folgen. Gemeldet wird nur die Adresse und die Art der Datei, nie ein Inhalt. Die Beobachtungen beschreiben, was abrufbar ist, und sagen nichts darüber, ob personenbezogene Daten darin stehen. Grundlage sind die Vorschriften zur Sicherheit der Verarbeitung (Artikel 32 DSGVO, in der Schweiz Artikel 8 DSG mit den Artikeln 1 bis 3 DSV) und für die security.txt der RFC 9116.",
        version: 46,
    },
    {
        date: "2026-12-21",
        headline: "Zwei neue Fragen: nach Herstellerangaben und Sicherheitshinweisen im Angebot eines Shops, und nach der Prüfung der Bewertungen, wenn eine Seite strukturierte Daten zu Bewertungen oder ein Bewertungs-Widget enthält.",
        effect: "Es kommen zwei Fragen an die Betreiberin oder den Betreiber hinzu, kein Befund, und keine bestehende Regel ändert sich. Erstens „Frage zu den Angaben zu Hersteller und Produktsicherheit im Angebot“ (nur für Deutschland und Österreich, nur bei Shops, die Waren versenden): Sie erscheint bei jedem solchen Shop, von dem eine Produktseite gelesen wurde, und nennt, auf wie vielen Produktseiten Wörter für den Hersteller oder eine verantwortliche Person und Wörter für Warn- oder Sicherheitshinweise stehen. Ein Wort zeigt nur, dass es auf der Seite steht, und nicht, dass die Angaben im Angebot stehen. Wurde keine Produktseite gelesen, steht sie unter „nicht geprüft“. Zweitens „Frage zur Prüfung von Kundenbewertungen“ (nur für Deutschland und Österreich): Sie erscheint, wenn eine gelesene Seite strukturierte Daten zu einer Bewertung (AggregateRating, oder mindestens zwei Review) oder das Widget eines bekannten Bewertungsdienstes (Trustpilot, Trusted Shops, Yotpo, Judge.me) enthält. Bewertungen eines Rezepts, eines Artikels oder eines anderen Werks und eine einzelne Besprechung lösen sie nicht aus, und auf einer Seite ohne Bewertungen erscheint sie nicht. Beide Regeln stellen fest, was eine Suche im Text und in den Adressen der geladenen Dateien findet, und sagen nicht, ob etwas fehlt oder ob die Angaben richtig sind. Für eine Website mit dem Rechtsraum Schweiz werden beide Prüfungen nicht ausgeführt und stehen unter „nicht anwendbar“. Grundlage ist, dass das Produktesicherheitsgesetz (SR 930.11, Stand 1. September 2023) und das UWG (SR 241, Stand 1. Januar 2025, Art. 3) in der gelesenen Fassung keine entsprechende Vorschrift enthalten. Das sagt nicht, dass keine Pflicht besteht: Nach Art. 4 der Verordnung (EU) 2023/988 gilt ein Online-Angebot als in der Union bereitgestellt, wenn es sich an Verbraucher in der Union richtet, die Verordnung kann also auch für das Angebot einer Schweizer Website gelten. Die Angabe des Betreibers, dass die Website Personen in der EU angeboten wird, schaltet nur die Prüfungen nach der DSGVO zu, nicht diese. Weil die Regeln sich ändern, gilt die erste Prüfung danach als Ausgangspunkt und löst keine Benachrichtigung über neue Befunde aus.",
        ruleId: null,
        summary:
            "Seit dem 13. Dezember 2024 gilt die Verordnung (EU) 2023/988 über die allgemeine Produktsicherheit. Nach ihrem Artikel 19 muss das Angebot eines online angebotenen Produkts den Hersteller mit Name sowie Post- und E-Mail-Adresse, bei einem Hersteller außerhalb der EU die verantwortliche Person in der EU, Angaben zur Identifizierung des Produkts und etwaige Warn- und Sicherheitshinweise zeigen. Die Prüfung fragt bei Shops, ob das für jedes Produkt der Fall ist. Macht ein Unternehmer Bewertungen von Verbrauchern zugänglich, gelten nach § 5b Abs. 3 UWG in Deutschland und § 2 Abs. 6b UWG in Österreich Informationen darüber, ob und wie er sicherstellt, dass sie von Verbrauchern stammen, die das Produkt oder die Leistung tatsächlich genutzt oder erworben haben, als wesentlich. Die Prüfung fragt bei Seiten mit Bewertungen, ob die Seite das sagt.",
        version: 45,
    },
    {
        date: "2026-12-20",
        headline: "Die Prüfung meldet Formulare mit E-Mail-, Namens- oder Textfeld, bei denen kein Hinweis auf die Datenschutzerklärung steht, und fragt bei Newsletter-Formularen nach der Bestätigung der Anmeldung.",
        effect: "Zwei neue Prüfungen erscheinen ab der ersten Prüfung nach der Umstellung, auch wenn sich an der Website nichts geändert hat. Eine Beobachtung entsteht nur bei einer Seite, deren Quelltext ein Formular mit einem E-Mail-Feld, einem Namensfeld oder einem Textfeld enthält und in dem und neben dem kein Link zur Datenschutzerklärung und kein Hinweis auf sie steht, also im Formular weder das Wort Datenschutz noch ein Link dorthin und neben dem Formular kein Link zur Datenschutzerklärung und keine Bezeichnung wie „Datenschutzerklärung“ oder „Hinweise zum Datenschutz“. Ein Link im Footer der Seite zählt nicht, es sei denn, das Formular steht selbst im Footer. Anmelde-, Such-, Bestell-, Zahlungs- und Passwort-Formulare zählen nicht. Steht auf einer Seite ein Formular, das ein Formulardienst per Skript oder in einem eingebetteten Frame zeigt, oder ist ein Formular oder eine Seite größer, als die Prüfung liest, steht unter „nicht geprüft“ ein Hinweis, dass dazu nichts gesagt werden kann. Für Websites mit Rechtsraum Schweiz laufen die Prüfungen nur, wenn das Angebot sich an Personen in der EU richtet oder deren Verhalten beobachtet. Websites ohne ein solches Formular bleiben ohne Beobachtung.",
        ruleId: null,
        summary:
            "Die Prüfung liest die Formulare im Quelltext der gelesenen Seiten. Hat ein Formular, das eine E-Mail-Adresse, einen Namen oder freien Text abfragt, weder im Formular noch in seinem unmittelbaren Umfeld einen Hinweis auf die Datenschutzerklärung, entsteht eine Beobachtung, die eine Person beurteilen muss. Grundlage ist Artikel 13 Absatz 1 der DSGVO: Die Angaben werden zum Zeitpunkt der Erhebung der Daten mitgeteilt. Wo auf der Seite, schreibt die Vorschrift nicht vor. Bei Newsletter-Formularen fragt eine zweite Prüfung, ob die Anmeldung per E-Mail bestätigt wird, was sich von außen nicht sehen lässt.",
        version: 44,
    },
    {
        date: "2026-12-20",
        headline: "Eine Seite, die nach dem Laden selbst zu einer gesperrten oder abgewiesenen Adresse weiterwandert, wird nicht ausgewertet; ein Einwilligungszustand, dessen Seite mehr als 500 Hosts anfragt, gilt als nicht geprüft; die Verlinkung einer ungelesenen Nutzungsbedingungen-Seite wird nicht beurteilt.",
        effect: "Es kommt kein Befund hinzu, und keine Schwelle ändert sich. Vier Dinge ändern sich. Erstens: Wandert eine Seite nach dem Laden von selbst zu einer Adresse weiter, die die robots.txt der Website für die Prüfung sperrt (kostenlose Prüfung), oder zu einer, die die Prüfung abweist, wertet die Barrierefreiheitsprüfung die Fehlerseite des Browsers nicht mehr aus und führt die Seite nicht mehr als geprüft: Sie steht unter „nicht geprüft“ mit dem Grund „Die Seite wurde nicht gelesen, deshalb ließ sich dazu nichts prüfen.“ (gesperrt durch die robots.txt) oder „Die Adresse zeigt auf ein nichtöffentliches Netz und wurde nicht geladen.“ (abgewiesen). Die Ladezeitmessung meldet eine solche Seite mit denselben Gründen und nicht mehr als „Der Browser und der Seitenabruf sind bei verschiedenen Websites gelandet“. Ein früherer Bericht mit Ergebnissen dieser Seite zeigt sie im Vergleich als nicht mehr geprüft. Zweitens: Fragt die Seite in einem Zustand der Einwilligungsprüfung mehr als 500 verschiedene Hosts an, gilt der Zustand als „nicht geprüft“ mit dem Grund „Die Seite ist sehr groß und wurde nur zum Teil gelesen. Was darin fehlt, ist kein Beweis, dass es nicht vorhanden ist.“, statt wie bisher ohne Hinweis mit Anfragen, die nach dem 500. Host abgewiesen wurden und in keiner Regel zählten, sodass etwa „keine Fremdanbieter vor der Einwilligung“ auch dann meldbar war, wenn ein Skript erst viele Hosts anfragte und danach Tracker lud. Die Barrierefreiheitsprüfung zählt die Hosts je Seite und nicht mehr je Durchlauf. Eine übliche Seite liegt weit unter 500 Hosts und ist nicht betroffen. Drittens: „Die Informationen zur Barrierefreiheit sind nicht von jeder Seite aus verlinkt“ meldet „nicht geprüft“ statt einer Beobachtung, wenn die Nutzungsbedingungen die Informationen enthalten könnten, die kostenlose Prüfung diese Seite aber wegen der robots.txt nicht gelesen hat; vorher stand dort eine Beobachtung, die eine Seite nannte, die niemand gelesen hatte. Viertens: Der angemeldete Bereich tippt Benutzername und Passwort erst ein und sendet sie erst ab, nachdem die Prüfung die Adressen der bis dahin geladenen Antworten beurteilt hat, auch die der Antwort auf das Neuladen nach dem Banner. Kam eine davon von einer nichtöffentlichen Adresse, gilt die Anmeldung als nicht ausführbar und es wird nichts gesendet; das gilt nur, solange der Betreiber der Engine die Durchsetzung eingeschaltet hat (ENGINE_PEER_CHECK=enforce).",
        ruleId: null,
        summary:
            "Die Prüfung beurteilt eine Seite nach dem Laden noch einmal, bevor ein Schritt sein Ergebnis abgibt: Hat sich die Seite inzwischen auf eine Adresse bewegt, die die robots.txt sperrt oder die die Prüfung abweist, ist das Ergebnis die Adresse und nicht die Fehlerseite, die der Browser dort zeigt. Eine Seite, die mehr Hosts anfragt, als die Prüfung nachschlägt, wird in der Einwilligungsprüfung nicht mehr als vollständig gelesen geführt. Die Informationen zur Barrierefreiheit gelten nicht als „nicht verlinkt“, wenn die Seite, die sie enthalten sollte, nicht gelesen wurde. Zugangsdaten gehen nur an eine Seite, deren Antworten die Prüfung zuvor beurteilt hat.",
        version: 43,
    },
    {
        date: "2026-12-20",
        headline: "Eine Seite, die der Browser von einer nichtöffentlichen Adresse bekommen hat, oder deren Adresse sich nicht feststellen ließ, wird nicht ausgewertet, sondern als „nicht geprüft“ geführt.",
        effect: "Es kommt kein Befund hinzu, und keine Regel ändert sich. Die Prüfungen mit Browser (Einwilligung, Barrierefreiheit, Ladezeit, angemeldeter Bereich) melden für eine solche Seite „nicht geprüft“ statt eines Ergebnisses, mit einem von zwei Gründen: „Die Seite wurde geladen, kam aber von einer Adresse außerhalb des öffentlichen Netzes. Das Ergebnis haben wir deshalb verworfen und nichts davon geprüft.“, oder „Die Seite wurde geladen, aber wir konnten nicht feststellen, von welcher Adresse sie kam. Das Ergebnis haben wir deshalb verworfen und nichts davon geprüft.“ Das trifft auch eine Seite, von der nur ein eingebundenes Bild oder Skript von dort kam. Der Fall „Adresse nicht feststellbar“ kann auch bei einer gewöhnlichen öffentlichen Website eintreten, etwa wenn der Browser die Antwort nicht rechtzeitig gibt; solche Seiten und ihre Ergebnisse können dann in einem Durchlauf fehlen, die in einem anderen vorhanden waren. Beim angemeldeten Bereich endet die Prüfung bei der ersten solchen Seite: Die Anmeldung gilt als nicht ausführbar, die Seiten danach werden nicht geladen und es wird nicht abgemeldet. Ein Bericht mit früheren Ergebnissen einer solchen Seite zeigt sie im Vergleich als nicht mehr geprüft. Die Durchsetzung schaltet der Betreiber der Engine ein (Umgebungsvariable ENGINE_PEER_CHECK=enforce); solange sie nicht an ist, wird der Fall nur gezählt und die Seite wie bisher ausgewertet.",
        ruleId: null,
        summary:
            "Die Prüfung löst den Namen einer Seite selbst auf und stellt fest, dass er öffentlich ist. Der Browser löst ihn danach noch einmal selbst auf, und eine Website kann ihm eine andere Adresse nennen als der Prüfung. Die Prüfung liest deshalb nach dem Laden, von welcher Adresse jede Antwort kam, und noch einmal kurz bevor sie ein Ergebnis abgibt. Kam eine Antwort von einer nichtöffentlichen Adresse, wird die Seite verworfen und nicht ausgewertet. Ließ sich die Adresse einer Antwort nicht feststellen, wird die Seite ebenso verworfen. Die Verbindung steht zu diesem Zeitpunkt schon: Die Prüfung erkennt diesen Fall, sie verhindert ihn nicht.",
        version: 42,
    },
    {
        date: "2026-12-20",
        headline: "Die Ladezeitmessung nennt eingebettete Frames, die sie nicht geladen hat, zählt abgewiesene Anfragen nicht mehr mit, und eine Seite, die sich während der Messung selbst auf eine andere Website weiterleitet, wird nicht gemessen.",
        effect: "Kein Befund kommt hinzu, und keine Schwelle ändert sich. Vier Dinge ändern sich. Erstens: Hat eine gemessene Seite eingebettete Frames (eine Karte, ein Video, einen Chat), steht unter „nicht geprüft“ ein Hinweis zur Seite mit der Zahl der Frames und den ersten Hosts: Die Messung lädt keine Frames, deshalb fehlen ihre Daten, ihre Skripte und ihre Verschiebungen in den Werten, und für Besucher können die Werte schlechter sein. Der Hinweis ist kein Befund. Zweitens: Die Zahl „Anfragen“ einer Seite enthielt auch Anfragen, die die Prüfung abgewiesen hat (zum Beispiel die Anfragen von Frames und Adressen im privaten Netz), obwohl sie nie gesendet wurden. Sie zählen nicht mehr, die angezeigte Zahl einer solchen Seite sinkt. Drittens: Schickt eine Seite den Browser während der Messung von sich aus auf eine andere Website, meldet der Bericht sie als „nicht gemessen“ mit dem Grund, dass die Adresse zu einer anderen Website führt. Bisher standen die Zeiten und Größen dieser anderen Website unter der Adresse der Seite. Viertens: Die Messung wertet je Seite höchstens 2000 Anfragen und Dateien aus und fragt je Durchlauf höchstens 500 verschiedene Hosts an. Eine Seite, die darüber liegt, wird weiter gezählt, aber nicht vollständig erfasst, und der Bericht nennt das als Hinweis unter „nicht geprüft“. Eine übliche Seite liegt weit darunter und ist nicht betroffen. Die Grenze von 500 Hosts gilt auch für die Prüfungen zu Einwilligung, Barrierefreiheit und Anmeldung: Ein Host darüber wird dort wie eine abgewiesene Anfrage behandelt, ohne eigenen Hinweis.",
        ruleId: null,
        summary:
            "Die Ladezeitmessung lädt die Frames einer Seite nicht, weil die Prüfung eine Weiterleitung innerhalb eines Frames nicht sehen kann. Eine Seite mit einer eingebetteten Karte oder einem Video erschien deshalb schneller und ruhiger, als Besucher sie erleben, und der Bericht sagte das nicht. Jetzt nennt eine neue Prüfung („Eingebettete Frames wurden bei der Ladezeit nicht geladen“) je Seite die Zahl der nicht geladenen Frames und bis zu drei Hosts als Hinweis zur Reichweite, und eine zweite („Die Messung hat eine Seite mit sehr vielen Anfragen nicht vollständig erfasst“) eine Seite, die mehr Anfragen oder Hosts hatte, als die Messung auswertet. Die Zahl der Anfragen zählt nur noch, was die Seite wirklich gesendet hat. Eine Seite, die während der Messung die Website wechselt, wird am Ende der Messung erkannt und nicht mehr unter ihrer Adresse abgelegt.",
        version: 41,
    },
    {
        date: "2026-12-20",
        headline: "„Der Banner erscheint nach dem Ablehnen erneut“ meldet „nicht geprüft“ statt einer Beobachtung, wenn ein langsames Neuladen die Wartezeit vor dem Lesen verkürzt hat.",
        effect: "Es kommt keine Beobachtung hinzu. Eine Beobachtung dieser Prüfung kann entfallen: Zeigt die Seite nach dem Ablehnen und Neuladen den Banner, aber das Neuladen war so langsam, dass die Prüfung nur verkürzt warten konnte, meldet sie „nicht geprüft“ mit dem Grund, dass die Zeit nicht reichte, und keine Beobachtung. Das gilt auch für eine Seite, deren Banner nach dem Neuladen tatsächlich wiederkommt. Der Vergleich mit der Prüfung davor zeigt eine frühere Beobachtung dieser Prüfung dann als behoben, obwohl sie in dieser Prüfung nicht erneut geprüft wurde. Bei vollständiger Wartezeit bleibt alles, wie es war.",
        ruleId: "consent-asked-again-after-reject",
        summary:
            "Nach dem Ablehnen lädt die Prüfung die Seite neu und wartet vier Sekunden, bevor sie liest, ob der Banner wieder erscheint. Blieb nach einem langsamen Neuladen von der Zeit der Prüfung weniger übrig, wurde nach der verkürzten Wartezeit gelesen. War der Banner dann zu sehen, galt er als erneut gezeigt, obwohl ein Banner in einer so frühen Lesung einer sein kann, den das Skript der Seite einen Moment später schließt. Eine Lesung nach verkürzter Wartezeit sagt weder, dass der Banner wiederkam, noch dass er wegblieb, und ergibt jetzt „nicht geprüft“.",
        version: 40,
    },
    {
        date: "2026-12-19",
        headline: "Die einmalige kostenlose Prüfung liest keine Seite, die die robots.txt der Website sperrt, auch nicht die Startseite.",
        effect: "Es kommt kein Befund hinzu, und die Regeln bleiben, wie sie waren. Bei einer Website, deren robots.txt Seiten für die Prüfung sperrt, liest die kostenlose Prüfung diese Seiten nicht mehr, auch nicht die Navigation, die Rechtsseiten oder die Startseite. Eine gesperrte Rechtsseite nennt der Bericht unter „nicht geprüft“ mit dem Grund „Die Seite wurde nicht gelesen, deshalb ließ sich dazu nichts prüfen.“ Ein gesperrtes Impressum oder eine gesperrte Datenschutzerklärung gilt deshalb nicht als fehlend. Andere gesperrte Seiten fließen in keine Beobachtung ein. Sperrt die robots.txt die Startseite, oder antwortet sie mit einem Serverfehler oder gar nicht, findet keine kostenlose Prüfung statt und es gibt keinen Bericht. Die Berichte von Websites mit bestätigter Domain sind nicht betroffen: Ihre Prüfungen lesen Startseite, Navigation, Rechtsseiten und angeheftete Seiten wie bisher.",
        ruleId: null,
        summary:
            "Die einmalige kostenlose Prüfung braucht keinen Nachweis der Domain und folgt deshalb der robots.txt der Website bei jeder Seite, die sie liest: Startseite, Navigation, Rechtsseiten, die Seiten für Barrierefreiheit und Ladezeit sowie die Shop-Seiten, und bei jeder Weiterleitung, bevor sie ihr folgt. Nennt die robots.txt einen Abschnitt für LanthariSiteCheck, gilt nur dieser, sonst der für alle Programme. Eine Seite, die die Datei sperrt, wird nicht abgerufen und im Bericht als nicht gelesen geführt.",
        version: 39,
    },
    {
        date: "2026-12-18",
        headline: "Der Hinweis zum Signal Global Privacy Control erscheint nur noch bei einem Unterschied, ein Werbepixel gilt nicht schon wegen des Worts Facebook als genannt, und die Blockierzeit wird als einzelne Labormessung beschrieben.",
        effect: "Drei Prüfungen ändern sich. Erstens: „Die Seite verhält sich mit dem Signal Global Privacy Control anders“ erscheint nur noch, wenn sich mit dem Signal etwas ändert, also der Banner nur in einem der beiden Läufe sichtbar war oder ein Fremdanbieter nur in einem der beiden Läufe angefragt wurde. Verhält sich die Seite gleich, entfällt der Hinweis, und ein bisheriger Hinweis mit zwei gleichen Zahlen gilt im Vergleich einmalig als behoben. Zweitens: „Die Datenschutzerklärung nennt Dienste, die der Browser nicht geladen hat“ führt das Meta Pixel nur noch auf, wenn die Erklärung es beim Namen nennt (Meta Pixel, Facebook Pixel, Facebook Custom Audiences) oder seinen Host nennt. Ein Satz über Seiten in sozialen Netzwerken, etwa „unsere Social-Media-Seiten (z.B. Facebook, Instagram)“, genügt nicht mehr. Wird der Host des Pixels geladen, zählt das Wort Facebook in der Erklärung weiter als Nennung. Drittens: „In der Labormessung halten Skripte die Seite lange beschäftigt“ zählt eine Blockierzeit von über 200 bis 600 Millisekunden als niedrig und über 600 als mittel, vorher mittel und hoch, und der Text sagt, dass es eine einzelne Labormessung mit gedrosseltem Prozessor und nicht die Erfahrung echter Besucher ist. Bei einer Seite, die so gemessen wurde, ändert sich die Schwere, der Befund bleibt derselbe.",
        ruleId: null,
        summary:
            "Die Prüfung zum Signal Global Privacy Control sagt nichts mehr, wenn die Seite mit und ohne Signal dasselbe tut (die Fremdanbieter vor einem Klick meldet eine andere Prüfung). Für die Frage, ob die Datenschutzerklärung einen nicht geladenen Dienst nennt, zählen beim Meta Pixel nur noch seine Namen und sein Host, nicht das Wort Facebook oder Meta Platforms allein. Die Blockierzeit heißt jetzt im Text einzelne Labormessung und gilt höchstens als mittel.",
        version: 39,
    },
    {
        date: "2026-12-18",
        headline: "Eine Seite und ihre Sprachvariante gelten als eine Seite, viele betroffene Seiten stehen in einem Befund, und die Anmeldeseite einer anderen Website wird nicht beurteilt.",
        effect: "Bei Websites, die ihre Seiten auch mit einem Sprachparameter wie ?locale=de anbieten, entfallen die Befunde, die dieselbe Seite doppelt meldeten: Impressum und Datenschutzerklärung gelten als erreichbar, wenn die Seite sie mit diesem Parameter verlinkt, und eine Seite wird nicht mehr als Duplikat ihrer eigenen Sprachvariante gemeldet. Die Prüfungen „Impressum nicht in zwei Klicks erreichbar“, „Datenschutzerklärung nicht in zwei Klicks erreichbar“, „Mehrere Seiten haben denselben Titel“ und „Mehrere Seiten haben dieselbe Meta-Beschreibung“ melden nicht mehr eine Zeile je Seite, sondern einen Befund mit den betroffenen Seiten, höchstens zehn davon genannt. Die Schwere bleibt. Weil sich dafür die Namen dieser Befunde ändern, zeigt der Vergleich mit der Prüfung davor sie einmalig als neu, und die bisherigen Zeilen je Seite als behoben. Führt die Adresse einer Website auf eine andere Website (zum Beispiel auf die Anmeldeseite eines Zugangsdienstes), nennt der Bericht das als einzige Zeile unter „nicht geprüft“ mit dem Namen des Hosts und enthält keine Befunde, auch keine zu Cookies, Impressum oder Datenschutz dieser fremden Seite.",
        ruleId: null,
        summary:
            "Eine Seite wird an ihrer Adresse ohne die Parameter erkannt, die nur die Sprache wählen (locale, lang, language, hl und l, wenn der Wert wie ein Sprachcode aussieht). Ein Parameter, der Inhalt wählt, etwa page, id oder q, macht weiter eine eigene Seite. Nennt eine Seite im Kopf eine kanonische Adresse derselben Website mit demselben Pfad, gilt diese als ihre Identität. Die Prüfungen zu Sprachangaben (hreflang) unterscheiden Sprachfassungen weiter. Die vier genannten Prüfungen bilden je Impressum, Datenschutzerklärung, Titel und Meta-Beschreibung einen Befund. Leitet die Startseite auf eine andere Registrierungsdomain weiter (www und ohne www sowie http und https zählen als dieselbe Website), folgt die Prüfung nicht, liest dort nichts und führt keine Regel aus.",
        version: 38,
    },
    {
        date: "2026-12-14",
        headline: "Bittet eine Website um Pause, schaltet sie eine Prüfseite vor oder leitet sie im Kreis weiter, wird sie nicht beurteilt und in diesem Durchlauf nicht erneut abgefragt.",
        effect: "Kein Befund kommt hinzu, und bei Websites, die normal antworten, ändert sich nichts. Bei einer Website, die die Prüfung mit „zu viele Anfragen“ abweist, eine Prüfseite gegen automatische Abrufe zeigt oder deren Startseite im Kreis weiterleitet, meldet der Bericht die Prüfungen, die diese Seite brauchen, als „nicht geprüft“ und nennt den wahren Grund. Zuvor konnten aus der Abweisung selbst Befunde wie fehlende Sicherheits-Header oder eine fehlende Integritätsrichtlinie entstehen, die gar nicht zur Website gehörten; solche Befunde entstehen nicht mehr. Drei Prüfungen im Bereich Rechtliches nannten außerdem fälschlich einen fehlenden Browser, obwohl der Browser lief. Der Vergleich mit der Prüfung davor zeigt dazu keine neuen Befunde.",
        ruleId: null,
        summary:
            "Antwortet eine Website auf die Startseite mit Status 429 oder mit 503 und einem Retry-After-Header, bittet sie darum, in Ruhe gelassen zu werden. Die Prüfung fragt die Startseite einmal ab, bevor ein Browser öffnet, und danach in diesem Durchlauf nichts mehr bei dieser Website, weder per Seitenabruf noch im Browser, und wiederholt nichts. Dasselbe gilt für eine Startseite, die im Kreis weiterleitet, und für eine Seite, die sich mit Skripten immer wieder selbst lädt: Nach wenigen Ladungen ist Schluss. Die Prüfungen, die diese Seite brauchen, stehen als „nicht geprüft“ mit dem Grund im Bericht. Die Antwort einer Prüfseite gegen automatische Abrufe zählt nicht als Seite der Website, ihre Header und ihr Text werden nicht beurteilt.",
        version: 37,
    },
    {
        date: "2026-12-14",
        headline: "Zwei neue Beobachtungen zur Tastatur: Bedienelemente, die der Tab-Taste entgehen, und eine Fokusreihenfolge, die der Leserichtung widerspricht.",
        effect: "Bei Websites, deren Seiten der Browser mit der Tab-Taste durchgeht, können zwei Beobachtungen neu erscheinen: „Manche Bedienelemente sind mit der Tastatur nicht zu erreichen“ und „Der Tastaturfokus weicht an manchen Stellen von der Leserichtung ab“. Beide sind Beobachtungen und keine festgestellten Mängel. Die erste hat mittleres Gewicht und erscheint nur, wenn der Durchgang die ganze Reihenfolge erreicht hat. Die zweite hat niedriges Gewicht, weil auch eine gewollte Anordnung mit CSS oder ein Menü, das sich bei Fokus öffnet, so aussieht. Der Vergleich mit der Prüfung davor zeigt sie als neu. Alle anderen Befunde bleiben, wie sie waren.",
        ruleId: null,
        summary:
            "Der Browser geht auf den ersten Seiten der Auswahl mit der Tab-Taste durch die Seite und nennt zwei Dinge. Erstens sichtbare Elemente, die wie Bedienelemente aussehen (Links, Schaltflächen, Felder, ein `div` mit Klick-Handler und ähnliche) und dabei nie den Fokus erhalten, wenn der Durchgang die ganze Reihenfolge erreicht hat. Zweitens Elemente, bei denen der Fokus nach oben oder in der Zeile nach links gegen die Leserichtung springt, was auch gewollt sein kann. Beide Meldungen sind Beobachtungen, die eine Person bestätigen sollte. Hinzu kommt kein weiterer Aufruf im Browser: Die Prüfung nutzt den Durchgang, der schon lief.",
        version: 36,
    },
    {
        date: "2026-12-14",
        headline: "Hinweise zu dem, was die Prüfung nicht ansieht, lassen sich in den Berichtsdaten von ausgefallenen Prüfungen unterscheiden.",
        effect: "Kein Befund kommt hinzu, keiner fällt weg, und der Vergleich mit der Prüfung davor zeigt wegen dieser Version nichts als neu oder behoben. Die Texte im Bericht bleiben, wie sie waren: Die Hinweise zu geschlossenen Menüs und Dialogen, zu den Erfolgskriterien ohne automatische Regel, zu verlinkten Dokumenten und zu Frames, die der Browser nicht lädt, stehen weiter unter „Teilweise geprüft“. Neu ist nur, dass diese Hinweise in den Berichtsdaten als Angabe zur Reichweite der Prüfung gekennzeichnet sind und nicht mehr ohne Grund dastehen.",
        ruleId: null,
        summary:
            "Im Bericht stehen unter „Teilweise geprüft“ auch Hinweise, die beschreiben, was die Prüfung nicht ansieht, etwa geschlossene Menüs oder Kriterien, die sich nicht automatisch prüfen lassen. Diese Hinweise sind jetzt in den Berichtsdaten als solche gekennzeichnet, damit sie sich von Prüfungen trennen lassen, die wegen eines Fehlers oder fehlender Zeit nicht laufen konnten. Am Text im Bericht ändert sich nichts.",
        version: 35,
    },
    {
        date: "2026-12-14",
        headline: "Mehrere Prüfungen zu Impressum, Datenschutzerklärung und Seitenangaben lesen genauer; für Österreich und die Schweiz kommen zwei Prüfungen zu fehlenden Links hinzu.",
        effect: "Bei einem Impressum mit Hausnummer, Stiege und Tür (zum Beispiel „12/3/5“) wird die Anschrift jetzt gefunden, und eine Jahreszahl hinter „©“ gilt nicht mehr als Postleitzahl: Eine Beobachtung zur Anschrift kann dadurch neu erscheinen oder wegfallen. Bei österreichischen Websites liest die Prüfung zum Verantwortlichen in der Datenschutzerklärung eine vierstellige Postleitzahl, auch ohne eingeschalteten Länderschalter. Ist der Schalter für Österreich an, erscheint die Beobachtung zum fremden Server vor jeder Entscheidung nur noch einmal je Host. Die Prüfung zu fehlenden Open-Graph-Angaben meldet nicht mehr „nicht geprüft“, wenn nur eine andere Seite der Stichprobe nicht gelesen wurde. Alles andere bleibt, wie es war.",
        ruleId: null,
        summary:
            "Die Anschrift im Impressum wird auch mit zwei Zusätzen hinter der Hausnummer erkannt (Stiege und Tür), und eine Jahreszahl nach „©“ oder „Copyright“ zählt nicht als Postleitzahl mit Ort. Die Prüfung zum Verantwortlichen und die Auflistung der gefundenen Angaben in der Datenschutzerklärung nehmen für österreichische und Schweizer Websites vierstellige Postleitzahlen. Für Websites mit dem Rechtsraum Österreich meldet die Prüfung „Vor jedem Klick wird ein fremder Server kontaktiert“ nicht mehr zusätzlich zur österreichischen Prüfung desselben Hosts. Die Empfehlung zum Link der eingestellten Online-Streitbeilegung nennt in österreichischen und Schweizer Berichten keine deutsche Vorschrift mehr. Neu sind zwei Prüfungen, die nur laufen, wenn der Länderschalter an ist: „Kein Link zum Impressum gefunden“ für Österreich und „Kein Link zur Datenschutzerklärung gefunden“ für die Schweiz.",
        version: 34,
    },
    {
        date: "2026-12-14",
        headline: "Prüfungen für Websites aus der Schweiz sind vorbereitet und hinter einem Schalter, deutsche und österreichische Websites bleiben unverändert.",
        effect: "Solange der Schalter für die Schweiz aus ist, ändert sich bei keiner Website etwas: Kein Befund kommt hinzu, keiner fällt weg, und der Vergleich mit der Prüfung davor zeigt wegen dieser Version nichts als neu oder behoben. Ist der Schalter an und hat eine Website den Rechtsraum Schweiz, laufen für sie acht neue Prüfungen, die sich auf Schweizer Quellen stützen (FMG Art. 45c, DSG Art. 19, UWG Art. 3 Abs. 1 Bst. s Z 1), und die Befunde der Prüfungen nach deutschem Recht werden als „trifft nicht zu“ geführt. Wird der Schalter wieder ausgeschaltet, schließen die Befunde der Schweizer Prüfungen als „trifft nicht mehr zu“, nicht als behoben, und kommen als neu zurück, wenn er wieder an ist. Gibt der Betreiber an, dass die Website Personen in der EU angeboten wird oder deren Verhalten beobachtet, laufen für sie zusätzlich die Prüfungen der Datenschutzerklärung nach der DSGVO. Nimmt er die Angabe zurück, schließen deren Befunde als „trifft nicht mehr zu“.",
        ruleId: null,
        summary:
            "Es gibt acht neue Prüfungen für Websites mit dem Rechtsraum Schweiz: zwei zu Cookies und ähnlichen Technologien, eine Beobachtung zur Information über das, was vor einer Entscheidung gespeichert oder geladen wird, und zum Weg, es abzulehnen, sowie eine Frage zu unerwarteter oder risikoreicher Bearbeitung, fünf zur Datenschutzerklärung (Verantwortlicher, Zweck, Empfänger, geladene Dienste und eine Frage zur Bekanntgabe ins Ausland) und eine zu Identität und Kontaktadresse in einem Shop. Die Beobachtung zu Cookies fragt nicht nach einer vorgängigen Zustimmung, denn der Wortlaut von Art. 45c FMG verlangt sie nicht. Jede Prüfung nennt ihre Quelle, sagt, was sie nicht beurteilen kann, und ist als „rechtlich prüfen lassen“ markiert. Sie sind noch nicht für Kunden freigeschaltet, bis eine Rechtsanwältin oder ein Rechtsanwalt die Texte gelesen hat. Die Prüfungen zur Barrierefreiheit laufen bei einer Schweizer Website als Beobachtungen ohne rechtliche Schwere, denn Art. 6 BehiG nennt keine technische Norm, und der Bericht sagt das. Neu ist die Angabe in den Einstellungen, ob die Website Personen in der EU angeboten wird oder deren Verhalten beobachtet.",
        version: 33,
    },
    {
        date: "2026-12-14",
        headline: "Prüfungen für Websites aus Österreich sind vorbereitet und hinter einem Schalter, deutsche Websites bleiben unverändert.",
        effect: "Solange der Schalter für Österreich aus ist, ändert sich bei keiner Website etwas: Kein Befund kommt hinzu, keiner fällt weg, und der Vergleich mit der Prüfung davor zeigt wegen dieser Version nichts als neu oder behoben. Ist der Schalter an und hat eine Website den Rechtsraum Österreich, laufen für sie acht neue Prüfungen, die sich auf österreichische Quellen stützen (TKG 2021 § 165 Abs. 3, ECG § 5 Abs. 1, MedienG § 25), und die Befunde der Prüfungen nach deutschem Recht werden als „trifft nicht zu“ geführt. Wird der Schalter wieder ausgeschaltet, schließen die Befunde der österreichischen Prüfungen als „trifft nicht mehr zu“, nicht als behoben, und kommen als neu zurück, wenn er wieder an ist.",
        ruleId: null,
        summary:
            "Es gibt acht neue Prüfungen für Websites mit dem Rechtsraum Österreich: drei zu dem, was vor einer Entscheidung im Cookie-Banner geladen oder gespeichert wird, eine zum Ablehnen auf der ersten Ebene des Banners, zwei zu Anschrift und E-Mail im Impressum sowie zwei Fragen an den Betreiber, zu den Angaben im Impressum, die nur für bestimmte Anbieter gelten, und zur Offenlegung nach dem Mediengesetz. Jede nennt ihre Quelle, sagt, was sie nicht beurteilen kann, und ist als „rechtlich prüfen lassen“ markiert. Sie sind noch nicht für Kunden freigeschaltet, bis eine Rechtsanwältin oder ein Rechtsanwalt die Texte gelesen hat. Die Frage zum BFSG in den Einstellungen heißt für eine Website mit Rechtsraum Österreich „Gilt das BaFG?“ und nennt dessen Vorschriften. Der Hinweis zu der Antwort bei den Beobachtungen zur Barrierefreiheit nennt für eine solche Website das BaFG statt des BFSG, und bei eingeschalteten österreichischen Prüfungen zeigt der Bericht für die Barrierefreiheit das BaFG als Quelle und sagt, dass Anlage 1 keine technische Norm nennt.",
        version: 32,
    },
    {
        date: "2026-12-13",
        headline: "„Der Banner erscheint nach dem Ablehnen erneut“ meldet „nicht geprüft“, wenn ein langsames Neuladen die Wartezeit verkürzt hat.",
        effect: "Es kommt keine Beobachtung hinzu, und keine fällt weg, die auf einem gelesenen Banner beruht. Neu ist nur, dass die Prüfung in diesem Fall als „nicht geprüft“ mit Grund erscheint, wo sie bisher ohne Beanstandung blieb.",
        ruleId: "consent-asked-again-after-reject",
        summary:
            "Nach dem Ablehnen lädt die Prüfung die Seite neu und wartet vier Sekunden, bevor sie liest, ob der Banner wieder erscheint. Brauchte das Neuladen so lange, dass von der Zeit der Prüfung weniger übrig blieb, wurde nach der verkürzten Wartezeit gelesen, und ein Banner, der erst nach einigen Sekunden erscheint, galt als nicht wiedergekommen. Eine verkürzte Wartezeit ergibt jetzt „nicht geprüft“.",
        version: 31,
    },
    {
        date: "2026-12-13",
        headline: "Drei weitere Cookie-Banner-Prüfungen zählen nur noch die Schaltflächen des Banners selbst.",
        effect: "Eine Schaltfläche außerhalb des Banners, etwa im Menü der Seite, die wie „Akzeptieren“ oder „Ablehnen“ klingt, löst bei „Auf der ersten Ebene des Banners wurde kein Ablehnen gefunden“ keine Beobachtung und bei „Messwerte der Schaltflächen zum Akzeptieren und Ablehnen“ keine Rückfrage mehr aus. Ist der Banner erkannt, beim Lesen der Seite aber nicht zu sehen, erscheinen diese beiden Prüfungen und „Ein gemessener Anbieter taucht im Text der Seite nicht auf“ als „nicht geprüft“ mit Grund. Bei einem gelesenen Banner bleibt alles, wie es war.",
        ruleId: null,
        summary:
            "Die Prüfungen zum Ablehnen auf der ersten Ebene und zum Vergleich der Schaltflächen nahmen bisher jede Schaltfläche der Seite, und die Prüfung der gemessenen Anbieter sagte „nicht gefunden“, wenn der Banner gar nicht gelesen worden war. Sie arbeiten jetzt wie die Prüfung zum Ablehnen-Text: Gezählt werden nur die Schaltflächen, die der Banner selbst zeigt, und ein Banner, der nicht gelesen wurde, ergibt „nicht geprüft“.",
        version: 30,
    },
    {
        date: "2026-12-13",
        headline: "Drei Cookie-Banner-Prüfungen melden „nicht geprüft“, wenn der Banner beim Lesen nicht zu sehen war.",
        effect: "Es kommt keine Beobachtung hinzu, und keine fällt weg, die auf einem gelesenen Banner beruht. Neu ist nur, dass „Die Schaltfläche zum Ablehnen ist nicht eindeutig benannt“, „Ein Link zu Impressum oder Datenschutz ist vom Banner verdeckt“ und „Der Banner erscheint nach dem Ablehnen erneut“ in diesen Fällen als „nicht geprüft“ mit Grund erscheinen, wo sie bisher ohne Beanstandung blieben: wenn der Banner erkannt, beim Lesen der Seite aber nicht zu sehen war, oder wenn die Zeit der Prüfung nicht mehr reichte, nach dem Neuladen noch auf einen spät erscheinenden Banner zu warten.",
        ruleId: null,
        summary:
            "Die Prüfung zum Ablehnen-Text zählte bisher jede Schaltfläche der Seite, auch ein Menü oder eine Suche, und die Prüfung der verdeckten Links fand bei einem Banner, der nicht zu sehen war, nichts, was sie verdecken konnte. Beide zählen jetzt nur, was der Banner selbst zeigt. Die Prüfung, ob der Banner nach dem Ablehnen wiederkommt, nennt jetzt ausdrücklich, wenn die Zeit für die erneute Suche fehlte, statt nichts zu melden.",
        version: 29,
    },
    {
        date: "2026-12-13",
        headline: "Eine Regel von axe-core ist jetzt eine einzige Beobachtung über alle Seiten und alle Prüfungen.",
        effect: "Bisher gehörte die zuerst betroffene Seite und ihr Element zur Kennung der Beobachtung. Trat dieselbe Regel in verschiedenen Prüfungen auf anderen Seiten zuerst auf (bei den Seiten, die im Wechsel geprüft werden), entstand je Prüfung eine weitere Beobachtung, die als neu gemeldet wurde. Ab dieser Version wird eine Beobachtung an der Regel und der Art des Fehlers erkannt, nicht mehr an der Seite; ihre Seiten werden über die Prüfungen zusammengeführt. Eine Beobachtung gilt erst als behoben, wenn keine ihrer Seiten mehr betroffen ist: Wurden nur einige Seiten erneut geprüft und sind dort in Ordnung, bleibt sie mit den übrigen Seiten offen. Eine Seite, die nicht mehr im Wechsel geprüft wird, scheidet aus.",
        ruleId: null,
        summary:
            "Die Beobachtungen zu axe-core (Verstöße, manuell zu prüfende Elemente und Empfehlungen, nach WCAG 2.1 und 2.2) nennen die zuerst betroffene Seite, das Element und den Ausschnitt jetzt als Text statt als Code. Diese Angaben gehören nicht mehr zur Kennung der Beobachtung: Sie hängen davon ab, welche Seiten eine Prüfung erfasst hat, nicht davon, was auf der Website falsch ist. Die betroffenen Seiten und Elemente stehen weiter in der Liste „Betroffene Stellen“.",
        version: 28,
    },
    {
        date: "2026-12-12",
        headline: "Gemeldete Stellen einer Barrierefreiheits-Regel werden jetzt vollständig mit ihrer Seite aufgeführt.",
        effect: "Beobachtungen und ihre Zählung bleiben, wie sie waren: Keine Beobachtung kommt neu hinzu, keine fällt weg, und der Vergleich mit der Prüfung davor zeigt wegen dieser Änderung nichts als neu oder behoben. Neu ist nur, was zu einer Beobachtung angezeigt wird: eine einklappbare Liste „Betroffene Stellen“ mit Seite, Selektor und dem Anfang des Elements, bis zu 25 je Beobachtung. Sie steht auch im JSON-Export, in der API und im Ausdruck.",
        ruleId: null,
        summary:
            "Bisher nannte eine Beobachtung zu einer Regel von axe-core nur die erste Stelle und zählte die übrigen; die Prüfungen von Reflow, Textabstand und Fokus nannten höchstens fünf Elemente im Satz, ohne Seite je Element. Jetzt führt der Bericht alle Stellen auf, die die Prüfung erfasst hat, nach Seite und Reihenfolge geordnet, und sagt, wie viele von wie vielen gezeigt werden, wenn die Liste gekürzt ist.",
        version: 27,
    },
    {
        date: "2026-12-12",
        headline: "Neu: Eine nicht vorhandene Adresse, die mit einer Seite statt mit 404 antwortet, wird gemeldet.",
        effect: "Die Prüfung fragt jetzt zusätzlich eine Adresse ab, die es auf keiner Website gibt. Antwortet die Website darauf mit einer Seite und dem Status Erfolg (auch nach einer Weiterleitung auf die Startseite), erscheint eine neue Beobachtung mit niedriger Gewichtung. Websites, die mit 404 oder 410 antworten, ändern sich nicht. Eine Website, die die Anfrage ablehnt oder mit einem Serverfehler antwortet, wird als „nicht geprüft“ geführt. Geprüft wird der Status, nicht, ob die Fehlerseite eigens gestaltet ist.",
        ruleId: "seo-not-found-status",
        summary:
            "Die Prüfung ruft eine feste, nicht vorhandene Adresse der Website auf und meldet, wenn sie nicht mit 404 oder 410 antwortet. Das ist eine Anfrage mehr je Prüfung, dazu eine für das Favicon, wenn die Startseite keines nennt.",
        version: 26,
    },
    {
        date: "2026-12-12",
        headline: "Neu: Eine Website ohne Favicon wird gemeldet.",
        effect: "Nennt die Startseite kein Favicon und liefert „/favicon.ico“ kein Bild (404, 410 oder eine HTML-Seite), erscheint eine neue Beobachtung mit niedriger Gewichtung. Websites mit einem Favicon-Link im Kopf der Startseite werden nicht zusätzlich abgefragt und ändern sich nicht. Lehnt die Website die Anfrage ab, wird sie als „nicht geprüft“ geführt.",
        ruleId: "seo-favicon-missing",
        summary:
            "Die Prüfung liest den Kopf der Startseite auf ein Favicon, mit Adresse auch von einem anderen Server oder als „data:“-Adresse. Nennt sie keines, fragt die Prüfung „/favicon.ico“ ab und meldet, wenn dort kein Bild liegt.",
        version: 26,
    },
    {
        date: "2026-12-12",
        headline: "Neu: Eine Seite ohne Viewport-Meta-Tag wird gemeldet.",
        effect: "Bei Websites, deren Seiten kein Meta-Tag „viewport“ haben, erscheint für jede solche Seite eine neue Beobachtung mit niedriger Gewichtung. Websites, deren Seiten das Tag haben, ändern sich nicht.",
        ruleId: "seo-viewport-missing",
        summary:
            "Die Prüfung meldet eine Seite, in deren Kopf das Meta-Tag „viewport“ fehlt oder leer ist. Ein Handy zeigt eine solche Seite als verkleinerte Desktop-Seite.",
        version: 26,
    },
    {
        date: "2026-12-12",
        headline: "Neu: Dieselbe Meta-Beschreibung auf mehreren Seiten wird gemeldet.",
        effect: "Bei Websites, auf denen mehrere gelesene Seiten dieselbe Meta-Beschreibung haben, erscheint für jede dieser Seiten eine neue Beobachtung mit niedriger Gewichtung, die die anderen Seiten nennt. Websites mit je eigenen Beschreibungen ändern sich nicht. Seiten ohne Beschreibung zählen nicht als gleich, sie meldet weiterhin die Prüfung auf fehlende Beschreibungen.",
        ruleId: "seo-meta-description-duplicate",
        summary:
            "Die Prüfung vergleicht die Meta-Beschreibungen der gelesenen Seiten, ohne auf Groß- und Kleinschreibung und doppelte Leerzeichen zu achten, wie sie es bei den Titeln schon tat.",
        version: 26,
    },
    {
        date: "2026-12-12",
        headline: "Neu: Eine Startseite ganz ohne Open-Graph-Angaben wird gemeldet.",
        effect: "Bei Websites, deren Startseite weder „og:title“ noch „og:image“ noch „twitter:card“ setzt, erscheint eine neue Beobachtung mit niedriger Gewichtung. Bisher blieb eine solche Seite ohne Beobachtung, weil die Prüfung auf ein fehlendes Vorschaubild nur Seiten meldete, die andere Angaben für geteilte Links setzen. Gemeldet wird nur die Startseite, nicht jede Seite einzeln.",
        ruleId: "seo-og-tags-missing",
        summary:
            "Die Prüfung meldet die Startseite, wenn sie keine der Angaben für geteilte Links setzt. Die bisherige Prüfung auf ein fehlendes Vorschaubild bleibt unverändert.",
        version: 26,
    },
    {
        date: "2026-12-12",
        headline: "Cookie-Banner, die ein Einwilligungswerkzeug erst nach acht Sekunden einblendet, werden jetzt gelesen.",
        effect: "Bei Websites, die das Skript eines Einwilligungswerkzeugs laden und deren Cookie-Banner erst nach mehr als acht Sekunden erscheint, werden die Schaltflächen und Schalter des Banners jetzt gelesen. Die Beobachtungen zu Banner, Schaltflächen und Schaltern erscheinen, wo vorher „nicht geprüft“ mit dem Grund „Banner nicht erkannt“ stand. Eine Website ohne ein solches Skript wird nicht länger abgewartet. Bei einer Website mit solchem Skript, deren Banner auch dann nicht erscheint (etwa weil er für den Standort der Prüfung nicht ausgespielt wird), dauert die Prüfung je Zustand bis zu neun Sekunden länger.",
        ruleId: null,
        summary:
            "Findet die Prüfung nach dem Warten keinen Banner, die Seite lädt aber ein Skript eines Einwilligungswerkzeugs (etwa Cookiebot, Usercentrics, OneTrust, Complianz oder Borlabs), wartet sie noch bis zu zweimal, solange die Zeit des Zustands reicht. Ein Banner, den ein solches Skript erst nach etwa zehn bis dreizehn Sekunden einblendet, wurde bisher nicht erkannt.",
        version: 25,
    },
    {
        date: "2026-12-12",
        headline: "Ein später Cookie-Banner, der nach dem Ablehnen wiederkommt, wird jetzt gesehen.",
        effect: "Bei Websites, deren Cookie-Banner erst nach mehr als vier Sekunden erscheint und nach „Ablehnen“ beim nächsten Laden wiederkommt, erscheint jetzt die Beobachtung, dass der Banner nach dem Ablehnen erneut gefragt hat, wo vorher nichts stand. Websites, deren Banner nach dem Ablehnen wegbleibt, ändern sich nicht. Bei Websites mit spätem Banner dauert die Prüfung des Zustands „Ablehnen“ bis zu viereinhalb Sekunden länger.",
        ruleId: "consent-asked-again-after-reject",
        summary:
            "Nach dem Neuladen sucht die Prüfung im Zustand „Ablehnen“ noch einmal nach dem Banner, wenn er schon beim ersten Laden erst nach dem Lesen der Seite erschien und beim Lesen nach dem Neuladen nicht zu sehen war. Bisher blieb ein später Banner, der nach dem Ablehnen wiederkam, unbemerkt.",
        version: 24,
    },
    {
        date: "2026-12-12",
        headline: "Eine leere DNS-Antwort gilt erst nach einer zweiten Abfrage als fehlender Mail-Eintrag.",
        effect: "Eine Website, bei der die Prüfung bisher meldete, die Domain habe keinen SPF-Eintrag, keinen DMARC-Eintrag oder keinen Mailserver, obwohl der Eintrag vorhanden ist, bekommt diese Beobachtung nicht mehr. Das betraf Prüfungen, bei denen der Namensserver des Systems eine leere Antwort gab, etwa aus einem Rechenzentrum. Fehlt der Eintrag wirklich, ändert sich nichts. Die Prüfung fragt dafür zusätzlich über HTTPS die öffentlichen DNS-Dienste von Cloudflare und Google nach dem Namen der Domain, nur wenn die erste Antwort leer war.",
        ruleId: null,
        summary:
            "Eine leere Antwort des Systems auf die Frage nach SPF, DMARC oder den Mailservern gilt nicht mehr sofort als „fehlt“. Die Prüfung fragt dann über HTTPS die öffentlichen DNS-Dienste von Cloudflare und Google. Haben sie Einträge, gelten diese; sind sie derselben Meinung oder antworten nicht, bleibt die leere Antwort stehen.",
        version: 23,
    },
    {
        date: "2026-12-12",
        headline: "Cookie-Banner, die erst nach vier bis acht Sekunden erscheinen, werden jetzt gelesen.",
        effect: "Bei Websites, deren Cookie-Banner erst nach vier bis acht Sekunden erscheint, werden die Schaltflächen und Schalter des Banners jetzt gelesen: Beobachtungen zu vorangekreuzten Schaltern, zu Schaltflächen und zur Beschriftung der Ablehnen-Schaltfläche erscheinen, wo vorher „nicht geprüft“ oder gar nichts stand. Die Cookies und Speichereinträge vor dem Klick werden bei einem solchen Banner zu einem späteren Zeitpunkt gelesen und können mehr enthalten. Ein Banner, der nach einer Ablehnung später als vier Sekunden wiederkommt, wird weiterhin nicht gesehen. Zeigt die Seite beim Lesen keine Schaltfläche des erkannten Banners und gibt es keinen Schalter, steht die Prüfung auf vorangekreuzte Schalter und auf mehrdeutige Beschriftung jetzt unter „nicht geprüft“ statt ohne Beobachtung.",
        ruleId: null,
        summary:
            "Findet die Prüfung im Zustand ohne Klick einen Banner erst nach dem Warten auf ihn, liest sie die Seite ein zweites Mal und nimmt dieses Lesen statt des ersten. Bisher blieb ein Banner, der nach etwa vier Sekunden erschien, im ersten Lesen unsichtbar; ein angekreuzter Schalter galt dann als nicht vorhanden. Die beiden Regeln, die schweigen, wenn sie nichts finden, melden jetzt „nicht geprüft“, wenn der Banner erkannt, aber beim Lesen nicht auf der Seite war.",
        version: 22,
    },
    {
        date: "2026-12-12",
        headline: "Die Prüfung wartet vier statt anderthalb Sekunden auf den Cookie-Banner.",
        effect: "Bei Websites, deren Cookie-Banner erst nach mehr als anderthalb Sekunden erscheint, werden die Schaltflächen und Schalter des Banners jetzt gelesen: Beobachtungen zu vorangekreuzten Schaltern und zu den Schaltflächen erscheinen, wo vorher „nicht geprüft“ oder gar nichts stand. Was die Seite zwischen anderthalb und vier Sekunden nach dem Laden lädt oder speichert, zählt jetzt als Aufruf vor dem Klick und nicht mehr als einer danach (beim Ablehnen und beim Akzeptieren; ohne Klick und mit Global Privacy Control zählte es schon vorher dazu). Deshalb kann eine Beobachtung zu Verbindungen und Einträgen vor dem Klick hinzukommen, die vorher nicht erschien. Das gilt auch für das Lesen nach dem Neuladen: Ein Banner, der nach „Ablehnen“ wiederkommt, wird auch dann erkannt, wenn er drei Sekunden braucht. Eine Prüfung dauert je Zustand bis zu fünf Sekunden länger. Ein Banner, der später als vier Sekunden erscheint, wird weiterhin nicht gelesen.",
        ruleId: null,
        summary:
            "Die Prüfung wartet nach dem ersten Laden und nach dem Neuladen vier statt anderthalb Sekunden, bevor sie die Seite liest. Viele Banner laden ihr eigenes Skript und erscheinen erst nach einigen Sekunden; ihre Schaltflächen und Schalter waren dann nicht im ersten Lesen. Die Wartezeit nach dem Klick bleibt bei anderthalb Sekunden.",
        version: 21,
    },
    {
        date: "2026-12-12",
        headline: "Die Regel zur Auswahl im Banner vergleicht nur noch das Laden nach dem Neuladen.",
        effect: "Eine Website, bei der ein Tracker vor dem Klick lädt und nach „Ablehnen“ wegfällt, bekommt die Beobachtung „Die Auswahl im Banner ändert nichts an einigen Verbindungen und Einträgen“ nicht mehr. Eine Website, bei der die Auswahl auch nach dem Neuladen nichts ändert, bekommt sie weiterhin. Die Beobachtung nennt jetzt immer die Phase nach dem Neuladen. Fehlt bei einem der vier Zustände das Neuladen, steht die Prüfung unter nicht geprüft.",
        ruleId: "consent-choice-changes-nothing",
        summary:
            "Die Regel vergleicht nur noch das Laden nach dem Neuladen in den vier Zuständen (ohne Klick, Ablehnen, Akzeptieren, Global Privacy Control). Das erste Laden fällt weg: Es liegt in jedem Zustand vor dem Klick und kann nicht zeigen, was eine Auswahl geändert hat. Ein Tracker, der nach einer Ablehnung nicht mehr geladen wird, galt deshalb zu Unrecht als von der Auswahl unberührt.",
        version: 20,
    },
    {
        date: "2026-12-11",
        headline: "Der Abgleich mit der Datenschutzerklärung kennt achtzehn Dienste mehr.",
        effect: "Der Abgleich arbeitet jetzt mit mehr Diensten, in beide Richtungen. Eine Website, die einen dieser Dienste lädt, ohne ihn in der Datenschutzerklärung zu nennen, bekommt die Beobachtung \"Geladene Dienste stehen nicht in der Datenschutzerklärung\". Eine Website, deren Datenschutzerklärung einen dieser Dienste nennt, ohne dass die Startseite ihn lädt, bekommt die Beobachtung mit geringem Gewicht, dass ein genannter Dienst nicht gesehen wurde. Lädt eine Website nur solche Dienste und nennt sie alle, kommt die Feststellung hinzu, dass die geladenen Dienste in der Datenschutzerklärung stehen. In Beobachtungen, die es schon gab, kann sich die Liste der Dienste ändern. Alle anderen Websites ändern sich nicht. Die erste Prüfung nach dieser Änderung gilt als Ausgangspunkt und löst keine Benachrichtigung aus.",
        ruleId: null,
        summary:
            "Der Abgleich der Datenschutzerklärung mit den geladenen Hosts kennt jetzt achtzehn Dienste mehr, darunter Google Analytics, Google Ads, Vimeo, Microsoft Clarity, Cloudflare, hCaptcha, Cookiebot, Mapbox, OpenStreetMap, Intercom, Font Awesome, Spotify, SoundCloud und Sentry. Jeder Eintrag stützt sich auf die Seite des Anbieters, die seinen Host nennt.",
        version: 19,
    },
    {
        date: "2026-12-06",
        headline: "Die Prüfung kann sich mit einem Testkonto anmelden.",
        effect: "Websites ohne gespeichertes Testkonto ändern sich nicht, außer im Wortlaut der Beobachtungen zur Kündigungsschaltfläche und zur Widerrufsfunktion, deren Schlusssatz nun je nach Lage lautet. Bei Websites mit gespeichertem Testkonto erscheinen Beobachtungen zu den Seiten hinter dem Login ab der ersten Prüfung nach der Umstellung, auch wenn sich an der Website nichts geändert hat. Gelingt die Anmeldung bei einer späteren Prüfung nicht, bleiben frühere Beobachtungen hinter dem Login unverändert stehen und gelten nicht als behoben; die Beobachtungen zur Kündigungsschaltfläche und zur Widerrufsfunktion werden dann nicht neu beurteilt.",
        ruleId: null,
        summary:
            "Die Prüfung kann sich mit einem Testkonto anmelden (Benutzername und Passwort, gespeichert in den Einstellungen der Website, nur im Plan Agency) und die dort aufgelisteten Seiten, höchstens zehn, hinter dem Login lesen: nur mit GET-Aufrufen, ohne etwas anzuklicken außer „Ablehnen“ im Cookie-Banner der Anmeldeseite, dem Absenden des Anmeldeformulars und am Ende einem Abmelden-Link, und nur auf der eigenen Website: Bis zum Absenden des Formulars erreicht sie keine andere Adresse als die der Website. Auf diesen Seiten meldet sie Verstöße gegen WCAG je Seite und je Regel mit dem Zusatz „hinter dem Login“, und die Prüfungen der Kündigungsschaltfläche und der Widerrufsfunktion lesen deren Links und Schaltflächen mit. Scheitert die Anmeldung, steht der Bereich unter „nicht geprüft“ mit dem Grund: falsches Passwort, Captcha, zweiter Faktor, Anmeldeformular nicht gefunden oder eine Erfolgsprüfung, die nicht zutrifft.",
        version: 18,
    },
    {
        date: "2026-12-06",
        headline: "KI-Crawler, strukturierte Daten und Sprachangaben werden jetzt geprüft.",
        effect: "Neue Beobachtungen zu KI-Crawlern, strukturierten Daten und Sprachangaben erscheinen ab der ersten Prüfung nach der Umstellung, auch wenn sich an der Website nichts geändert hat. Websites ohne strukturierte Daten und ohne Sprachangaben bleiben ohne Beobachtung dazu.",
        ruleId: null,
        summary:
            "Die Prüfung nennt, welche KI-Crawler die robots.txt zulässt und welche sie sperrt, nach Training, Suche und Abrufen im Auftrag eines Nutzers getrennt, als Information ohne Wertung. Sie liest JSON-LD und Microdata und meldet je Seite, wenn ein Block kein gültiges JSON ist, ein Eintrag keinen Typ hat oder eine Pflichtangabe fehlt, die Google für Produkt, Angebot, Organisation, lokales Unternehmen, Artikel, Brotkrumenpfad und Website nennt. Bei Shops meldet sie Produktseiten ohne Produktdaten. Sie prüft außerdem die Sprachangaben (hreflang): ungültige Codes, eine Seite, die sich nicht selbst nennt, und Sprachfassungen ohne Rückverweis. Ob eine Standardfassung (x-default) gewollt ist, fragt sie als Frage.",
        version: 16,
    },
    {
        date: "2026-12-06",
        headline: "Die Prüfung testet den Umbruch bei 320 Pixeln, Textabstände und den Tastaturfokus.",
        effect: "Neue Beobachtungen zu Umbruch, Textabständen und Tastaturfokus erscheinen ab der ersten Prüfung nach der Umstellung, auch wenn sich an der Website nichts geändert hat. Sie betreffen die ersten fünf Seiten der Auswahl. Ein Test, der auf einer Seite nicht abgeschlossen wird, steht unter nicht geprüft, und frühere Beobachtungen zu dieser Seite bleiben bis zur nächsten vollständigen Prüfung stehen.",
        ruleId: null,
        summary:
            "Die Prüfung testet im Browser, ob eine Seite bei 320 Pixeln Breite seitlich gescrollt werden muss, ob Text bei größeren Textabständen abgeschnitten wird und wohin die Tab-Taste den Fokus führt. Sie meldet einen Fokus, der hängen bleibt, einen Fokus ohne sichtbare Änderung, einen Fokus auf Elementen, die nicht zu sehen sind, und Sprünge um mehr als eine Bildschirmhöhe zurück. Die Anleitungen für die Kriterien 1.4.10, 1.4.12, 2.4.3 und 2.4.7 sagen, was der Test abdeckt und was eine Person prüfen muss.",
        version: 15,
    },
    {
        date: "2026-12-06",
        headline: "Die Einwilligungsregeln nennen das Lesedatum jeder Quelle.",
        effect: "Bei Seiten mit Google-Tags können sich Beobachtungen zum Einwilligungsmodus ab der ersten Prüfung nach der Umstellung in Art und Wortlaut ändern, auch wenn sich an der Website nichts geändert hat. Bei einer robots.txt mit einem Kommentar am Ende einer Sitemap-Zeile kann sich die Zahl der gemeldeten Sitemap-Zeilen ändern, und eine Sitemap-Zeile, die nur einen Kommentar enthält, zählt nicht mehr, sodass die Beobachtung „Die robots.txt verweist auf die Sitemap“ entfallen kann.",
        ruleId: null,
        summary:
            "Die Kopfzeile der Einwilligungsregeln nennt jetzt das Datum der zuletzt gelesenen Quelle und listet jede Quelle mit ihrem eigenen Lesedatum, statt für alle Regeln den Stand der Orientierungshilfe zu nennen. Die Beobachtungen zum Parameter gcs von Google stützen sich auf Googles Seite zum Einwilligungsmodus. Google beschreibt dort, dass gcs die Angaben zu ad_storage und analytics_storage überträgt, nicht aber den Aufbau des Werts. Deshalb gelten die beiden Regeln, die den Wert nach dem Ablehnen auswerten, als Heuristik, und ihr Text sagt, dass die Lesart der Ziffern auf beobachtetem Verhalten beruht. Eine Sitemap-Zeile in der robots.txt mit einem Kommentar am Zeilenende wird als die Adresse allein gelesen: dieselbe Adresse mit und ohne Kommentar zählt einmal, die Adresse zum Abrufen der Sitemap enthält den Kommentar nicht mehr, und eine Zeile, die nur aus einem Kommentar besteht, nennt keine Sitemap.",
        version: 14,
    },
    {
        date: "2026-12-05",
        headline: "Die Prüfung fragt die Adressen ab, auf die die gelesenen Seiten verlinken.",
        effect: "Neue Beobachtungen erscheinen ab der ersten Prüfung nach der Umstellung, auch wenn sich an der Website nichts geändert hat: eine je Seite mit Links, die ins Leere führen, und eine je Seite, die Inhalte über HTTP lädt. Eine Seite ohne solche Links und Inhalte bleibt ohne Beobachtung.",
        ruleId: null,
        summary:
            "Die Prüfung fragt jetzt die Adressen ab, auf die die gelesenen Seiten verlinken (höchstens 200 auf der eigenen Website und 100 auf anderen, je andere Website höchstens 4 Anfragen mit der robots.txt, den Wiederholungen und den Weiterleitungen), und meldet je Seite Links mit Status 404, 410 oder 5xx, nicht auflösbarem Namen, ungültigem Zertifikat, einer Weiterleitung im Kreis oder einer Verbindung, die abgelehnt oder abgebrochen wird (auch beim zweiten Versuch). Antworten mit 401, 403 oder 429 und fehlende Antworten fremder Websites zählen nicht als Fehler. Dazu meldet sie, wenn eine HTTPS-Seite Skripte, Frames, Stylesheets, Objekte, Einbettungen oder Bilder aus einem srcset (hoch) oder Bilder mit gewöhnlichem src und Medien (niedrig) über HTTP einbindet, aus dem Quelltext und, bei der Startseite, aus dem, was der Browser beim Laden gemeldet hat; Letzteres gilt auch für die einmalige kostenlose Prüfung. Die Adressen kommen reihum dran: Jede Prüfung fragt zuerst die ab, die noch nie oder am längsten nicht abgefragt wurden, und eine als defekt gemeldete Adresse bleibt gemeldet, bis sie erneut abgefragt wurde. Die robots.txt gilt dabei: Adressen, die sie für die Prüfung sperrt, werden nicht abgefragt. Die Prüfung der Links läuft nur bei regelmäßigen Prüfungen, nicht bei der einmaligen kostenlosen.",
        version: 13,
    },
    {
        date: "2026-12-05",
        headline: "Beobachtungen, die mehrere Seiten betreffen, stehen jetzt einzeln je Seite in der Liste.",
        effect: "Beobachtungen, die mehrere Seiten betreffen, stehen jetzt einzeln je Seite in der Liste: Statt einer Beobachtung zum doppelten Titel oder zum fehlenden Link zum Impressum gibt es eine für jede betroffene Seite. Bei der ersten Prüfung nach der Umstellung sehen Sie deshalb andere und oft mehr Einträge, auch wenn sich an der Website nichts geändert hat. Von einer bisher zusammengefassten Beobachtung behält nur der Eintrag der ersten Seite den Status „ignoriert“ oder „Fehlalarm“; die Einträge der übrigen Seiten stehen wieder offen.",
        ruleId: null,
        summary:
            "Beobachtungen, die davon abhingen, welche Seiten gelesen wurden (doppelter Titel, Link zu Impressum oder Datenschutzerklärung fehlt, zu lange Meta-Beschreibung), werden nun je Seite gemeldet und nennen diese Seite. Eine Beobachtung zu einer Seite ändert sich damit nicht, wenn eine Prüfung andere Seiten liest. Der zweite Klick zu Impressum und Datenschutzerklärung zählt nur über Startseite, Navigation, Rechtsseiten und angeheftete Seiten, und die Beobachtung zu einer Anschrift ohne Daten zum lokalen Unternehmen beruht nur auf Startseite, Navigation und angehefteten Seiten.",
        version: 12,
    },
    {
        date: "2026-12-05",
        headline: "Neue Beobachtungen und Fragen für Shops mit Elektrogeräten, Versandwaren und Tabakwaren.",
        effect: "Neue Beobachtungen und Fragen erscheinen ab der ersten Prüfung nach der Umstellung bei Shops, die Elektrogeräte, versandte Waren oder Tabakwaren anbieten, auch wenn sich an der Website nichts geändert hat. Websites ohne Shop bleiben ohne Beobachtung.",
        ruleId: null,
        summary:
            "Die Prüfung meldet, wenn ein Shop ein Elektrogerät anbietet und auf den gelesenen Seiten keine WEEE-Registrierungsnummer steht, und nennt dazu die Pflicht der Hersteller. Sie fragt Shops, die Waren versenden, ob sie im Verpackungsregister LUCID registriert sind, und Shops mit Tabakwaren oder nikotinhaltigen Erzeugnissen, wie sie sicherstellen, dass nur Volljährige sie erhalten.",
        version: 11,
    },
    {
        date: "2026-12-05",
        headline: "Die Prüfung fragt, ob ein Chat zu Beginn sagt, dass man mit einer KI schreibt.",
        effect: "Eine neue Frage erscheint ab der ersten Prüfung nach der Umstellung bei Websites mit einem Chat von einem bekannten Anbieter von Chatbot-Plattformen, auch wenn sich an der Website nichts geändert hat. Websites ohne einen solchen Chat bleiben ohne Beobachtung.",
        ruleId: "legal-ai-chat-disclosure-question",
        summary:
            "Die Prüfung erkennt Chats einiger Anbieter von Chatbot-Plattformen an ihren Adressen und fragt, ob der Chat zu Beginn sagt, dass man mit einer KI schreibt. Grundlage ist Artikel 50 Absatz 1 der KI-Verordnung, der die Anbieter solcher Systeme verpflichtet. Ob der Chat eine KI nutzt, lässt sich von außen nicht sehen.",
        version: 10,
    },
    {
        date: "2026-12-05",
        headline: "Die Prüfung meldet, wenn Google-Tags nach dem Ablehnen den Speicher als erlaubt melden.",
        effect: "Neue Beobachtungen zum Google-Einwilligungsmodus erscheinen ab der ersten Prüfung nach der Umstellung, auch wenn sich an der Website nichts geändert hat. Seiten ohne Google-Tags bleiben ohne Beobachtung.",
        ruleId: null,
        summary:
            "Die Prüfung liest den Parameter gcs der Anfragen an Google und meldet, wenn die Google-Tags nach dem Ablehnen im Banner den Speicher als erlaubt melden. Sie fragt außerdem, ob Google-Tags schon vor der Auswahl Pings mit dem Status verweigert senden sollen, und nennt es positiv, wenn nach dem Ablehnen alle Anfragen den Status verweigert tragen.",
        version: 9,
    },
    {
        date: "2026-12-05",
        headline: "Die Prüfung liest den SPF- und den DMARC-Eintrag der Domain.",
        effect: "Neue Beobachtungen zu SPF und DMARC erscheinen ab der ersten Prüfung nach der Umstellung, auch wenn sich an der Website nichts geändert hat. Eine Domain ohne E-Mail-Verkehr bleibt ohne Beobachtung.",
        ruleId: null,
        summary:
            "Die Prüfung liest den SPF- und den DMARC-Eintrag der Domain, wenn die Domain E-Mails empfängt oder im Impressum als E-Mail-Adresse genannt wird. Sie meldet fehlende Einträge, einen SPF-Eintrag, der jeden Absender zulässt, und einen DMARC-Eintrag, der nur beobachtet. Ist die Abfrage nicht möglich, steht sie unter nicht geprüft.",
        version: 8,
    },
    {
        date: "2026-12-05",
        headline: "Die Prüfung warnt, bevor das Zertifikat der Website abläuft.",
        effect: "Neue Beobachtungen zum Zertifikat und zur Domain erscheinen ab der ersten Prüfung nach der Umstellung, auch wenn sich an der Website nichts geändert hat.",
        ruleId: null,
        summary:
            "Die Prüfung warnt, bevor das Zertifikat der Website abläuft, und bei einer Prüfung im Dienst auch, bevor die Domain abläuft. Ein Zertifikat mit kurzer Laufzeit wird nicht deswegen gemeldet. Bei Domains, deren Register kein Ablaufdatum nennt (zum Beispiel .de), gibt es keine Beobachtung.",
        version: 7,
    },
    {
        date: "2026-12-05",
        headline: "Die Prüfung kennt alle Seiten aus der Sitemap und liest von jedem Bereich eine Seite.",
        effect: "Es können Beobachtungen zu Seiten erscheinen, die bisher nie gelesen wurden, auch wenn sich an der Website nichts geändert hat.",
        ruleId: null,
        summary:
            "Die Prüfung kennt jetzt alle Seiten, die eine Website in ihrer Sitemap nennt (oder die sie über Links findet), und liest von jedem Bereich der Website eine Seite. Weitere Seiten kommen in den folgenden Prüfungen an die Reihe, bis die ganze Website durchgesehen ist.",
        version: 6,
    },
    {
        date: "2026-12-05",
        headline: "Die Prüfung misst die Ladezeit der Startseite und angehefteter Unterseiten.",
        effect: "Neue Beobachtungen zur Ladezeit erscheinen ab der ersten Prüfung nach der Umstellung, auch wenn sich an der Website nichts geändert hat.",
        ruleId: null,
        summary:
            "Die Prüfung misst die Ladezeit der Startseite und von bis zu vier angehefteten Unterseiten wie auf einem Handy über eine langsame Mobilverbindung, und meldet langsame Seiten mit einer Anleitung zum Beheben.",
        version: 5,
    },
    {
        date: "2026-12-05",
        headline: "Ein eingebetteter Inhalt, den die Prüfung nicht laden durfte, wird als nicht geprüft genannt.",
        effect: "Eine Startseite mit eingebettetem Video oder eingebetteter Karte zählt nicht mehr als ohne Beobachtung, wenn der eingebettete Inhalt nicht geladen werden konnte.",
        ruleId: "consent-frame-not-loaded",
        summary: "Ein eingebetteter Inhalt, den die Prüfung nicht laden durfte, wird jetzt als nicht geprüft genannt.",
        version: 4,
    },
    {
        date: "2026-12-04",
        headline: "Ab Version 3 steht jede Änderung an den Regeln hier.",
        effect: "Keine. Diese Liste beginnt mit Version 3; frühere Änderungen sind nicht festgehalten.",
        ruleId: null,
        summary: "Ab Regelwerk Version 3 steht jede Änderung an den Regeln hier. Was davor galt, ist nicht einzeln dokumentiert.",
        version: 3,
    },
];
