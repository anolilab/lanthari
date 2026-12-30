import type { Locale } from "@/lib/site-check/types";

/**
 * The texts of the reason codes only the shop rules use. `report/not-run.ts` spreads them into its list. The codes
 * `no-checkout`, `no-legal-page`, `no-shop` and `start-page` are defined there and reused as they are.
 */

const SHOP_REASONS = {
    "no-order-button": {
        de: "Im gelesenen Bestellvorgang wurde keine Schaltfläche gefunden, die nach dem letzten Bestellschritt aussieht.",
        en: "No button that looks like the last order step was found in the order process that was read.",
    },
    "no-product-page": {
        de: "Es wurde keine Seite mit Preis gelesen, auf der sich das prüfen ließe.",
        en: "No page with a price was read on which this could be checked.",
    },
    "no-subscription": {
        de: "Der Betreiber hat nicht bestätigt, dass ein Abo oder eine Mitgliedschaft online abgeschlossen werden kann, daher gilt die Prüfung hier nicht.",
        en: "The owner has not confirmed that a subscription or membership can be concluded online, so this check does not apply.",
    },
    "owner-answer": {
        de: "Nach der Angabe des Betreibers gilt die Prüfung hier nicht.",
        en: "According to the owner's answer, this check does not apply here.",
    },
} as const satisfies Record<string, Record<Locale, string>>;

export default SHOP_REASONS;
