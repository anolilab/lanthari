import { createFileRoute } from "@tanstack/react-router";

import { OPERATOR_EMAIL } from "~/brand";
import { legalHead } from "~/components/legal/legal-head";
import { LegalPage } from "~/components/legal/legal-page";
import { useSiteFlags } from "~/hooks/use-site-flags";

export const Route = createFileRoute("/terms")({
    head: () => legalHead("Nutzungsbedingungen"),
    component: TermsPage,
});

function TermsPage() {
    const { referralsEnabled } = useSiteFlags();

    return (
        <LegalPage
            draft={false}
            englishCopy="/en/terms"
            intro="Die Bedingungen für die Nutzung des Dienstes durch Unternehmen und Agenturen. Stand: 28. Dezember 2026, Version 2026-12-28. Frühere Fassungen erhältst Du auf Anfrage."
            sections={[
                {
                    body: (
                        <p>
                            Anbieter des Dienstes Lanthari ist Daniel Bannert, Bäckergasse 37, 93059 Regensburg („wir“; die Angaben stehen im Impressum). Diese Bedingungen gelten für jede Nutzung des Dienstes, im Plan Free und in den bezahlten Plänen. Bezahlte Pläne kaufst Du bei der Creem OÜ (bis 18.12.2026 Armitage Labs OÜ; „Creem“), Rotermanni 14, 10111 Tallinn, Estland. Creem verkauft sie als Verkäuferin (Merchant of Record), stellt die Rechnung aus und wickelt die Zahlung ab; dafür gelten zusätzlich die Käuferbedingungen von Creem. Den Dienst selbst, also den Zugang und alle Funktionen, stellen wir bereit; für die Nutzung gelten zwischen Dir und uns diese Bedingungen. Vertragspartner ist das Unternehmen, dessen Firma oder Name beim Anlegen der Organisation angegeben wird. „Du“ meint in diesen Bedingungen dieses Unternehmen und die Personen, die für es handeln; wer die Organisation anlegt, erklärt, das Unternehmen vertreten zu dürfen. Allgemeine Geschäftsbedingungen des Kunden gelten nicht, auch wenn wir ihnen nicht ausdrücklich widersprechen.
                        </p>
                    ),
                    title: "§ 1 Anbieter und Vertragspartner",
                },
                {
                    body: (
                        <p>
                            Der Dienst steht nur Unternehmern im Sinne des § 14 BGB, juristischen Personen des öffentlichen Rechts und öffentlich-rechtlichen Sondervermögen offen. Mit dem Anlegen einer Organisation bestätigst Du, dass Du sie für ein Unternehmen oder Deine selbstständige berufliche Tätigkeit anlegst und nutzt und dass Du dieses Unternehmen vertreten darfst. Wir dürfen einen Nachweis verlangen, etwa einen Registerauszug, eine Gewerbeanmeldung oder die Umsatzsteuer-Identifikationsnummer, und Verträge über eine Organisation mit Verbrauchern ablehnen. Die einmalige kostenlose Prüfung ohne Konto (§ 7) steht jedem offen, auch Verbrauchern. Gegenüber Verbrauchern gelten für sie nur § 7 und § 16 Abs. 4; im Übrigen gelten die gesetzlichen Vorschriften.
                        </p>
                    ),
                    title: "§ 2 Nur für Unternehmer",
                },
                {
                    body: (
                        <p>
                            Der Vertrag über den Plan Free kommt zustande, wenn Du Dich registrierst und eine Organisation anlegst. Einen bezahlten Plan buchst Du in den Einstellungen unter „Abrechnung“; der Kauf kommt zustande, wenn Du die Bestellung im Bestellvorgang von Creem abschließt, und der Plan gilt, sobald Creem uns die Zahlung bestätigt. Vertragssprache ist Deutsch. Diese Bedingungen kannst Du unter lanthari.de/terms jederzeit abrufen, drucken und speichern; wir speichern den Vertragstext nicht gesondert für Dich. Die Pflichten nach § 312i Abs. 1 Satz 1 Nr. 1 bis 3 BGB und Art. 246c EGBGB gelten zwischen uns nicht.
                        </p>
                    ),
                    title: "§ 3 Vertragsschluss",
                },
                {
                    body: (
                        <>
                            <p>
                                Der Dienst ruft öffentlich erreichbare Seiten der eingetragenen Websites und, im Plan Agency, Seiten hinter einem hinterlegten Test-Login automatisch auf, wertet sie nach den im Dienst beschriebenen Regeln aus und zeigt die Ergebnisse als Beobachtungen mit Schweregrad und Grundlage. Den Umfang je Plan (Websites, Plätze im Team, Seiten je Prüfung, Häufigkeit der regelmäßigen Prüfung, Prüfungen auf Abruf, Aufbewahrung des Verlaufs, Funktionen) nennt die Preisübersicht auf der öffentlichen Startseite in der Fassung bei Vertragsschluss. Wie die Prüfung Websites aufruft und welche Grenzen sie einhält, beschreiben die <a className="underline underline-offset-[0.2em]" href="/scanning-terms">Prüfbedingungen</a>; sie sind Teil der Leistungsbeschreibung.
                            </p>
                            <p>
                                Jede neue Organisation kann den Plan Pro einmal 14 Tage kostenlos und ohne Zahlungsdaten testen; der Test endet von selbst, danach gilt der Plan Free. Den Test gibt es nur einmal je Person und je Website. Der Test dient dem Testen und Bewerten des Dienstes für einen begrenzten Zeitraum. Soweit er ein Test- und Evaluierungsangebot im Sinne des Art. 31 Abs. 2 der Verordnung (EU) 2023/2854 ist, gelten die Pflichten aus Kapitel VI (Wechsel und Export) nicht; unabhängig davon bleiben Deine Daten nach dem Test im Plan Free erhalten und lassen sich dort nach § 12 herunterladen.
                            </p>
                        </>
                    ),
                    title: "§ 4 Leistung",
                },
                {
                    body: (
                        <p>
                            Der Dienst prüft Websites mit festen Regeln auf technisch erkennbare Merkmale, beschreibt, was er auf einer Seite beobachtet hat, und nennt die Vorschrift oder Norm, auf die sich die jeweilige Regel stützt. Eine rechtliche Prüfung des Einzelfalls und eine Rechtsberatung erbringen wir nicht; ob aus einer Beobachtung im Einzelfall ein Rechtsverstoß folgt, beurteilt der Dienst nicht. Der Schweregrad ist eine technische Einordnung, keine rechtliche Bewertung. Automatische Prüfungen können Befunde übersehen oder Befunde melden, die bei näherer Prüfung nicht zutreffen, etwa weil Seiten nicht erreichbar waren, robots.txt sie sperrte, Zeitgrenzen erreicht wurden oder Inhalte erst nach einer Anmeldung oder Eingabe erscheinen. Ein Bericht ohne Befund bedeutet nicht, dass eine Website rechtmäßig ist. Entwürfe, die der Dienst erstellt, etwa der Entwurf der Barrierefreiheits-Informationen, sind Vorschläge, die Du vor einer Veröffentlichung selbst prüfen und anpassen musst.
                        </p>
                    ),
                    title: "§ 5 Keine Rechtsberatung, Grenzen der Prüfung",
                },
                {
                    body: (
                        <p>
                            Du darfst nur Websites eintragen und regelmäßig prüfen lassen, die Du selbst betreibst oder deren Betreiber Dich beauftragt hat, sie prüfen zu lassen. Regelmäßige Prüfungen setzen den Nachweis der Domain per DNS-Eintrag, Datei oder Meta-Tag voraus. Hinterlegst Du einen Login für eine Website, sicherst Du zu, dass der Betreiber dieser Website dem Zugang durch den Dienst zugestimmt hat und dass es ein eigens für die Prüfung angelegtes Testkonto ist, hinter dem keine Daten liegen, die der Dienst nicht abrufen darf. Zugangsdaten, persönliche Zugänge (Token) und API-Schlüssel hältst Du geheim. Du stellst uns von Ansprüchen Dritter frei, die darauf beruhen, dass Du eine Website ohne Berechtigung eingetragen oder einen Login ohne Zustimmung des Betreibers der Website hinterlegt hast, und ersetzt uns die dafür erforderlichen Kosten der Rechtsverteidigung. Das gilt nicht, soweit Du die Pflichtverletzung nicht zu vertreten hast. Wir informieren Dich unverzüglich über solche Ansprüche und erkennen sie nicht ohne Deine Zustimmung an.
                        </p>
                    ),
                    title: "§ 6 Deine Pflichten",
                },
                {
                    body: (
                        <p>
                            Die einmalige Prüfung ohne Konto ist kostenlos und unverbindlich; einen Anspruch auf sie gibt es nicht. Sie ist je Besucher (je Stunde und je Tag) und insgesamt begrenzt und läuft erst nach einer Sicherheitsabfrage. Unzulässig sind automatisierte oder massenhafte Abfragen, das Umgehen der Begrenzungen, etwa über wechselnde IP-Adressen, und Prüfungen, die eine Website stören sollen. Das Ergebnis bleibt sieben Tage unter einem Link abrufbar; wer den Link kennt, kann es lesen (siehe Datenschutzerklärung). Wer eine Website prüft, die ihm nicht gehört, teilt das Ergebnis auf eigene Verantwortung. Wir dürfen Prüfungen ohne Angabe von Gründen ablehnen, begrenzen oder vorübergehend für alle einstellen und Ergebnisse vorzeitig löschen.
                        </p>
                    ),
                    title: "§ 7 Prüfung ohne Konto",
                },
                {
                    body: (
                        <p>
                            Wir bemühen uns um einen störungsfreien Betrieb, sagen aber keine bestimmte Verfügbarkeit zu. Störungen der geprüften Websites und von Netzen außerhalb unseres Einflusses zählen nicht als Ausfall. Wir dürfen neue Prüfungen vorübergehend aussetzen, wenn das zur Sicherheit, zur Abwehr von Missbrauch, zur Begrenzung außergewöhnlicher Kosten oder zur Wartung erforderlich ist; gespeicherte Daten bleiben dabei abrufbar.
                        </p>
                    ),
                    title: "§ 8 Verfügbarkeit",
                },
                {
                    body: (
                        <>
                            <p>
                                Die Prüfregeln passen wir laufend an geänderte Gesetze, Normen und Technik an; das ist keine Vertragsänderung. Andere Änderungen am Umfang eines bezahlten Plans nehmen wir nur aus triftigem Grund vor, etwa wegen einer geänderten Rechtslage, aus Sicherheitsgründen oder wenn ein Drittdienst wegfällt, und nur, soweit sie Dir zumutbar sind.
                            </p>
                            <p>
                                Preisänderungen und Änderungen, die den Umfang Deines Plans wesentlich einschränken, also den Nutzen des Plans für Dich erheblich mindern, gelten nur, wenn Du ihnen zustimmst. Wir bieten sie Dir mindestens sechs Wochen vor dem vorgesehenen Wirksamwerden in Textform an. Stimmst Du nicht zu, läuft Dein Plan zu den bisherigen Bedingungen weiter; wir können ihn dann mit einer Frist von einem Monat zum Ende eines Abrechnungszeitraums kündigen (§ 11).
                            </p>
                            <p>
                                Andere Änderungen dieser Bedingungen bieten wir Dir mindestens sechs Wochen vor dem Wirksamwerden in Textform an. Sie gelten, wenn Du ihnen im Dienst ausdrücklich zustimmst. Stimmst Du nicht zu, gelten für Dich die bisherigen Bedingungen weiter; wir können den Vertrag dann mit einer Frist von einem Monat zum Ende eines Abrechnungszeitraums kündigen.
                            </p>
                        </>
                    ),
                    title: "§ 9 Änderungen",
                },
                {
                    body: (
                        <p>
                            Es gelten die Preise der Preisübersicht je Monat zuzüglich der gesetzlichen Umsatzsteuer. Abgerechnet wird monatlich im Voraus über Creem; Creem stellt die Rechnung aus und berechnet die Umsatzsteuer nach Deiner Rechnungsadresse und Deiner Umsatzsteuer-Identifikationsnummer, gegebenenfalls im Reverse-Charge-Verfahren. Schlägt eine Zahlung fehl, bleibt der Plan bis sieben Tage nach Ende der bezahlten Zeit bestehen; danach gilt der Plan Free. Websites über der Grenze des Plans Free werden dann pausiert, nicht gelöscht. Berichte, die älter sind als die Aufbewahrungszeit des Plans Free, löschen wir 30 Tage nach dem Wechsel; bis dahin kannst Du sie herunterladen. Hinterlegte Test-Logins löschen wir beim Wechsel auf einen Plan ohne Login.
                        </p>
                    ),
                    title: "§ 10 Preise und Zahlung",
                },
                {
                    body: (
                        <p>
                            Bezahlte Pläne laufen monatlich ohne Mindestlaufzeit und verlängern sich jeweils um einen Monat, wenn sie nicht vorher gekündigt werden. Du kündigst in den Einstellungen unter „Abrechnung“ über „Zahlungsdaten verwalten“; die Kündigung wirkt zum Ende der bezahlten Zeit, danach gilt der Plan Free. Den Plan Free beendest Du jederzeit, indem Du die Organisation löschst; das Löschen ist endgültig und sofort, vorher kannst Du Deine Daten herunterladen (§ 12). Löschst Du eine Organisation mit bezahltem Plan, endet der Plan sofort. Dein Konto kannst Du jederzeit löschen. Besitzt Du eine Organisation allein, geht sie dabei auf die Person mit der Rolle Admin über, die ihr am längsten angehört, sonst auf das Mitglied, das ihr am längsten angehört; ein bezahlter Plan endet dann zum Ende der bezahlten Zeit. Gibt es niemanden mit einer dieser Rollen, wird die Organisation mit Deinem Konto gelöscht. Kündigen wir den Vertrag, bewahren wir Deine Organisation noch 30 Kalendertage nach dem Ende auf, damit Du Deine Daten abrufen kannst. Wir können den Plan Free mit einer Frist von vier Wochen und bezahlte Pläne mit einer Frist von einem Monat zum Ende eines Abrechnungszeitraums in Textform kündigen. Das Recht zur Kündigung aus wichtigem Grund bleibt unberührt; ein wichtiger Grund liegt für uns insbesondere vor, wenn Websites ohne Berechtigung geprüft werden oder der Dienst missbraucht wird.
                        </p>
                    ),
                    title: "§ 11 Laufzeit und Kündigung",
                },
                {
                    body: (
                        <>
                            <p>
                                Die Daten, die Du einträgst oder die der Dienst für Dich erzeugt, stehen Dir zu. In jedem Plan kannst Du jederzeit selbst herunterladen: je Prüfung den Bericht mit seinen Befunden als JSON; die Befunde einer Prüfung als CSV; die Befunde der jeweils letzten abgeschlossenen Prüfung jeder Website als CSV für die ganze Organisation; und in den Einstellungen unter „Daten“ die Eingaben Deiner Organisation als JSON-Datei. Sie enthält die Einstellungen der Organisation, die Websites mit ihren Einstellungen und Seitenlisten, Kunden und Kontakte, Empfänger von Meldungen und Monatsberichten, offene Einladungen, Benachrichtigungskanäle ohne Zugangsdaten, Status, Notizen und Zuweisungen zu Befunden, Ergebnisse manueller Prüfungen, die Angaben und den Entwurf für die Erklärung zur Barrierefreiheit, die gespeicherten Texte von Impressum und Datenschutzerklärung der geprüften Websites, erfasste Änderungen von Seiten, den Aktivitätsverlauf, das Team mit Rollen, die Annahme dieser Bedingungen, den Zähler der Prüfungen auf Anforderung und die Liste der an Kunden verschickten Monatsberichte. Je Tabelle werden höchstens 10.000 Zeilen exportiert (die gespeicherten Texte höchstens 300); eine gekürzte Tabelle nennt die Datei unter „truncated“, den Rest stellen wir Dir auf Verlangen bereit. Der MCP-Server liefert in jedem Plan Befunde und Berichtstexte; die HTTP-Schnittstelle (API) gibt es ab dem Plan Pro.
                            </p>
                            <p>
                                Bei einem Wechsel übertragbar sind alle Daten Deiner Organisation. Was Du nicht selbst herunterladen kannst, vor allem die Bilddateien der Seitenelemente, stellen wir Dir auf Verlangen innerhalb des Übergangszeitraums kostenlos bereit. Passwörter hinterlegter Test-Logins und Zugangsdaten von Benachrichtigungskanälen übertragen wir aus Sicherheitsgründen nicht (Art. 30 Abs. 6 der Verordnung (EU) 2023/2854); Du kennst sie selbst. Ausgenommen sind abschließend die internen Regeldefinitionen, die Zähler zur Missbrauchsabwehr und die Daten des Pro-Tests. Die Exporte sind strukturiert, gängig und maschinenlesbar (JSON, CSV).
                            </p>
                            <p>
                                Du kannst uns jederzeit in Textform an {OPERATOR_EMAIL} mitteilen, dass Du zu einem anderen Anbieter oder auf eigene Systeme wechseln oder Deine Daten löschen lassen willst. Der Übergangszeitraum beginnt spätestens zwei Monate nach Zugang dieser Mitteilung (Kündigungsfrist), auf Deinen Wunsch sofort. Er dauert höchstens 30 Kalendertage; Du kannst ihn einmal um einen Zeitraum verlängern, den Du für angemessen hältst. In dieser Zeit unterstützen wir Dich und von Dir benannte Dritte beim Wechsel und bei Deiner Ausstiegsplanung, halten den Dienst aufrecht, informieren Dich über bekannte Risiken für die unterbrechungsfreie Leistung und schützen die Daten bei der Übertragung. Können wir die 30 Tage technisch nicht einhalten, teilen wir Dir das mit Begründung innerhalb von 14 Arbeitstagen nach Deiner Mitteilung mit und nennen einen anderen Zeitraum von höchstens sieben Monaten.
                            </p>
                            <p>
                                Nach dem Übergangszeitraum kannst Du Deine Daten mindestens 30 weitere Kalendertage abrufen, auch wenn der Vertrag inzwischen geendet hat. Der Vertrag endet, sobald der Wechsel vollzogen ist oder, wenn Du nur löschen lassen willst, mit Ablauf der Kündigungsfrist; das bestätigen wir Dir in Textform. Nach Ablauf des Abrufzeitraums löschen wir alle Daten Deiner Organisation vollständig, in Sicherungen spätestens 30 Tage später, auch ohne gesondertes Verlangen, und bestätigen Dir die Löschung. Ausgenommen sind nur die Daten, die wir nach der Datenschutzerklärung länger aufbewahren (Buchungen von Empfehlungsprovisionen, Daten zur einmaligen Gewährung des Pro-Tests). Löschst Du Deine Organisation selbst in der Anwendung, ist das endgültig und sofort; Sicherungen enthalten Kopien noch bis zu 30 Tage.
                            </p>
                            <p>
                                Für Wechsel, Übertragung und Löschung berechnen wir keine Entgelte. Die Angaben nach Art. 28 der Verordnung (EU) 2023/2854 (Data Act) stehen auf der Seite <a className="underline underline-offset-[0.2em]" href="/sub-processors">Unterauftragnehmer</a> unter „Infrastruktur und staatlicher Zugriff“.
                            </p>
                        </>
                    ),
                    title: "§ 12 Deine Daten, Export, Wechsel und Löschung",
                },
                {
                    body: (
                        <>
                            <p>
                                Was Du einträgst oder hochlädst, etwa Namen, Notizen und Logo, bleibt Deins. Du räumst uns die Rechte ein, die wir brauchen, um den Dienst zu erbringen, insbesondere Dein Logo auf Berichten und Freigabeseiten zu zeigen, und sicherst zu, dass Du diese Rechte hast. Berichte darfst Du zeitlich unbegrenzt für eigene Zwecke und für die Websites nutzen, vervielfältigen und weitergeben, für die Du beauftragt bist, auch nach Vertragsende. Die Software, die Regeln und die Regeltexte bleiben unsere; im Übrigen erhältst Du ein einfaches, auf die Laufzeit beschränktes Recht zur Nutzung des Dienstes.
                            </p>
                            <p>
                                Im Plan Agency darfst Du Berichte mit Name und Logo Deiner Organisation versehen und sie per Freigabelink oder Monatsbericht an Deine Kunden geben. Den Hinweis, dass ein Bericht automatische Beobachtungen enthält und keine Rechtsberatung ist, darfst Du nicht entfernen; für eigene Aussagen gegenüber Deinen Kunden bist Du selbst verantwortlich. Ein Freigabelink kann von jedem geöffnet werden, der ihn kennt, und lässt sich nicht einzeln zurücknehmen; er endet mit seiner Frist oder wenn der Bericht oder die Website gelöscht wird.
                            </p>
                        </>
                    ),
                    title: "§ 13 Rechte an Inhalten und Berichten; White Label",
                },
                {
                    body: (
                        <p>
                            Verbindest Du einen KI-Assistenten über den MCP-Server oder nutzt Du die Schnittstelle, übermittelt der Dienst die abgefragten Daten an den Anbieter, den Du gewählt hast. Für diese Wahl, für die Verarbeitung beim Anbieter und für Aktionen, die der Assistent auslöst (etwa Prüfungen starten oder einen Status setzen), bist Du verantwortlich; sie zählen auf die Grenzen Deines Plans. Der Dienst selbst erstellt seine Befunde mit festen Regeln, nicht mit KI-Modellen.
                        </p>
                    ),
                    title: "§ 14 Schnittstelle und KI-Assistenten",
                },
                {
                    body: (
                        <p>
                            Wir stellen den Dienst in der beschriebenen Beschaffenheit bereit. Mängel meldest Du uns möglichst genau an {OPERATOR_EMAIL}; wir beseitigen sie in angemessener Frist. Die verschuldensunabhängige Haftung für Mängel, die bei Vertragsschluss schon vorhanden waren (§ 536a Abs. 1 Alternative 1 BGB), ist ausgeschlossen. Unsere Haftung bei Verschulden richtet sich nach § 16. Im Plan Free und bei der Prüfung ohne Konto richtet sich die Haftung für Mängel nach § 16 Abs. 1 und 3; gegenüber Verbrauchern gilt § 16 Abs. 4.
                        </p>
                    ),
                    title: "§ 15 Mängel",
                },
                {
                    body: (
                        <>
                            <p>
                                (1) Wir haften unbeschränkt bei Vorsatz und grober Fahrlässigkeit, bei Verletzung von Leben, Körper oder Gesundheit, nach dem Produkthaftungsgesetz, soweit wir eine Garantie übernommen haben, bei arglistig verschwiegenen Mängeln und in allen anderen Fällen zwingender Haftung.
                            </p>
                            <p>
                                (2) Bei leichter Fahrlässigkeit haften wir nur, wenn wir eine wesentliche Vertragspflicht verletzen, also eine Pflicht, deren Erfüllung die Durchführung des Vertrags erst ermöglicht und auf deren Einhaltung Du regelmäßig vertrauen darfst, etwa die Pflicht, den Dienst bereitzustellen, die gebuchten Prüfungen durchzuführen und gespeicherte Daten vor Verlust und unbefugtem Zugriff zu schützen. Dann ist die Haftung auf den bei Vertragsschluss vorhersehbaren, vertragstypischen Schaden begrenzt.
                            </p>
                            <p>
                                (3) Im Plan Free und bei der Prüfung ohne Konto gilt Absatz 2; Absatz 1 bleibt unberührt.
                            </p>
                            <p>
                                (4) Gegenüber Verbrauchern, die die Prüfung ohne Konto nutzen, gilt die gesetzliche Haftung; die Absätze 2 und 3 gelten für sie nicht.
                            </p>
                            <p>
                                (5) Die Absätze 1 bis 4 gelten auch für die persönliche Haftung unserer gesetzlichen Vertreter, Beschäftigten und Erfüllungsgehilfen. Unsere Haftung für Vorsatz und grobe Fahrlässigkeit unserer Erfüllungsgehilfen richtet sich nach Absatz 1.
                            </p>
                            <p>
                                (6) Zwingende gesetzliche Ansprüche, insbesondere nach Art. 82 DSGVO gegenüber betroffenen Personen, bleiben unberührt.
                            </p>
                        </>
                    ),
                    title: "§ 16 Haftung",
                },
                {
                    body: (
                        <p>
                            Soweit wir bei der Nutzung des Dienstes personenbezogene Daten in Deinem Auftrag verarbeiten, etwa Kontaktdaten Deiner Kunden, Empfänger von Berichten, Daten hinter einem Test-Login oder Bilder von Seiten mit personenbezogenen Daten, gilt der <a className="underline underline-offset-[0.2em]" href="/dpa">Vertrag über die Auftragsverarbeitung</a>; er ist Teil dieses Vertrags. Die eingesetzten Unterauftragsverarbeiter stehen auf der Seite <a className="underline underline-offset-[0.2em]" href="/sub-processors">Unterauftragnehmer</a>.
                        </p>
                    ),
                    title: "§ 17 Auftragsverarbeitung",
                },
                {
                    body: referralsEnabled ? (
                        <p>
                            Wirbt eine Organisation über ihren Empfehlungslink eine neue Organisation, erhält sie 20 % des Netto-Katalogpreises jeder bezahlten Periode der geworbenen Organisation, für 12 Monate ab deren erster bezahlter Periode. Eigenempfehlungen sind ausgeschlossen. Ausgezahlt wird auf das hinterlegte Konto, sobald der offene Betrag mindestens 25 Euro erreicht; ein kleinerer Betrag wird in den nächsten Monat übertragen. Erstattungen und Rückbuchungen werden verrechnet. Wir können das Programm für künftige Empfehlungen jederzeit beenden; erworbene Ansprüche bleiben bestehen.
                        </p>
                    ) : (
                        <p>Es gibt zurzeit kein Empfehlungsprogramm.</p>
                    ),
                    title: "§ 18 Empfehlungen",
                },
                {
                    body: (
                        <p>
                            Es gilt deutsches Recht unter Ausschluss des UN-Kaufrechts. Sollte eine Bestimmung dieser Bedingungen unwirksam sein, bleiben die übrigen wirksam.
                        </p>
                    ),
                    title: "§ 19 Recht und Schlussbestimmungen",
                },
                {
                    body: (
                        <p>
                            Du darfst im Dienst keine rechtswidrigen Inhalte speichern oder über Freigabelinks weitergeben. Inhalte, Freigabelinks oder den Zugang können wir sperren, wenn sie rechtswidrig sind oder gegen diese Bedingungen (insbesondere § 6, § 7 und § 11) verstoßen. Zentrale Kontaktstelle für Behörden, die Kommission und das Gremium (Art. 11 der Verordnung (EU) 2022/2065) und für Nutzer (Art. 12) ist {OPERATOR_EMAIL}; wir kommunizieren auf Deutsch und Englisch. Hinweise auf rechtswidrige Inhalte nehmen wir elektronisch über dieselbe Adresse entgegen (Art. 16). Sie sollen enthalten: eine Begründung, warum der Inhalt rechtswidrig ist; den genauen elektronischen Speicherort (etwa den vollständigen Freigabelink); Name und E-Mail-Adresse des Hinweisgebers (ausgenommen bei Straftaten nach Art. 3 bis 7 der Richtlinie 2011/93/EU); die Erklärung, dass die Angaben nach bestem Wissen richtig und vollständig sind. Wir bestätigen den Eingang unverzüglich, prüfen jeden Hinweis von Hand zeitnah, sorgfältig, frei von Willkür und objektiv und teilen dem Hinweisgeber unsere Entscheidung unverzüglich mit, mit den Möglichkeiten des Rechtsbehelfs. Sperren oder beschränken wir einen Inhalt, einen Freigabelink oder den Zugang, erhält der Betroffene, soweit wir seine Kontaktdaten kennen, eine Begründung mit Art und Umfang der Maßnahme, den Tatsachen, ob sie auf einem Hinweis oder auf unserer eigenen Prüfung beruht, dem Rechts- oder Vertragsgrund und den Möglichkeiten, die Entscheidung überprüfen zu lassen: Du kannst sie über die Kontaktstelle von uns erneut prüfen lassen, und der Rechtsweg steht Dir offen (Art. 17). Ob wir Inhalte, Freigabelinks oder den Zugang wegen eines Verstoßes sperren, entscheiden wir von Hand; automatisierte Mittel setzen wir dafür nicht ein. Besteht der Verdacht einer Straftat, die das Leben oder die Sicherheit einer Person bedroht, unterrichten wir die zuständigen Behörden (Art. 18).
                        </p>
                    ),
                    title: "§ 20 Unzulässige Inhalte, Kontaktstelle",
                },
            ]}
            title="Nutzungsbedingungen"
        />
    );
}
