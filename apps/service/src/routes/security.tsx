import { createFileRoute } from "@tanstack/react-router";

import { OPERATOR_EMAIL } from "~/brand";
import { legalHead } from "~/components/legal/legal-head";
import { LegalPage } from "~/components/legal/legal-page";

export const Route = createFileRoute("/security")({
    head: () => legalHead("Sicherheitshinweise"),
    component: () => (
        <LegalPage
            draft={false}
            intro="Wie Du eine Sicherheitslücke in Lanthari meldest und was wir damit tun."
            sections={[
                {
                    body: (
                        <p>
                            Schreib an {OPERATOR_EMAIL}. Beschreibe, was Du gefunden hast, wo (Adresse, Funktion) und wie wir es nachstellen können. Verschlüsselte Nachrichten bieten wir nicht an; schick deshalb keine Zugangsdaten und keine Daten Dritter mit. Die Angaben stehen auch in <code>/.well-known/security.txt</code>.
                        </p>
                    ),
                    title: "Meldung",
                },
                {
                    body: (
                        <p>
                            Wir lesen jede Meldung, melden uns bei Dir und beheben bestätigte Lücken nach ihrem Risiko. Wir nennen Dich auf Wunsch, wenn wir die Behebung bekannt geben. Ein Kopfgeld zahlen wir nicht.
                        </p>
                    ),
                    title: "Was wir tun",
                },
                {
                    body: (
                        <p>
                            Greife nur auf Daten zu, die Du für den Nachweis brauchst, und höre dann auf. Lies, ändere oder lösche keine Daten anderer Kunden. Verursache keine Ausfälle (keine Lasttests, keine massenhaften Anfragen) und nutze keine Social-Engineering-Angriffe gegen uns oder andere. Gib die Lücke erst bekannt, wenn wir sie behoben haben oder Du uns eine angemessene Frist gelassen hast.
                        </p>
                    ),
                    title: "Worum wir bitten",
                },
                {
                    body: (
                        <p>
                            Im Geltungsbereich sind die Anwendung unter lanthari.de und ihre Schnittstellen. Nicht dazu gehören Dienste von Dritten (etwa Cloudflare, Creem oder PostHog; melde solche Lücken dem Anbieter), geprüfte Websites von Kunden und die Verwaltungsoberfläche, die nur für den Betreiber zugänglich ist. Wir können Dir keine Straffreiheit zusagen; wir erstatten keine Anzeige gegen Dich, wenn Du Dich an diese Hinweise hältst.
                        </p>
                    ),
                    title: "Geltungsbereich",
                },
            ]}
            title="Sicherheitshinweise"
        />
    ),
});
