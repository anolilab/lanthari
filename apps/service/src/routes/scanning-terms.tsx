import { createFileRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { OPERATOR_EMAIL } from "~/brand";
import { legalHead } from "~/components/legal/legal-head";
import { LegalPage } from "~/components/legal/legal-page";
import { CHECKER_NAME, CHECKER_USER_AGENT } from "~/lib/checker-identity";


/** The facts a site owner looks up most, as a table; each row repeats what the sections below say. */
const AT_A_GLANCE: ReadonlyArray<readonly [string, ReactNode]> = [
    ["Name der Seitenabfragen", <code key="agent">{CHECKER_USER_AGENT}</code>],
    ["Name der Nachweisprüfung", <code key="verify">LanthariVerify/1.0</code>],
    ["Gleichzeitige Anfragen", "höchstens 4 je Website, höchstens 8 insgesamt"],
    ["Feste Adressen (nur bestätigte Domains)", <>Höchstens 12 Anfragen, von jeder Antwort höchstens die ersten 200 Byte, nichts davon gespeichert oder angezeigt. Die einmalige kostenlose Prüfung fragt keine davon ab.</>],
    ["Dateien für KI-Assistenten (nur bestätigte Domains)", <>Höchstens 14 weitere Anfragen: <code>/llms.txt</code>, <code>/.well-known/tdmrep.json</code>, die Startseite mit dem Header <code>Accept: text/markdown</code>, sechs Dateien unter <code>/.well-known/</code> für KI-Agenten, bei einem Shop zwei weitere und höchstens drei Skill-Dateien aus einem Verzeichnis auf derselben Website. Die einmalige kostenlose Prüfung sendet keine davon.</>],
    [
        "Besuch unter dem Namen von KI-Crawlern (nur bestätigte Domains)",
        <>Höchstens einmal in 30 Tagen, höchstens 4 Anfragen nacheinander, nur die Startseite: je eine mit dem User-Agent von OAI-SearchBot und von PerplexityBot und eine mit dem eigenen Namen der Prüfung zum Vergleich. Die einmalige kostenlose Prüfung macht ihn nie.</>,
    ],
    ["Zeitgrenzen", "höchstens 10 Sekunden je Anfrage, höchstens 20 Sekunden für das Lesen einer Website"],
    ["robots.txt", <>Ein Abschnitt für <code>{CHECKER_NAME}</code> gilt allein, sonst der für alle Programme. Die einmalige kostenlose Prüfung liest keine Seite, die er sperrt, auch nicht die Startseite; sperrt er die Startseite oder antwortet die Datei mit einem Serverfehler oder gar nicht, findet keine kostenlose Prüfung statt. Prüfungen bestätigter Domains lesen die Startseite, die Navigation, die Rechtsseiten und die angehefteten Seiten trotzdem; was er für ausgewählte Seiten sperrt, wird auch dort nicht gelesen.</>],
    ["IP-Adressen", "wechselnd, es gibt keine Liste; in einer Firewall lässt sich die Prüfung nach dem User-Agent zulassen"],
    ["Seiten je Prüfung", "höchstens 150"],
    ["Regelmäßige Prüfungen", "nur für Seiten, deren Inhaber seine Domain bestätigt hat"],
];

export const Route = createFileRoute("/scanning-terms")({
    head: () => legalHead("Prüfbedingungen"),
    component: () => (
        <LegalPage
            draft={false}
            intro="Was die Prüfung tut, woran man sie erkennt und wann sie eine Seite regelmäßig besucht. Für Kunden sind diese Prüfbedingungen Teil der Leistungsbeschreibung nach den Nutzungsbedingungen; für Betreiber geprüfter Websites beschreiben sie, wie die Prüfung ihre Website aufruft."
            sections={[
                {
                    body: (
                        <div className="overflow-x-auto border">
                            <table className="text-body-sm w-full border-collapse text-start">
                                <tbody className="max-[639px]:grid">
                                    {AT_A_GLANCE.map(([label, value]) => (
                                        <tr className="not-first:border-t max-[639px]:grid" key={label}>
                                            <th className="bg-muted px-4 py-2.5 text-start align-top font-semibold min-[640px]:w-60" scope="row">
                                                {label}
                                            </th>
                                            <td className="px-4 py-2.5 align-top">{value}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    ),
                    title: "Auf einen Blick",
                },
                { body: <p>Die Prüfung liest öffentlich erreichbare Seiten einer Domain, wie es ein Besucher tut: Seiten laden, Kopfzeilen und Quelltext lesen und, soweit ein Browser zur Verfügung steht, Einwilligungsbanner und Barrierefreiheit prüfen. Beim ersten Laden vermerkt die Prüfung außerdem, was der Browser über eine HTTPS-Seite meldet, die etwas über HTTP anfordert, ohne selbst eine Anfrage dafür zu stellen. Sie meldet Beobachtungen, keine Rechtsbewertung.</p>, title: "Was geprüft wird" },
                {
                    body: (
                        <>
                            <p>Die Seitenabfragen der Prüfung senden den User-Agent <code>{CHECKER_USER_AGENT}</code>. Die Adresse darin führt zu dieser Seite. Eine Ausnahme gibt es nur bei den Prüfungen einer bestätigten Domain: Höchstens einmal in 30 Tagen ruft die Prüfung die Startseite mit dem Namen von zwei KI-Crawlern ab (siehe den Abschnitt „Besuch unter dem Namen von KI-Crawlern“).</p>
                            <p>Die Nachweisprüfung ruft die Startseite, den Pfad <code>/.well-known/lanthari.txt</code> und einen DNS-Eintrag ab und meldet sich mit dem Namen <code>LanthariVerify/1.0</code>.</p>
                            <p>Die Anfragen kommen von wechselnden IP-Adressen, eine Liste von IP-Adressen gibt es nicht. Wer die Seitenabfragen in einer Firewall zulassen will, tut das nach dem User-Agent. Die Browser-Besuche für Einwilligungsbanner und Barrierefreiheit senden diesen Namen nicht, der Browser, in dem sie laufen, nennt sich selbst.</p>
                            <p>Bei den Prüfungen einer bestätigten Domain senden die Seitenabfragen und die Browser-Besuche zusätzlich den Header <code>X-Lanthari-Check</code> mit einem geheimen Wert, sobald ihn die Betreiber in den Einstellungen der Website zum ersten Mal abgerufen haben. Der Test eines Logins sendet ihn ebenso, mit denselben Grenzen. Der Nachweis der Domain sendet ihn nicht. Nur sie und die Administratoren der Organisation sehen ihn dort. Wer den Wert in einer Regel der Firewall oder Bot-Abwehr einträgt („Header <code>X-Lanthari-Check</code> hat diesen Wert: Bot-Prüfungen überspringen oder durchlassen“), lässt die Prüfung auch für die Browser-Besuche durch, sofern die Bot-Abwehr solche Regeln erlaubt. Der Header geht nur über https und nur an die bestätigte Adresse, mit oder ohne www, an keine andere Adresse und auch nicht nach einer Weiterleitung auf eine andere Adresse. Nicht jede Anfrage des Browsers trägt ihn. Bei Cloudflare lässt sich laut dessen Dokumentation (Stand 21. Dezember 2026) die Prüfung in den kostenpflichtigen Tarifen mit einer eigenen Regel durchlassen, deren Bedingung dieser Header mit dem Wert ist und deren Aktion „Skip“ die Option „All Super Bot Fight Mode rules“ hat. Den Bot Fight Mode des kostenlosen Tarifs kann keine Regel überspringen, er lässt sich nur ausschalten. Eine Regel auf IP-Adressen hilft nicht, weil die Prüfung keine festen Adressen hat. Wer den Wert kennt, kann die Bot-Abwehr dieser Website umgehen: Die Betreiber können ihn in den Einstellungen jederzeit neu erzeugen: Die Prüfung sendet ab dann nur den neuen Wert, der alte lässt Anfragen aber weiter durch, bis er in der Regel ersetzt ist. Die einmalige kostenlose Prüfung sendet den Header nie und lässt sich auf diesem Weg nicht zulassen.</p>
                        </>
                    ),
                    title: "Woran man die Prüfung erkennt",
                },
                {
                    body: (
                        <>
                            <p>Für drei Auswertungen fragt die Prüfung nicht die Website, sondern einen öffentlichen Dienst nach der Domain: für das Ablaufdatum, für die Mail- und CAA-Einträge und für den DS-Eintrag. Das Ablaufdatum und den DS-Eintrag fragen nur die Prüfungen im Dienst ab, die einmalige kostenlose Prüfung nicht. Übermittelt wird nur die registrierbare Domain, bei den Mail-Einträgen auch <code>_dmarc.</code>, <code>_mta-sts.</code> oder <code>_smtp._tls.</code> davor, keine Seiteninhalte.</p>
                            <p>Für das Ablaufdatum der Domain lädt die Prüfung bei <code>data.iana.org</code> die öffentliche Liste, welcher RDAP-Dienst für welche Endung zuständig ist (ohne die Domain zu nennen), und fragt dann bei dem Dienst, dem Register der Endung, nach der registrierbaren Domain.</p>
                            <p>Für die Mail-Einträge (MX, SPF, DMARC, bei einer Domain mit Mailservern auch MTA-STS und TLS-RPT) und die CAA-Einträge fragt die Prüfung zuerst das normale DNS. Beim CAA-Eintrag fragt sie dort auch nach dem Namen der Website und den Namen bis zur Domain, so wie es Zertifizierungsstellen tun. Bleibt die Antwort leer (beim CAA-Eintrag auch, wenn keine Antwort kam), fragt sie ersatzweise bei Cloudflare (<code>cloudflare-dns.com</code>) und, wenn dort keine Antwort kommt, bei Google (<code>dns.google</code>), und zwar nur nach der registrierbaren Domain.</p>
                            <p>Den DS-Eintrag der Domain (DNSSEC) kann das normale DNS der Prüfung nicht abfragen. Ihn fragt die Prüfung nur bei den Prüfungen im Dienst ab, nicht bei der einmaligen kostenlosen: zuerst bei Cloudflare und nur dann bei Google, wenn Cloudflare keine Antwort gibt, ebenfalls nur für die registrierbare Domain. Bei der kostenlosen Prüfung stehen die Regeln zu DNSSEC unter „nicht geprüft“.</p>
                            <p>Diese Dienste sehen die Adresse des Servers, der die Prüfung ausführt.</p>
                        </>
                    ),
                    title: "Abfragen bei öffentlichen Diensten",
                },
                { body: <p>Regelmäßige Prüfungen laufen nur für Seiten, deren Inhaber seine Domain bestätigt hat. Die einmalige kostenlose Prüfung braucht keinen Nachweis, ist aber pro Besucher und insgesamt begrenzt.</p>, title: "Wann die Prüfung wiederkommt" },
                { body: <p>Regelmäßige Prüfungen, Prüfungen auf Abruf und Prüfungen hinter einem Login startet nur, wer die Website betreibt oder vom Betreiber beauftragt ist, und erst nach dem Nachweis der Domain. Einen Login nutzt die Prüfung nur, wenn der Kunde ein Testkonto hinterlegt und zugesichert hat, dass der Betreiber zugestimmt hat. Die einmalige kostenlose Prüfung liest nur öffentlich erreichbare Seiten und meldet sich nirgends an.</p>, title: "Wer eine Prüfung starten darf" },
                {
                    body: (
                        <>
                            <p>Bei Prüfungen einer bestätigten Domain werden immer die Startseite, bis zu 8 Seiten aus der Navigation, die Rechtsseiten und die angehefteten Seiten gelesen. Die einmalige kostenlose Prüfung hat keine angehefteten Seiten und liest die Startseite, die Navigation und die Rechtsseiten nur, soweit die robots.txt sie nicht sperrt (siehe unten). Dazu kommen aus jedem Bereich der Website, also dem ersten Teil der Adresse, eine Seite und weitere Seiten, bis die Zahl erreicht ist, die der Plan erlaubt: 20, 60 oder 150 weitere Seiten, bei der einmaligen kostenlosen Prüfung 20 weitere Seiten. Eine Prüfung liest insgesamt höchstens 150 Seiten.</p>
                            <p>Die Liste aller Seiten stammt aus der Sitemap: den Dateien, die robots.txt nennt, sonst <code>/sitemap.xml</code> und, bei Prüfungen mit mehr als 20 weiteren Seiten, auch <code>/sitemap_index.xml</code>. Gelesen werden auch komprimierte Dateien und Index-Dateien bis zu 3 Ebenen tief, nur auf der Website selbst.</p>
                            <p>Die kostenlose Prüfung und jede Prüfung mit höchstens 20 weiteren Seiten liest höchstens 5 Dateien und 200 Adressen, eine Prüfung mit mehr weiteren Seiten höchstens 50 Dateien und 10.000 Adressen. Hat eine Website keine brauchbare Sitemap, folgt die Prüfung den Links der gelesenen Seiten, innerhalb derselben Website.</p>
                            <p>Nennt robots.txt einen Abschnitt für <code>{CHECKER_NAME}</code>, gilt nur dieser, sonst der Abschnitt für alle Programme. Seine Disallow-Regeln gelten für die ausgewählten Seiten: Was sie sperren, wird nicht gelesen. Die Zeile Crawl-delay wird nicht angewendet.</p>
                            <p>Die einmalige kostenlose Prüfung wendet die Regeln auf jede Seite an, die sie liest, auch auf die Startseite, die Navigation, die Rechtsseiten und die Seiten, die der Browser öffnet, und prüft jede Weiterleitung, bevor sie ihr folgt. Sie fragt zuerst die robots.txt ab, bevor sie eine Seite der Website abruft und bevor sie einen Browser öffnet. Sperrt die robots.txt die Startseite, oder antwortet sie mit einem Serverfehler oder gar nicht, findet keine kostenlose Prüfung statt: Die Prüfung fragt dann nur die robots.txt ab, bei einer Startseite, die weiterleitet, auch den Status der Weiterleitungen, und liest keinen Seiteninhalt. Sie nennt im Ergebnis die robots.txt als Grund. Leitet die Startseite erst danach auf eine Adresse um, die die robots.txt sperrt, fragt die Prüfung diese Adresse nie ab. Was sie bis dahin von der Startseite und im Browser gelesen hat, verwirft sie, ohne es zu speichern oder auszugeben. Leitet die Startseite auf eine andere Adresse derselben Website weiter, gilt dort die robots.txt dieser Adresse, bevor die Seite gelesen wird. Eine Seite, die die robots.txt sperrt, meldet der Bericht als nicht gelesen und nicht als fehlend. Die Sitemap-Dateien, die die robots.txt selbst nennt, liest die Prüfung weiterhin.</p>
                            <p>Bei Prüfungen einer Domain, deren Inhaber sie bestätigt hat, gelten die Regeln nur für die ausgewählten Seiten. Die Startseite, die Navigation, die Rechtsseiten und die angehefteten Seiten liest die Prüfung dort weiter, weil der Betreiber die Domain bestätigt hat.</p>
                            <p>Antwortet robots.txt mit einem Serverfehler oder gar nicht, gilt die Website als gesperrt: Die Prüfung liest dann weder eine Sitemap noch weitere Seiten. Leitet die Startseite auf eine andere Website weiter, liest die Prüfung deren Sitemap und Seiten nicht.</p>
                        </>
                    ),
                    title: "Welche Seiten gelesen werden",
                },
                {
                    body: (
                        <>
                            <p>Nur bei den Prüfungen einer bestätigten Domain, nie bei der einmaligen kostenlosen Prüfung, fragt die Prüfung als letzten Schritt höchstens 12 feste Adressen der Website ab, auf die keine Seite verlinkt: <code>/.git/HEAD</code>, <code>/.svn/entries</code>, <code>/.env</code>, <code>/wp-config.php.bak</code>, <code>/backup.zip</code>, <code>/dump.sql</code>, <code>/.DS_Store</code>, <code>/uploads/</code>, <code>/backup/</code>, <code>/backups/</code>, <code>/.well-known/security.txt</code> und, wenn dort keine Datei liegt, <code>/security.txt</code>. Die Liste ist fest und wird nie aus dem Inhalt der Website gebildet. Die einmalige kostenlose Prüfung liest keine dieser Adressen.</p>
                            <p>Jede Adresse wird mit GET und dem Header <code>Range: bytes=0-199</code> abgefragt, ohne Komprimierung. Von jeder Antwort behält die Prüfung höchstens die ersten 200 Byte und schließt dann die Verbindung. Das Netzwerk liefert die Antwort in Stücken, und die Prüfung nimmt ein ganzes Stück entgegen, auch wenn es länger als 200 Byte ist, bevor sie den Anfang behält. Eine Weiterleitung wird nicht verfolgt, auch nicht auf eine Adresse derselben Website, und gilt als nicht abrufbar, bei der security.txt als nicht geprüft. Die Abfragen gehen nur an die bestätigte Adresse, mit oder ohne www: Führt die Startseite auf eine andere Adresse, auch eine, die derselben Domain oder demselben Anbieter gehört, fragt die Prüfung dort nichts ab. Eine Adresse gilt nur als abrufbar, wenn der Anfang der Antwort zu der Datei passt, die dort zu erwarten ist, etwa „ref:“ in <code>/.git/HEAD</code>, Zeilen im Format SCHLÜSSEL=Wert in <code>/.env</code>, „Index of“ bei einer Verzeichnisliste oder die Kennung eines Zip-Archivs. Eine Fehlerseite mit Status 200 zählt nicht.</p>
                            <p>Von jeder Antwort behält die Prüfung nur, ob die Adresse abrufbar ist, nicht ihren Inhalt: Er wird nicht gespeichert, nicht im Bericht oder in einem Auszug gezeigt, nicht protokolliert und nicht weitergegeben. Der Bericht nennt bei einem Fund nur die Adresse und die Art der Datei. Bei der <code>security.txt</code> wird zusätzlich gelesen, ob eine Zeile Contact und eine Zeile Expires mit einem Datum in der Zukunft in den ersten 200 Byte stehen.</p>
                            <p>Für diese Abfragen gilt die robots.txt nicht, weil der Inhaber der Domain die Prüfung beauftragt hat. Antwortet die Website auf eine Datei, die nicht öffentlich sein soll, mit 401 oder 403, gilt sie als nicht abrufbar. Bei 429, einem Serverfehler, einer Prüfseite gegen automatische Abrufe oder gar keiner Antwort gilt die Adresse als nicht geprüft und nicht als nicht abrufbar, bei der security.txt auch bei 401 und 403. Für die Abfragen gelten die Grenzen zu gleichzeitigen Anfragen, Zeit und Sperre nach 429 wie für alle anderen.</p>
                        </>
                    ),
                    title: "Feste Adressen bei bestätigten Domains",
                },
                {
                    body: (
                        <>
                            <p>Nur bei den Prüfungen einer bestätigten Domain, nie bei der einmaligen kostenlosen Prüfung, stellt die Prüfung nach den festen Adressen weitere Anfragen, um zu sehen, was die Website KI-Assistenten und Agenten zeigt. Es sind drei: <code>/llms.txt</code>, <code>/.well-known/tdmrep.json</code> und die Startseite mit dem Header <code>Accept: text/markdown</code>. Dazu kommen sechs Dateien, die Standards für KI-Agenten vorsehen, alle unter <code>/.well-known/</code>: <code>api-catalog</code> (RFC 9727), <code>oauth-authorization-server</code> (RFC 8414), <code>oauth-protected-resource</code> (RFC 9728), <code>ai-catalog.json</code> (der KI-Katalog, über den MCP-Server gefunden werden), <code>agent-card.json</code> (die Visitenkarte eines A2A-Agenten) und <code>agent-skills/index.json</code> (das Verzeichnis von Agenten-Fähigkeiten). Erkennt die Prüfung die Website als Shop, fragt sie zwei weitere ab: <code>/.well-known/ucp</code> und <code>/.well-known/acp.json</code>. Und steht in einem Verzeichnis von Agenten-Fähigkeiten, das einen Fingerabdruck je Datei nennt, eine Datei auf derselben Website, fragt die Prüfung diese Datei ab, höchstens drei. Das sind höchstens 14 Anfragen, bei einer Website ohne Shop und ohne solches Verzeichnis 9. Zusammen mit den festen Adressen sind es höchstens 26 Anfragen im selben Zeitfenster von 10 Sekunden, das sich nicht verlängert. Die Adressen sind fest. Nur die höchstens drei Skill-Dateien bildet die Prüfung aus dem Verzeichnis der Website, und nur, wenn sie auf derselben Website mit https liegen, ohne Zugangsdaten, Parameter und Anker in der Adresse. Die einmalige kostenlose Prüfung sendet keine dieser Anfragen und zeigt im Bericht keine Zeile der Gruppe „KI-Assistenten“.</p>
                            <p>Die Anfragen gehen mit GET nur an die bestätigte Adresse, mit oder ohne www, durch dieselbe Absicherung und mit denselben Grenzen für gleichzeitige Anfragen, Zeit und Sperre nach 429 wie alle anderen. Weiterleitungen werden nicht verfolgt. Die Anfrage nach Markdown unterscheidet sich von der Seitenabfrage nur im Header <code>Accept</code>, ohne <code>Range</code> und ohne andere Kodierung. Die Dateien für KI-Agenten fragt die Prüfung mit einem <code>Accept</code> ab, das JSON nennt, beim API-Katalog auch <code>application/linkset+json</code>. Die Prüfung liest von jeder Antwort höchstens 256 KB, von der <code>tdmrep.json</code> höchstens 16 KB, und beurteilt bei der <code>llms.txt</code> und der Antwort auf die Anfrage nach Markdown die ersten 2.000 Byte. Eine Datei, die länger ist als das, was die Prüfung liest, gilt als nicht geprüft. Eine Antwort, die eine HTML-Seite ist, dieselbe Seite wie die der Website für eine Adresse, die es nicht gibt, ein anderer Medientyp als JSON, ein JSON-Fehlerobjekt ohne eines der Felder des Standards, eine Weiterleitung oder eine andere Antwort als 200 ist, gilt als keine Datei. Bei 401, 403, 429, einem Serverfehler, einer Prüfseite gegen automatische Abrufe oder gar keiner Antwort gilt die Datei als nicht geprüft und nicht als nicht vorhanden.</p>
                            <p>Von jeder Antwort behält die Prüfung nur das Urteil: ob die Datei da ist, ob sie als JSON lesbar ist und die Felder hat, die der Standard verlangt, ob bei der OAuth-Beschreibung die Adresse im Feld <code>issuer</code> oder <code>resource</code> zu der Adresse der Datei passt, ob der SHA-256-Wert einer Skill-Datei dem Fingerabdruck im Verzeichnis entspricht, ob die Datei etwas enthält, das wie ein Schlüssel oder Token bekannter Dienste aussieht (nur die Art, nie der Wert), ob die llms.txt mit der Überschrift beginnt, die ihr Format verlangt, ob die Antwort auf die Anfrage nach Markdown Markdown ist oder ein Fehlerstatus, und welche Regeln der Datei <code>tdmrep.json</code> die Startseite betreffen. Der Inhalt wird nicht gespeichert, nicht im Bericht gezeigt und nicht protokolliert, auch kein Teil eines Schlüssels. Dazu liest die Prüfung die robots.txt, die Antwort-Header und die Meta-Tags der Startseite aus, die sie ohnehin gelesen hat, und ob dort ein Formular das WebMCP-Attribut <code>toolname</code> trägt. Eine fehlende Datei ist kein Befund. Die Prüfung sagt nicht, ob ein Vorbehalt der Nutzung für KI-Training rechtlich wirksam ist.</p>
                        </>
                    ),
                    title: "Dateien für KI-Assistenten bei bestätigten Domains",
                },
                {
                    body: (
                        <>
                            <p>Nur bei den Prüfungen einer bestätigten Domain, nie bei der einmaligen kostenlosen Prüfung, ruft die Prüfung als letzten Schritt die Startseite zusätzlich unter dem Namen von zwei KI-Crawlern ab: <code>OAI-SearchBot</code> von OpenAI und <code>PerplexityBot</code> von Perplexity. Dafür sendet sie den User-Agent, den der Betreiber in seiner Dokumentation nennt, also nicht den eigenen Namen der Prüfung. Die Quellen: <code>developers.openai.com/api/docs/bots</code> und <code>docs.perplexity.ai/guides/bots</code>, gelesen am 23. Dezember 2026. Die Abfragen kommen weiterhin von der Adresse der Prüfung, nicht von denen der Betreiber.</p>
                            <p>Der Grund: Die Betreiber raten, ihren Crawler nach Namen und nach ihren veröffentlichten Adressen zuzulassen, und viele Schutzdienste prüfen beides zusammen. Die Prüfung zeigt deshalb, wie die Startseite auf diese Namen antwortet, damit Betreiber einer Website sehen, ob ein Schutz sie abweist. Eine Abweisung ist bei einer gut geschützten Website normal und kein Beweis, dass der echte Crawler ausgesperrt ist. Der Bericht zeigt das Ergebnis als Information, nie als Befund, und mit dem Datum des Besuchs.</p>
                            <p>So oft und so viel: Der Dienst merkt sich pro Website, wann der Besuch zuletzt angefordert wurde, und fordert ihn höchstens einmal in 30 Tagen an. In den Prüfungen dazwischen zeigt der Bericht das letzte Ergebnis mit seinem Datum. Ein Besuch besteht aus höchstens 4 Anfragen, eine nach der anderen, jede mit GET auf die Startseite, ohne Weiterleitung zu folgen und mit nur den ersten 32 KB der Antwort: zuerst eine Anfrage mit dem eigenen Namen der Prüfung zum Vergleich, dann je eine unter dem Namen jedes Crawlers, und wurde einer abgewiesen, noch einmal die zum Vergleich. Sie laufen im selben Zeitfenster von 10 Sekunden wie die übrigen festen Adressen und Dateien, das sich nicht verlängert. Zusammen mit deren höchstens 26 Anfragen sind es also höchstens 30. Bleibt zu wenig Zeit, findet der Besuch nicht statt.</p>
                            <p>Wann er nicht stattfindet: Hat die Inhaberin oder der Inhaber der Organisation den Nutzungsbedingungen in der Version 2026-12-23 oder einer späteren nicht zugestimmt, gibt es keinen Besuch. Sperrt die robots.txt die Startseite für einen der beiden Namen, wird dieser Name nicht abgerufen. Lässt sich die robots.txt nicht lesen, hat die Website die Prüfung um Ruhe gebeten (429 oder 503 mit <code>Retry-After</code>) oder wurde die Startseite nicht mit 200 beantwortet, gibt es keinen Besuch. Die Anfragen des Besuchs senden den geheimen Header <code>X-Lanthari-Check</code> nicht, auch die zum Vergleich nicht, sonst bewiese das Ergebnis nichts. Antwortet die Website auf einen der Namen mit 401, 403, 429, 503 oder mit der Seite einer Bot-Abwehr, während die Anfragen zum Vergleich mit 200 beantwortet werden, steht im Bericht „abgewiesen“. Jede andere Antwort, eine Weiterleitung eingeschlossen, oder ein Vergleich, der selbst nicht mit 200 beantwortet wird, steht als „nicht beurteilbar“. Eine Abweisung des Besuchs sperrt die Website für die übrige Prüfung nicht: Er ist der letzte Schritt. Von jeder Antwort behält die Prüfung nur das Urteil, nie den Inhalt.</p>
                        </>
                    ),
                    title: "Besuch unter dem Namen von KI-Crawlern",
                },
                {
                    body: (
                        <>
                            <p>Nur bei den regelmäßigen Prüfungen, nicht bei der einmaligen kostenlosen, fragt die Prüfung auch die Adressen ab, auf die die gelesenen Seiten verlinken, auf der Website selbst und auf anderen Websites. Sie fragt höchstens 200 Adressen auf der Website selbst und 100 Adressen auf anderen Websites ab, je anderer Website höchstens 4 Anfragen, die robots.txt, Wiederholungen und Weiterleitungen eingeschlossen.</p>
                            <p>Die Adressen kommen reihum dran: Die Prüfung merkt sich die Adressen, auf die die gelesenen Seiten verlinken (höchstens 5.000 je Website), und fragt bei jeder Prüfung zuerst die ab, die noch nie oder am längsten nicht abgefragt wurden, sodass über mehrere Prüfungen alle drankommen. Eine Adresse, die als defekt gemeldet wurde, bleibt gemeldet, bis sie erneut abgefragt wurde und antwortet.</p>
                            <p>Jede Adresse wird mit HEAD abgefragt, bei der Antwort 405 oder 501 und bei einer abgelehnten oder abgebrochenen Verbindung mit GET, ohne den Inhalt zu lesen. Weiterleitungen werden verfolgt, mit denselben Grenzen wie oben, jede nur zu öffentlich erreichbaren Adressen. Die Abfrage lässt jeder Anfrage 5 Sekunden und braucht insgesamt höchstens 30 Sekunden, nach den Seiten. Sie meldet sich mit dem Namen <code>{CHECKER_NAME}</code>.</p>
                            <p>Die Disallow-Regeln der robots.txt gelten auch für diese Abfragen: Auf der Website selbst gilt die robots.txt, die die Prüfung schon gelesen hat. Bei einer anderen Website liest die Prüfung deren robots.txt einmal, als eine der 4 Anfragen, und fragt nichts ab, was sie sperrt, auch nicht, wohin eine Weiterleitung führt. Fehlt die Datei (Status 4xx), ist alles erlaubt; antwortet sie mit einem Serverfehler oder nicht rechtzeitig, fragt die Prüfung von dieser Website nichts ab.</p>
                            <p>Wer seine 4 Anfragen verbraucht hat, dessen übrige Adressen bleiben unbeantwortet und kommen bei der nächsten Prüfung dran; die Adressen einer Website werden nacheinander abgefragt. Ausgeschlossene Adressen werden gezählt und nicht gemeldet.</p>
                            <p>Gemeldet werden nur Adressen mit dem Status 404, 410 oder 5xx, ohne auflösbaren Namen, mit ungültigem Zertifikat, mit einer Weiterleitung im Kreis oder mit einer abgelehnten oder abgebrochenen Verbindung (nach einem zweiten Versuch mit GET), und auf der Website selbst auch ohne Antwort in der Zeit.</p>
                        </>
                    ),
                    title: "Links auf den Seiten",
                },
                {
                    body: (
                        <>
                            <p>Sitemap-Dateien und ausgewählte Seiten werden nicht über eine Weiterleitung gelesen, die die Website verlässt (mit oder ohne www). Bei der Startseite und den übrigen Seiten folgt die Prüfung Weiterleitungen, höchstens 5 je Adresse, nur zu öffentlich erreichbaren Adressen, und gibt nur feste Fehlercodes aus. Sie stellt höchstens 8 Anfragen gleichzeitig und höchstens 4 gleichzeitig an eine Website (mit und ohne www zusammen), lässt jeder Anfrage 10 Sekunden und liest insgesamt höchstens 20 Sekunden. Seiten, die bis dahin nicht gelesen sind, werden als nicht erreicht gemeldet und nicht als Fehler.</p>
                            <p>Antwortet eine Website mit dem Status 429, oder mit 503 und einem <code>Retry-After</code>-Header, stellt die Prüfung für den Rest dieser Prüfung keine weitere Anfrage an diese Website und wiederholt keine.</p>
                        </>
                    ),
                    title: "Grenzen",
                },
                {
                    body: (
                        <p>
                            Mit einem Abschnitt für <code>{CHECKER_NAME}</code> in der robots.txt sperren Sie Seiten für die Prüfung. Die einmalige kostenlose Prüfung, die jeder ohne Nachweis starten kann, liest dann keine Seite, die er sperrt, auch nicht die Startseite. Sperren Sie die Startseite, oder antwortet die Datei mit einem Serverfehler oder gar nicht, findet keine kostenlose Prüfung Ihrer Website statt. Bei den Prüfungen Ihrer bestätigten Domain sperrt der Abschnitt die Seiten, die die Prüfung aus Sitemap und Links auswählt; die Startseite, die Navigation, die Rechtsseiten und die angehefteten Seiten liest sie dort trotzdem (siehe „Welche Seiten gelesen werden“). Wollen Sie, dass Ihre Website nicht mehr geprüft wird, oder hat die Prüfung Ihre Website gestört, schreiben Sie an {OPERATOR_EMAIL}.
                        </p>
                    ),
                    title: "Für Betreiber geprüfter Websites",
                },
            ]}
            title="Prüfbedingungen"
        />
    ),
});
