import { createFileRoute } from "@tanstack/react-router";

import { legalHead } from "~/components/legal/legal-head";
import { LegalPage } from "~/components/legal/legal-page";
import { AuthorityLookup } from "~/components/pages/authority-lookup";

export const Route = createFileRoute("/aufsicht")({
    head: () => legalHead("Datenschutzaufsicht finden und Datenpanne melden"),
    component: () => (
        <LegalPage
            draft={false}
            intro="Welche Datenschutzaufsicht für eine Website oder ein Unternehmen in Deutschland zuständig sein kann, und was bei einer vermuteten Datenpanne zu tun ist. Eine technische Orientierung, keine Rechtsberatung."
            sections={[
                {
                    body: <AuthorityLookup />,
                    title: "Zuständige Aufsicht finden",
                },
                {
                    body: (
                        <div className="grid gap-2">
                            <p>
                                Ein technischer Hinweis oder ein Verdacht ist noch keine bestätigte Datenpanne. Zuerst die Fakten sichern, dann die zuständigen Personen einbeziehen. Nichts vorschnell löschen
                                oder überschreiben.
                            </p>
                            <ol className="list-decimal grid gap-2 ps-5">
                                <li>
                                    <strong>Stoppen und absichern:</strong> betroffene Zugänge, Tokens und Systeme prüfen, kompromittierte Schlüssel nach Freigabe wechseln und weitere Abflüsse begrenzen.
                                </li>
                                <li>
                                    <strong>Beweise bewahren:</strong> Zeitpunkt, Systeme, Datenarten, betroffene Personen, Empfänger, Logs und bereits eingeleitete Maßnahmen dokumentieren.
                                </li>
                                <li>
                                    <strong>Intern eskalieren:</strong> Verantwortliche Stelle, IT-Sicherheit und, sofern vorhanden, die Datenschutzbeauftragte oder den Datenschutzbeauftragten informieren.
                                </li>
                                <li>
                                    <strong>Risiko bewerten:</strong> prüfen, ob eine Verletzung des Schutzes personenbezogener Daten vorliegt und welches Risiko für betroffene Personen besteht.
                                </li>
                                <li>
                                    <strong>Aufsicht beteiligen:</strong> bei voraussichtlichem Risiko unverzüglich und möglichst binnen 72 Stunden die zuständige Aufsicht nach Art. 33 DSGVO einbeziehen. Bei
                                    voraussichtlich hohem Risiko zusätzlich prüfen, wie betroffene Personen nach Art. 34 DSGVO informiert werden.
                                </li>
                            </ol>
                            <p>
                                Wurde ein Dienstleister oder Auftragsverarbeiter genutzt, gehört auch dessen Sicherheits- und Meldeweg dazu. Über öffentliche Formulare und E-Mail-Adressen keine Passwörter,
                                Token oder vollständigen Datensätze senden. Sichere Übermittlungswege vorher klären.
                            </p>
                        </div>
                    ),
                    title: "Erste Hilfe bei Datenpannen",
                },
                {
                    body: (
                        <div className="grid gap-2">
                            <p>
                                Eine Erpressungsnachricht, verschlüsselte Systeme oder eine Lösegeldforderung sind ein Sicherheits- und möglicherweise ein Datenschutzvorfall. Nicht eigenständig löschen, zahlen
                                oder verhandeln.
                            </p>
                            <ol className="list-decimal grid gap-2 ps-5">
                                <li>
                                    <strong>Sofort begrenzen:</strong> betroffene Systeme nach dem Incident-Response-Plan trennen, kompromittierte Konten sperren und Fernzugänge kontrollieren.
                                </li>
                                <li>
                                    <strong>Beweise sichern:</strong> Erpresserschreiben, Kontaktdaten, Zeitpunkte, Logs, Screenshots und betroffene Systeme unverändert sichern. Keine Anhänge oder Links aus der
                                    Nachricht öffnen.
                                </li>
                                <li>
                                    <strong>Richtig eskalieren:</strong> IT-Sicherheit, Verantwortliche, Datenschutzbeauftragte, Cyberversicherung und spezialisierte Unterstützung einbeziehen. Bei Straftatverdacht
                                    die Strafverfolgungsbehörden einschalten.
                                </li>
                                <li>
                                    <strong>Entscheidung dokumentieren:</strong> Zahlung oder Kommunikation nicht allein entscheiden und die Melde- und Informationspflichten nach Art. 33 und 34 DSGVO
                                    fallbezogen prüfen.
                                </li>
                            </ol>
                        </div>
                    ),
                    title: "Bei Erpressung durch Hacker",
                },
                {
                    body: (
                        <p>
                            Diese Seite nennt öffentlich zugängliche Anschriften und offizielle Internetseiten der Aufsichtsbehörden und beschreibt eine erste technische Orientierung. Sie ist keine
                            Rechtsberatung und ersetzt keine Prüfung des Einzelfalls. Ob und was gemeldet werden muss, entscheiden die Verantwortlichen mit ihrer Datenschutzbeauftragten, ihrem
                            Datenschutzbeauftragten oder ihrer Rechtsberatung.
                        </p>
                    ),
                    title: "Grenzen",
                },
            ]}
            title="Datenschutzaufsicht und Datenpanne"
        />
    ),
});
