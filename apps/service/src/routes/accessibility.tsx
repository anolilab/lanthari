import { createFileRoute } from "@tanstack/react-router";

import { LegalPage } from "~/components/legal/legal-page";
import { OPERATOR_EMAIL, OPERATOR_PHONE, SERVICE_NAME } from "~/brand";
import { legalHead } from "~/components/legal/legal-head";

export const Route = createFileRoute("/accessibility")({
    component: () => (
        <LegalPage
            draft={false}
            intro="Lanthari prüft die Barrierefreiheit fremder Websites. Diese Erklärung sagt, woran sich die eigene Website messen lässt, was schon gilt und wie Du eine Barriere meldest. Stand: 29. Dezember 2026."
            sections={[
                {
                    body: (
                        <p>
                            Lanthari ist ein Online-Dienst für Unternehmen und Agenturen, der Websites regelmäßig automatisch prüft (Barrierefreiheit, Datenschutz-Hinweise, Technik) und die Ergebnisse als Bericht, per E-Mail und über eine Schnittstelle bereitstellt. Bedient wird er über den Browser; ein Konto braucht man für regelmäßige Prüfungen, die einmalige Prüfung geht ohne Konto.
                        </p>
                    ),
                    title: "Der Dienst",
                },
                {
                    body: (
                        <p>
                            Als Ziel gilt dieselbe Messlatte, die der Dienst an andere anlegt: die Web Content Accessibility Guidelines (WCAG) 2.2, Konformitätsstufe AA, und die Norm EN 301 549 (Fassung V3.2.1, die im Amtsblatt der EU zur Richtlinie (EU) 2016/2102 genannt ist).
                        </p>
                    ),
                    title: "Unser Anspruch",
                },
                {
                    body: (
                        <>
                            <p>
                                Das Barrierefreiheitsstärkungsgesetz (BFSG) gilt für Dienstleistungen im elektronischen Geschäftsverkehr, die im Hinblick auf einen Vertrag mit Verbraucherinnen und
                                Verbrauchern erbracht werden (§ 1 Abs. 3 Nr. 5, § 2 Nr. 26 BFSG). Der Dienst richtet sich an Unternehmen und Agenturen (siehe Nutzungsbedingungen). Unabhängig davon ist der
                                Betreiber nach eigener Angabe (Stand dieser Erklärung) ein Kleinstunternehmen im Sinne von § 2 Nr. 17 BFSG (weniger als zehn Beschäftigte, Jahresumsatz oder Jahresbilanzsumme höchstens 2 Millionen Euro); für
                                Kleinstunternehmen, die Dienstleistungen anbieten oder erbringen, gelten die Barrierefreiheitsanforderungen des § 3 Abs. 1 BFSG nicht (§ 3 Abs. 3 BFSG). Diese Ausnahme gilt für alle Dienstleistungen des Betreibers, auch für die einmalige kostenlose Prüfung, die Verbrauchern offensteht. Ändern sich die Voraussetzungen, passen wir diese Erklärung an. Wir geben sie freiwillig ab.
                            </p>
                            <p>
                                Die Richtlinie (EU) 2016/2102, das Behindertengleichstellungsgesetz (BGG) und die BITV 2.0 richten sich an öffentliche Stellen und gelten für den Betreiber nicht.
                                Die Schlichtungsstelle nach dem Behindertengleichstellungsgesetz beim Beauftragten der Bundesregierung für die Belange von Menschen mit Behinderungen
                                (www.schlichtungsstelle-bgg.de) ist für Streitigkeiten nach dem BGG und dem BFSG zuständig (§ 16 BGG, § 34 BFSG). Bitte schreib uns zuerst; wir suchen mit Dir eine Lösung.
                            </p>
                        </>
                    ),
                    title: "Rechtlicher Rahmen",
                },
                {
                    body: (
                        <>
                            <p>
                                Eine vollständige Prüfung der öffentlichen Seiten und des Kontobereichs nach WCAG 2.2 AA ist noch nicht abgeschlossen. Eine Liste bekannter Einschränkungen gibt es noch nicht; Barrieren, die uns
                                gemeldet werden, tragen wir hier ein. Bis dahin gilt dieser Stand:
                            </p>
                            <ul className="grid list-disc gap-1 ps-6">
                                <li>Ein Sprunglink am Seitenanfang führt direkt zum Inhalt.</li>
                                <li>Die Bedienelemente der öffentlichen Seiten lassen sich mit der Tastatur erreichen und zeigen einen sichtbaren Fokus.</li>
                                <li>Animationen auf den öffentlichen Seiten folgen der Systemeinstellung „Bewegung reduzieren“.</li>
                                <li>Die Schweregrade von Beobachtungen sind durch Form und Wort gekennzeichnet, nicht nur durch Farbe.</li>
                            </ul>
                            <p>
                                Teile von Drittanbietern gestalten wir nicht selbst: die Sicherheitsabfrage von Cloudflare (Turnstile) und die Bezahlseite von Creem. Wenn sie Dich behindern, schreib uns;
                                wir helfen Dir auf anderem Weg.
                            </p>
                        </>
                    ),
                    title: "Stand der Umsetzung",
                },
                {
                    body: (
                        <>
                            <p>
                                Stößt Du auf eine Barriere oder kannst einen Inhalt nicht nutzen, schreib an {OPERATOR_EMAIL} oder ruf an unter {OPERATOR_PHONE}. Wir melden uns zurück und sagen Dir,
                                wann wir das Problem beheben. Auf Wunsch stellen wir Dir einen Inhalt in einer zugänglichen Form zur Verfügung.
                            </p>
                        </>
                    ),
                    title: "Barrieren melden",
                },
                {
                    body: (
                        <p>
                            Für die Marktüberwachung nach dem BFSG ist die Marktüberwachungsstelle der Länder für die Barrierefreiheit von Produkten und Dienstleistungen (MLBF),
                            Anstalt öffentlichen Rechts, zuständig: Carl-Miller-Straße 6, 39112 Magdeburg, Telefon +49 391 289 230 23, kontakt@mlbf-barrierefrei.de, www.mlbf-barrierefrei.de.
                            Auch diese Angabe machen wir freiwillig (siehe „Rechtlicher Rahmen“).
                        </p>
                    ),
                    title: "Marktüberwachungsbehörde",
                },
                {
                    body: (
                        <p>
                            Diese Erklärung wird bei technischen oder inhaltlichen Änderungen angepasst.
                        </p>
                    ),
                    title: "Überprüfung dieser Erklärung",
                },
            ]}
            title="Barrierefreiheit"
        />
    ),
    head: () => legalHead("Barrierefreiheit", `Erklärung zur Barrierefreiheit von ${SERVICE_NAME}: Anspruch nach WCAG 2.2 AA, Stand der Umsetzung und wie Du eine Barriere meldest.`),
});
