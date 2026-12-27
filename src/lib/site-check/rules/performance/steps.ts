import type { StepDefinition } from "@/lib/site-check/types";

/** The report's priority-list entries for the page speed rules. A step appears only when a finding carries its key. */
const performanceSteps: ReadonlyArray<StepDefinition> = [
    {
        key: "performance-load-time",
        text: {
            de: "Die größten Bilder verkleinern, Skripte reduzieren und später laden, Platz für Inhalte vorab reservieren und die Antwortzeit des Servers prüfen. Danach in den Entwicklertools des Browsers mit einer Drosselung auf etwa 1,6 Mbit/s und 150 Millisekunden Latenz messen.",
            en: "Shrink the largest images, reduce scripts and load them later, reserve space for content in advance and check the response time of the server. Then measure in the developer tools of the browser with throttling set to about 1.6 Mbit/s and 150 milliseconds of latency.",
        },
        title: { de: "Ladezeit der Seiten verbessern", en: "Improve the load time of the pages" },
    },
    {
        key: "performance-broken-images",
        text: {
            de: "Die genannten Bilder wieder bereitstellen, ihre Adresse berichtigen oder sie entfernen. Danach die Seite öffnen und in den Entwicklertools des Browsers im Reiter Netzwerk nachsehen, ob jedes Bild geladen wird.",
            en: "Make the named images available again, correct their address or remove them. Then open the page and check in the Network tab of the browser's developer tools that every image loads.",
        },
        title: { de: "Fehlende Bilder ersetzen", en: "Replace missing images" },
    },
];

export default performanceSteps;
