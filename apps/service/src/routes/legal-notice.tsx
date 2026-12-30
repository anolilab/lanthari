import { createFileRoute } from "@tanstack/react-router";

import { OPERATOR_EMAIL, OPERATOR_PHONE } from "~/brand";
import { legalHead } from "~/components/legal/legal-head";
import { LegalPage } from "~/components/legal/legal-page";

export const Route = createFileRoute("/legal-notice")({
    head: () => legalHead("Impressum"),
    component: () => (
        <LegalPage
            draft={false}
            intro="Angaben nach § 5 DDG."
            sections={[
                {
                    body: (
                        <p>
                            Daniel Bannert
                            <br />
                            Bäckergasse 37
                            <br />
                            93059 Regensburg
                        </p>
                    ),
                    title: "Anbieter",
                },
                {
                    body: (
                        <p>
                            Telefon: {OPERATOR_PHONE}
                            <br />
                            E-Mail: <a href={`mailto:${OPERATOR_EMAIL}`}>{OPERATOR_EMAIL}</a>
                        </p>
                    ),
                    title: "Kontakt",
                },
                {
                    body: (
                        <p>
                            Umsatzsteuer-Identifikationsnummer gemäß § 27a UStG: DE283340539
                            <br />
                            Wirtschafts-Identifikationsnummer gemäß § 139c AO: DE283340539-00001
                        </p>
                    ),
                    title: "Steuerliche Kennnummern",
                },
                {
                    body: (
                        <p>
                            Verantwortlich für die journalistisch-redaktionellen Inhalte des Blogs nach § 18 Abs. 2 MStV: Daniel Bannert, Bäckergasse 37, 93059 Regensburg.
                        </p>
                    ),
                    title: "Inhaltlich verantwortlich (Blog)",
                },
                {
                    body: (
                        <p>
                            Für eigene Inhalte sind wir nach den allgemeinen Gesetzen verantwortlich. Für fremde Informationen, die wir nur übermitteln oder speichern, gelten die Artikel 4 bis 8 der Verordnung (EU) 2022/2065 (§ 7 Abs. 1 DDG); eine allgemeine Pflicht, sie zu überwachen, besteht nicht. Erfahren wir von einem rechtswidrigen Inhalt, entfernen wir ihn umgehend.
                        </p>
                    ),
                    title: "Haftung für Inhalte",
                },
                {
                    body: (
                        <>
                            <p>
                                Unser Angebot enthält Links zu externen Websites Dritter, auf deren Inhalte wir keinen Einfluss haben. Für die Inhalte der verlinkten Seiten ist stets der jeweilige Anbieter oder Betreiber der Seiten verantwortlich. Wird uns ein rechtswidriger Inhalt bekannt, entfernen wir den Link umgehend.
                            </p>
                        </>
                    ),
                    title: "Haftung für Links",
                },
                {
                    body: <p>Wir sind nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen (§ 36 VSBG).</p>,
                    title: "Verbraucherstreitbeilegung",
                },
                {
                    body: (
                        <p>
                            Texte, Bilder und Grafiken dieser Website sind urheberrechtlich geschützt. Soweit sie Teil unseres veröffentlichten Quelltexts sind, gilt für ihre Nutzung die Lizenz, die dem Quelltext beiliegt; Rechte an unserem Namen und unseren anderen Kennzeichen räumt sie nicht ein. Jede andere Nutzung über die gesetzlich erlaubten Fälle hinaus bedarf unserer Zustimmung. Erfahren wir von einer Urheberrechtsverletzung, entfernen wir den Inhalt umgehend.
                        </p>
                    ),
                    title: "Urheberrecht",
                },
            ]}
            title="Impressum"
        />
    ),
});
