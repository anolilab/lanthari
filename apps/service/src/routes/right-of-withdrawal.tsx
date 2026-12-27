import { createFileRoute } from "@tanstack/react-router";

import { OPERATOR_EMAIL } from "~/brand";
import { legalHead } from "~/components/legal/legal-head";
import { LegalPage } from "~/components/legal/legal-page";

export const Route = createFileRoute("/right-of-withdrawal")({
    head: () => legalHead("Widerruf"),
    component: () => (
        <LegalPage
            draft={false}
            intro="Der Dienst richtet sich nur an Unternehmer. Für Unternehmer gibt es kein gesetzliches Widerrufsrecht."
            sections={[
                {
                    body: (
                        <p>
                            Lanthari schließt Verträge nur mit Unternehmern im Sinne des § 14 BGB; wer eine Organisation anlegt, bestätigt dabei, dass er sie als Unternehmer anlegt. Unternehmern steht kein gesetzliches Widerrufsrecht zu. Der Plan Free ist kostenlos.
                        </p>
                    ),
                    title: "Verträge nur mit Unternehmern",
                },
                {
                    body: (
                        <p>
                            Bezahlte Pläne verkauft die Creem OÜ (bis 18.12.2026 Armitage Labs OÜ, Registernummer 16977866), Rotermanni 14, 10111 Tallinn, Estland, („Creem“) als Verkäuferin (Merchant of Record). Hat dennoch ein Verbraucher einen Plan gekauft, richtet sich ein Widerruf nach Abschnitt 8 der Käuferbedingungen von Creem (creem.io/buyer-terms) und ist an Creem zu richten; Fragen zum Dienst selbst beantworten wir unter {OPERATOR_EMAIL}.
                        </p>
                    ),
                    title: "Verkäufer bei bezahlten Plänen",
                },
            ]}
            title="Widerruf"
        />
    ),
});
