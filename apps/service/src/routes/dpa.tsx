import { createFileRoute, Link } from "@tanstack/react-router";

import { OPERATOR_EMAIL, OPERATOR_PHONE } from "~/brand";
import { legalHead } from "~/components/legal/legal-head";
import { LegalPage } from "~/components/legal/legal-page";

const list = "grid list-disc gap-1 ps-6";

export const Route = createFileRoute("/dpa")({
    head: () => legalHead("Vertrag über die Auftragsverarbeitung"),
    component: () => (
        <LegalPage
            draft={false}
            intro="Der Vertrag nach Art. 28 DSGVO zwischen Unternehmen und Agenturen, die den Dienst nutzen, und dem Betreiber. Er gilt für die Daten, die der Betreiber im Auftrag verarbeitet. Stand: 22. Dezember 2026."
            sections={[
                {
                    body: (
                        <>
                            <p>
                                Auftraggeber ist das Unternehmen oder die Agentur, die den Dienst nach den Nutzungsbedingungen nutzt. Auftragnehmer ist Daniel Bannert, Bäckergasse 37, 93059 Regensburg, Telefon {OPERATOR_PHONE}, E-Mail {OPERATOR_EMAIL} (der Betreiber, siehe Impressum). Der Auftraggeber ist Verantwortlicher im Sinne von Art. 4 Nr. 7 DSGVO, der Auftragnehmer ist Auftragsverarbeiter im Sinne von Art. 4 Nr. 8 DSGVO.
                            </p>
                            <p>
                                Dieser Vertrag ist Bestandteil des Nutzungsvertrags (§ 17 der Nutzungsbedingungen) und gilt für jede Organisation, die der Auftraggeber im Dienst anlegt.                            </p>
                            <p>
                                Nicht Teil dieses Vertrags ist die einmalige kostenlose Prüfung ohne Konto; dafür ist der Auftragnehmer selbst verantwortlich (siehe Datenschutzerklärung). Ebenfalls nicht Teil sind die Konto- und Anmeldedaten der Mitglieder des Auftraggebers und die Abrechnung: Sie verarbeitet der Auftragnehmer in eigener Verantwortung nach der Datenschutzerklärung.
                            </p>
                            <p>
                                Handelt der Auftraggeber selbst als Auftragsverarbeiter für einen eigenen Kunden, etwa als Agentur, ist der Auftragnehmer sein Unterauftragsverarbeiter. Der Auftraggeber stellt dann sicher, dass seine Weisungen an den Auftragnehmer seinem Vertrag mit dem Kunden entsprechen und dass der Kunde dem Einsatz des Auftragnehmers zugestimmt hat.
                            </p>
                        </>
                    ),
                    title: "Parteien und Geltung",
                },
                {
                    body: (
                        <>
                            <p>Gegenstand ist die Verarbeitung personenbezogener Daten, die bei der Nutzung des Dienstes durch den Auftraggeber anfallen: das automatische Prüfen der Websites, die der Auftraggeber im Dienst einträgt, das Speichern und Auswerten der Ergebnisse, das Verfolgen von Änderungen, der Versand von Meldungen und Berichten und die Kundenansicht für die Kunden des Auftraggebers.</p>
                            <p>Die Dauer der Verarbeitung ergibt sich aus der Laufzeit des Nutzungsvertrags und dem Abschnitt „Laufzeit“.</p>
                        </>
                    ),
                    title: "Gegenstand und Dauer",
                },
                {
                    body: (
                        <>
                            <p>Art der Verarbeitung: Erheben (Lesen öffentlich erreichbarer Seiten der eingetragenen Websites und, wenn der Auftraggeber im Plan Agency ein Test-Login hinterlegt, der Seiten hinter diesem Login, jeweils mit einem eigenen Browser), Speichern, Auswerten, Vergleichen mit früheren Ständen, Anzeigen, Übermitteln an die vom Auftraggeber eingetragenen Empfänger, Bereitstellen zum Abruf, Sichern und Löschen.</p>
                            <p>Zweck: die Leistung des Dienstes für den Auftraggeber, wie sie in den Nutzungsbedingungen beschrieben ist, also Beobachtungen zu seinen Websites und deren Verlauf, Berichte, Benachrichtigungen und die Zusammenarbeit an den Befunden. Der Auftragnehmer verarbeitet die Daten nicht für eigene Zwecke.</p>
                        </>
                    ),
                    title: "Art und Zweck der Verarbeitung",
                },
                {
                    body: (
                        <>
                            <p>Verarbeitet werden, soweit sie personenbezogene Daten enthalten:</p>
                            <ul className={list}>
                                <li>Inhalte der geprüften Websites, auch personenbezogene Daten, die dort öffentlich stehen, etwa Name, Anschrift, Telefonnummer und E-Mail-Adresse in Impressum, Datenschutzerklärung oder Kontaktseiten, sowie Ausschnitte aus dem Quelltext zu Befunden;</li>
                                <li>Inhalte der Seiten hinter einem hinterlegten Test-Login, soweit die Prüfung sie liest, und die Befunde dazu;</li>
                                <li>Kopien der Texte von Impressum und Datenschutzerklärung der geprüften Websites;</li>
                                <li>Seitenänderungen, also die Zeilen, die sich zwischen zwei Prüfungen geändert haben;</li>
                                <li>Bilder von Seitenelementen, die zu Befunden zur Barrierefreiheit gespeichert werden;</li>
                                <li>Notizen und Zuweisungen zu Befunden, mit der Kennung der Person, die sie angelegt hat oder der sie zugewiesen sind;</li>
                                <li>Ergebnisse manueller Prüfungen, mit der Kennung der prüfenden Person;</li>
                                <li>Angaben für die Erklärung zur Barrierefreiheit, etwa Kontaktangaben einer Ansprechperson, sowie Logo und Berichtsname;</li>
                                <li>Empfänger von Meldungen und Monatsberichten (E-Mail-Adressen) und Zugangsdaten der Benachrichtigungskanäle (verschlüsselt gespeichert);</li>
                                <li>Kunden des Auftraggebers und deren Kontakte (Name, E-Mail-Adresse, Zuordnung zu Websites), Einladungen an Kunden-Kontakte (E-Mail-Adresse, Ablauf) und Abmeldungen vom Monatsbericht;</li>
                                <li>gespeicherte Test-Logins für geprüfte Websites: Benutzername und Passwort (verschlüsselt gespeichert).</li>
                            </ul>
                            <p>Der Dienst ist nicht dafür bestimmt, besondere Kategorien personenbezogener Daten (Art. 9 DSGVO) zu erheben. Sie können aber auf einer geprüften Seite stehen. Der Auftraggeber trägt nur Websites ein, deren Inhalte er verarbeiten darf.</p>
                        </>
                    ),
                    title: "Art der Daten",
                },
                {
                    body: (
                        <ul className={list}>
                            <li>Personen, deren Daten auf den geprüften Websites öffentlich stehen, etwa Inhaber, Geschäftsführung, Ansprechpartner, Beschäftigte, Autoren und, auf Bildern von Seitenelementen, abgebildete Personen;</li>
                            <li>Beschäftigte und Beauftragte des Auftraggebers, soweit sie als Verfasser oder Zuständige von Notizen und Zuweisungen, als prüfende Person manueller Prüfungen, als Ansprechperson der Erklärung zur Barrierefreiheit oder als Empfänger von Meldungen und Berichten gespeichert sind;</li>
                            <li>Kunden des Auftraggebers und deren Kontaktpersonen;</li>
                            <li>Personen, deren Benutzername oder Passwort als Test-Login einer geprüften Website gespeichert ist.</li>
                        </ul>
                    ),
                    title: "Kategorien betroffener Personen",
                },
                {
                    body: (
                        <>
                            <p>Der Auftragnehmer verarbeitet die Daten nur auf dokumentierte Weisung des Auftraggebers (Art. 28 Abs. 3 Satz 2 lit. a DSGVO), auch in Bezug auf die Übermittlung in ein Drittland. Die Weisung ergibt sich aus diesem Vertrag, aus den Nutzungsbedingungen und aus dem, was der Auftraggeber im Dienst einstellt, etwa wenn er eine Website einträgt, Empfänger festlegt, einen Befund bearbeitet, Daten löscht oder eine Organisation entfernt. Weitere Weisungen erteilt der Auftraggeber in Textform an {OPERATOR_EMAIL}; der Auftragnehmer bestätigt sie.</p>
                            <p>Ist der Auftragnehmer nach dem Recht der Union oder eines Mitgliedstaats zu einer anderen Verarbeitung verpflichtet, teilt er das dem Auftraggeber vor der Verarbeitung mit, es sei denn, das Recht verbietet diese Mitteilung.</p>
                            <p>Der Auftragnehmer weist den Auftraggeber unverzüglich darauf hin, wenn eine Weisung nach seiner Auffassung gegen die DSGVO oder andere Datenschutzvorschriften verstößt (Art. 28 Abs. 3 Satz 3 DSGVO). Er darf die Ausführung dieser Weisung aussetzen, bis der Auftraggeber sie bestätigt oder ändert. Eine Rechtsprüfung der Weisung schuldet der Auftragnehmer nicht.</p>
                            <p>Der Auftraggeber bleibt dafür verantwortlich, dass er die Daten verarbeiten lassen darf: dass es für die geprüften Websites, die Kunden und Kontakte und die Empfänger eine Rechtsgrundlage gibt und dass er betroffene Personen informiert, soweit das erforderlich ist. Der Auftragnehmer greift zur Unterstützung auf die Organisation eines Auftraggebers nur zu, soweit das für den Betrieb, die Fehlerbehebung oder eine Anfrage des Auftraggebers nötig ist. Meldet er sich dazu als Mitglied der Organisation an, wird das im Aktivitätsprotokoll der Organisation festgehalten.</p>
                        </>
                    ),
                    title: "Weisungen des Auftraggebers",
                },
                {
                    body: <p>Der Auftragnehmer verpflichtet sich zur Vertraulichkeit. Er gewährt Zugriff auf die Daten nur Personen, die ihn für die Erbringung des Dienstes brauchen und die zur Vertraulichkeit verpflichtet sind oder einer gesetzlichen Verschwiegenheitspflicht unterliegen (Art. 28 Abs. 3 Satz 2 lit. b DSGVO). Die Pflicht besteht nach dem Ende dieses Vertrags fort. Der Auftragnehmer ist ein Einzelunternehmen; sind außer ihm keine weiteren Personen eingesetzt, gilt die Pflicht für ihn selbst.</p>,
                    title: "Vertraulichkeit",
                },
                {
                    body: (
                        <>
                            <p>Der Auftragnehmer trifft die technischen und organisatorischen Maßnahmen, die nach Art. 32 DSGVO für ein dem Risiko angemessenes Schutzniveau nötig sind (Art. 28 Abs. 3 Satz 2 lit. c DSGVO). Er berücksichtigt den Stand der Technik, die Implementierungskosten, Art, Umfang, Umstände und Zwecke der Verarbeitung und die Eintrittswahrscheinlichkeit und Schwere des Risikos für die betroffenen Personen. Die Maßnahmen zum Stand dieses Vertrags stehen in der Anlage „Technische und organisatorische Maßnahmen“.</p>
                            <p>Der Auftragnehmer darf die Maßnahmen weiterentwickeln, solange er das vereinbarte Schutzniveau nicht unterschreitet. Wesentliche Änderungen dokumentiert er und teilt sie dem Auftraggeber auf Anfrage mit.</p>
                        </>
                    ),
                    title: "Sicherheit der Verarbeitung",
                },
                {
                    body: (
                        <>
                            <p>Der Auftraggeber erteilt dem Auftragnehmer die allgemeine Genehmigung, Unterauftragsverarbeiter einzusetzen (Art. 28 Abs. 2 DSGVO). Die eingesetzten Unterauftragsverarbeiter stehen auf der Seite <Link className="underline underline-offset-[0.2em]" to="/sub-processors">Unterauftragnehmer</Link> (<code>/sub-processors</code>), mit dem, was sie tun und wo die Daten liegen. Anbieter, die dort als eigenverantwortlich bezeichnet sind, sind keine Unterauftragsverarbeiter. Ebenso wenig sind es die Dienste, die der Auftraggeber oder seine Mitglieder selbst wählen, etwa das Ziel einer Benachrichtigung (Slack, Microsoft Teams, Discord, Telegram, Google Chat oder ein eigener Webhook) oder ein verbundener KI-Assistent; für sie ist der Auftraggeber verantwortlich.</p>
                            <p>Beabsichtigt der Auftragnehmer, einen Unterauftragsverarbeiter hinzuzufügen oder zu ersetzen, kündigt er das mindestens 30 Tage vorher per E-Mail an die im Konto hinterlegte Adresse des Inhabers der Organisation an. Die Ankündigung nennt den Anbieter, was er für den Dienst tut und wo er die Daten verarbeitet. Die Seite Unterauftragnehmer wird zum Zeitpunkt des Einsatzes angepasst.</p>
                            <p>Der Auftraggeber kann der Änderung innerhalb der 30 Tage nach der Ankündigung in Textform widersprechen, wenn ein datenschutzrechtlicher Grund besteht. Die Parteien suchen dann eine Lösung. Gibt es bis zum Zeitpunkt der Änderung keine, kann der Auftraggeber den Nutzungsvertrag außerordentlich zu diesem Zeitpunkt kündigen. Widerspricht er nicht rechtzeitig, darf der Auftragnehmer die Änderung vornehmen.</p>
                            <p>Bei Unterauftragsverarbeitern von Cloudflare, Inc. kann der Auftragnehmer die Frist von 30 Tagen nicht zusagen, weil Cloudflare Änderungen seiner Liste (unter <a className="underline underline-offset-[0.2em]" href="https://www.cloudflare.com/gdpr/subprocessors/" rel="noreferrer noopener" target="_blank">cloudflare.com/gdpr/subprocessors</a>) selbst ankündigt, in der Regel mindestens 30 Tage vor dem Einsatz. Der Auftragnehmer informiert den Auftraggeber über solche Änderungen unverzüglich, nachdem Cloudflare sie angekündigt hat; die Frist für den Auftraggeber verkürzt sich um die Zeit bis zu dieser Mitteilung. Der Auftraggeber kann auch in diesem Fall in Textform widersprechen; die Parteien suchen eine Lösung, sonst kann der Auftraggeber außerordentlich kündigen.</p>
                            <p>Der Auftragnehmer verpflichtet jeden Unterauftragsverarbeiter durch Vertrag zu denselben Datenschutzpflichten, die in diesem Vertrag stehen, insbesondere zu hinreichenden Garantien für geeignete technische und organisatorische Maßnahmen (Art. 28 Abs. 4 DSGVO). Kommt ein Unterauftragsverarbeiter seinen Pflichten nicht nach, haftet der Auftragnehmer dem Auftraggeber für dessen Pflichterfüllung.</p>
                            <p>Eine Übermittlung in ein Drittland findet nur statt, wenn die Voraussetzungen der Art. 44 ff. DSGVO erfüllt sind. Zum Stand dieses Vertrags stützt sich die Übermittlung an Cloudflare, Inc. (USA) auf den Angemessenheitsbeschluss (EU) 2023/1795 zum EU-US Data Privacy Framework; die Einzelheiten stehen in der Datenschutzerklärung im Abschnitt „Übermittlung in Drittländer“. Verliert Cloudflare, Inc. die Zertifizierung für das EU-US Data Privacy Framework oder wird sie unwirksam, gelten nach dem Vertrag mit Cloudflare für die Übermittlung die Standardvertragsklauseln der Kommission; Cloudflare muss das mitteilen. Wird der Angemessenheitsbeschluss der Kommission aufgehoben, prüft der Auftragnehmer unverzüglich mit Cloudflare, auf welche Garantien nach Art. 46 DSGVO er die Übermittlung stützt, und informiert den Auftraggeber.</p>
                        </>
                    ),
                    title: "Unterauftragsverarbeiter",
                },
                {
                    body: (
                        <>
                            <p>Der Auftragnehmer unterstützt den Auftraggeber mit geeigneten technischen und organisatorischen Maßnahmen dabei, Anträge betroffener Personen auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Widerspruch (Kapitel III DSGVO, Art. 12 bis 22) zu beantworten (Art. 28 Abs. 3 Satz 2 lit. e DSGVO). Der Auftraggeber kann Daten im Dienst selbst einsehen, ändern und löschen und Berichte und Befunde in jedem Plan herunterladen (siehe § 12 der Nutzungsbedingungen); der Auftragnehmer hilft, wenn der Dienst das nicht abdeckt.</p>
                            <p>Wendet sich eine betroffene Person wegen Daten, die im Auftrag verarbeitet werden, an den Auftragnehmer, leitet er den Antrag unverzüglich an den Auftraggeber weiter und beantwortet ihn nicht selbst, es sei denn, der Auftraggeber weist ihn dazu an. Der Auftragnehmer löscht, berichtigt oder sperrt Daten nur auf Weisung des Auftraggebers.</p>
                        </>
                    ),
                    title: "Unterstützung bei Betroffenenrechten",
                },
                {
                    body: (
                        <>
                            <p>Der Auftragnehmer unterstützt den Auftraggeber bei der Einhaltung der Pflichten aus den Art. 32 bis 36 DSGVO, soweit es um die Verarbeitung in diesem Vertrag geht und er die Informationen hat (Art. 28 Abs. 3 Satz 2 lit. f DSGVO): bei der Sicherheit der Verarbeitung, bei der Meldung von Verletzungen des Schutzes personenbezogener Daten an die Aufsichtsbehörde und an betroffene Personen, bei einer Datenschutz-Folgenabschätzung und bei einer vorherigen Konsultation der Aufsichtsbehörde.</p>
                            <p>Der Auftragnehmer meldet dem Auftraggeber eine Verletzung des Schutzes personenbezogener Daten, die den Auftrag betrifft, unverzüglich nach Bekanntwerden, per E-Mail an die im Konto hinterlegte Adresse des Inhabers der Organisation (Art. 33 Abs. 2 DSGVO). Die Meldung beschreibt, soweit bekannt, die Art der Verletzung, die betroffenen Kategorien und ungefähre Zahl der Personen und Datensätze, die wahrscheinlichen Folgen und die ergriffenen und vorgeschlagenen Maßnahmen. Fehlt eine Angabe, reicht der Auftragnehmer sie nach, sobald er sie hat. Er hilft bei der Eindämmung und der Aufklärung. Die Meldung an die Aufsichtsbehörde und an betroffene Personen nimmt der Auftraggeber vor.</p>
                        </>
                    ),
                    title: "Datenschutz-Folgenabschätzung und Meldung von Verletzungen",
                },
                {
                    body: (
                        <>
                            <p>Löscht der Auftraggeber seine Organisation, gilt das als Weisung, die Daten sofort zu löschen; der Dienst bietet vorher den Download an. Endet der Nutzungsvertrag auf andere Weise, etwa durch Kündigung des Auftragnehmers, kann der Auftraggeber seine Daten noch 30 Kalendertage lang abrufen oder ihre Rückgabe nach § 12 der Nutzungsbedingungen verlangen; danach löscht der Auftragnehmer die Organisation mit allen Daten, ohne dass es eines weiteren Verlangens bedarf. Dazu bietet der Dienst in jedem Plan den Download von Berichten je Prüfung (CSV oder JSON), der Befunde einer Organisation (CSV) und der Eingaben der Organisation (JSON) an; auf Anfrage in Textform an {OPERATOR_EMAIL} stellt der Auftragnehmer die Daten innerhalb dieser Frist in einem gängigen Format zur Verfügung.</p>
                            <p>Danach löscht der Auftragnehmer die Daten des Auftraggebers aus dem laufenden Bestand: die Websites, Prüfungen, Berichte, Befunde, Notizen, Kunden und Kontakte, Empfänger, Zugangsdaten und die Bilder von Seitenelementen. Das geschieht mit dem Löschen der Organisation, die der Auftraggeber vornehmen oder von uns verlangen kann. Kopien in den nächtlichen Sicherungen bleiben bis zu ihrer automatischen Löschung bestehen; die Sicherungen werden nach 30 Tagen automatisch gelöscht und nur genutzt, um den Bestand nach einem Fehler wiederherzustellen. Weitere Kopien beschreibt die Datenschutzerklärung im Abschnitt „Löschung“.</p>
                            <p>Auf Verlangen bestätigt der Auftragnehmer die Löschung in Textform. Gesetzliche Aufbewahrungspflichten des Auftragnehmers bleiben unberührt; sie betreffen die Abrechnung, nicht die Daten, die dieser Vertrag erfasst.</p>
                        </>
                    ),
                    title: "Rückgabe und Löschung nach Vertragsende",
                },
                {
                    body: (
                        <>
                            <p>Der Auftragnehmer stellt dem Auftraggeber die Informationen zur Verfügung, die nötig sind, um die Einhaltung der Pflichten aus Art. 28 DSGVO nachzuweisen (Art. 28 Abs. 3 Satz 2 lit. h DSGVO). Der Nachweis erfolgt zuerst durch Auskunft und Dokumentation, vor allem durch die Anlage mit den Maßnahmen und die Seite Unterauftragnehmer.</p>
                            <p>Der Auftraggeber oder ein von ihm beauftragter, zur Verschwiegenheit verpflichteter Prüfer darf die Einhaltung dieses Vertrags beim Auftragnehmer überprüfen, einschließlich Inspektionen. Eine Überprüfung ist höchstens einmal im Jahr zulässig. Ausgenommen sind Überprüfungen, die eine Aufsichtsbehörde verlangt, und solche, zu denen ein konkreter Verdacht auf eine Verletzung des Schutzes personenbezogener Daten oder dieses Vertrags Anlass gibt. Der Auftraggeber kündigt sie mindestens 14 Tage vorher in Textform an, nennt den Umfang und führt sie zu den üblichen Geschäftszeiten durch, ohne den Betrieb des Auftragnehmers unverhältnismäßig zu stören. Zugriff auf Daten anderer Auftraggeber und auf Geschäftsgeheimnisse des Auftragnehmers sind ausgeschlossen. Jede Seite trägt ihre Kosten, der Auftragnehmer kann für den Aufwand einer Überprüfung, die über eine Auskunft hinausgeht, eine angemessene Vergütung verlangen.</p>
                        </>
                    ),
                    title: "Nachweise und Kontrollrechte",
                },
                {
                    body: <p>Für die Haftung gelten die Regelungen der Nutzungsbedingungen. Die Haftung gegenüber betroffenen Personen nach Art. 82 DSGVO und die Befugnisse der Aufsichtsbehörden bleiben unberührt.</p>,
                    title: "Haftung",
                },
                {
                    body: <p>Dieser Vertrag gilt, solange der Nutzungsvertrag läuft, und danach bis zum Ende der Frist zum Abrufen der Daten und bis zur Löschung nach dem Abschnitt „Rückgabe und Löschung nach Vertragsende“. Die Pflichten zur Vertraulichkeit und zur Löschung bestehen darüber hinaus fort, solange der Auftragnehmer Daten des Auftraggebers hat, etwa in einer Sicherung. Eine gesonderte Kündigung dieses Vertrags gibt es nicht; wird der Nutzungsvertrag beendet, endet auch dieser Vertrag nach der Frist des ersten Satzes.</p>,
                    title: "Laufzeit",
                },
                {
                    body: <p>Bei Widersprüchen geht dieser Vertrag den Nutzungsbedingungen und der Datenschutzerklärung vor, soweit es um die Verarbeitung personenbezogener Daten im Auftrag geht. Änderungen und Ergänzungen bedürfen der Textform. Wird eine Bestimmung unwirksam, bleiben die übrigen wirksam.</p>,
                    title: "Rangfolge und Schlussbestimmungen",
                },
                {
                    body: (
                        <>
                            <p>Maßnahmen nach Art. 32 DSGVO zum Stand dieses Vertrags. Sie beschreiben, was der Dienst tut; Zertifizierungen und Prüfberichte Dritter gehören nicht dazu.</p>
                            <ul className={list}>
                                <li>Trennung der Mandanten: Die Daten einer Organisation liegen getrennt von denen der anderen. Die Tabellen mit Websites, Prüfungen, Berichten, Befunden, Kunden und Kontakten, Empfängern und Zugangsdaten sind nach der Kennung der Organisation aufgeteilt (Shard-Schlüssel); die Bilder von Seitenelementen liegen unter einem Pfad je Organisation.</li>
                                <li>Rollen und Zugriff: Der Zugriff folgt den Rollen Inhaber, Admin, Mitglied, Betrachter und Kunde, und der Server setzt sie durch. Die Rolle Kunde darf nur eine feste, kurze Liste von Abfragen aufrufen und sieht nur die Websites der Kunden, deren Kontakt sie ist; jede andere Abfrage lehnt der Dienst von vornherein ab.</li>
                                <li>Zugriff durch den Betreiber: Meldet sich die Plattform-Verwaltung zur Unterstützung als Mitglied einer Organisation an, hält der Dienst Beginn und Ende im Aktivitätsprotokoll dieser Organisation fest.</li>
                                <li>Verschlüsselte Geheimnisse: Test-Logins und die Zugangsdaten der Benachrichtigungskanäle werden verschlüsselt gespeichert (AES-256-GCM). Der Schlüssel ist ein eigenes Geheimnis des Dienstes, getrennt vom Schlüssel für die Anmeldung; ein verschlüsselter Text ist an seinen Datensatz gebunden und lässt sich an anderer Stelle nicht öffnen. Fehlt der Schlüssel, speichert der Dienst solche Angaben nicht im Klartext, sondern schaltet die Funktion ab. Ein Test-Login wird gelöscht, wenn die Website entfernt wird, der Nachweis der Domain entfällt, der Tarif keine Logins mehr enthält oder der Inhaber es entfernt.</li>
                                <li>Standort der Daten: Die Datenbanken (Cloudflare D1), die Durable Objects, die die Daten der Organisationen halten, und die Speicher für Sicherungen und Bilder von Seitenelementen (Cloudflare R2) liegen in der Jurisdiktion „EU“. Der Prüf-Container ist auf die Jurisdiktion „EU“ von Cloudflare festgelegt; Container-Abbilder und Sicherungen des Containers können außerhalb der EU gespeichert sein. Die Warteschlangen, die Protokolle, die Ablaufberichte (Traces) und die Ausführung der Anwendung sind nicht auf die EU beschränkt (siehe Seite Unterauftragnehmer). Die Kennungen der Durable Objects erscheinen nach der Dokumentation von Cloudflare zur Abrechnung und Fehlersuche auch außerhalb der Jurisdiktion in deren Protokollen.</li>
                                <li>Verschlüsselung bei der Übertragung: Der Dienst ist nur über die eigene Domain erreichbar, ohne Adresse unter workers.dev und ohne Vorschau-Adressen; Cloudflare stellt das Zertifikat der Domain aus. Die Anwendung übergibt ein Test-Passwort nur über eine https-Verbindung oder die private Anbindung an den Prüf-Container; sonst überspringt der Dienst den Login. Ihre Anfragen an den Prüf-Container sind signiert, und der Prüf-Container beantwortet nur signierte Anfragen.</li>
                                <li>Freigabelinks für Berichte: Ein Link ist signiert, gilt für genau einen Bericht und läuft ab, nach 1 bis 30 Tagen (Voreinstellung 14 Tage), der Link im Monatsbericht nach 30 Tagen. Ein abgelaufener oder veränderter Link wird abgewiesen. Bilder von Seitenelementen liegen in einem nicht öffentlichen Speicher und werden nur an angemeldete Mitglieder mit Leserecht oder über einen Freigabelink ausgeliefert.</li>
                                <li>Schutz vor Zugriffen auf interne Adressen: Die Prüfung löst den Namen jeder Adresse selbst auf und lehnt sie ab, sobald eine der Antworten nicht öffentlich ist (private Netze, Loopback, Link-Local einschließlich der Metadaten-Adresse, gemeinsam genutzte und reservierte Bereiche); bei den HTTP-Abrufen wird die Verbindung an die geprüfte Adresse gebunden, und die Anfragen des Browsers der Prüfung werden nach derselben Regel beurteilt. Dieselbe Regel gilt für die Ziele von Benachrichtigungen.</li>
                                <li>Protokollierung ohne Suchteil: Die Protokolle der Anwendung (Workers Logs) ersetzen die Werte im Suchteil der aufgerufenen Adresse durch einen Platzhalter; Der Pfad der aufgerufenen Adresse bleibt stehen; bei einem Ergebnis der kostenlosen Prüfung ist das der Code im Link. Die Ablaufberichte (Workers Traces), die Cloudflare für etwa jede zehnte Anfrage aufzeichnet und höchstens sieben Tage aufbewahrt, enthalten die aufgerufene Adresse, die Methode, einige Kopfzeilen (Accept, Accept-Encoding, Accept-Language), den Status und die Dauer der Schritte, bei ausgehenden Anfragen auch die Zieladresse. Ob die Einstellung zum Suchteil auch dort wirkt, nennt die Dokumentation von Cloudflare nicht ausdrücklich. Bei einem gespeicherten Text, den kein Schlüssel öffnet, schreibt der Dienst nur einen festen Fehlercode ins Protokoll, nie den Inhalt.</li>
                                <li>Löschung: Beim Löschen einer Organisation räumt der Dienst alle Tabellen leer, die nach der Organisation getrennt sind, und löscht die Bilder von Seitenelementen. Ein automatischer Test schlägt fehl, wenn eine neue solche Tabelle in dieser Liste fehlt.</li>
                                <li>Sicherung: Jede Nacht wird der Datenbestand in einen Speicher in der EU kopiert; eine Regel am Speicher löscht die Sicherungen nach 30 Tagen.</li>
                                <li>Wiederherstellung: Jede nächtliche Sicherung ist eine vollständige Datei und lässt sich für sich wiederherstellen. Die Datenbank der Konten lässt sich bis zu 30 Tage zurücksetzen (Time Travel von Cloudflare D1).</li>
                                <li>Zugang des Betreibers: Die Verwaltungsoberfläche ist durch Cloudflare Access geschützt; zugelassen sind die E-Mail-Adresse des Betreibers und die Anmeldung über das Cloudflare-Konto.</li>
                                <li>Belastbarkeit: Der Dienst läuft auf der verteilten Infrastruktur von Cloudflare. Meldungen über eine Prüfung werden über eine Warteschlange zugestellt und bei einem Fehler bis zu dreimal wiederholt; danach protokolliert der Dienst die nicht zugestellte Meldung mit den Kennungen von Organisation, Website und Prüfung.</li>
                            </ul>
                        </>
                    ),
                    title: "Anlage: Technische und organisatorische Maßnahmen",
                },
            ]}
            title="Vertrag über die Auftragsverarbeitung"
        />
    ),
});
