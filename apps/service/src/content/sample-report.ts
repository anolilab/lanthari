/**
 * The example report on `/beispielbericht`: a static fixture in the engine's report shape, read through the same
 * `readReport` the real report page uses, so the example cannot drift from what a customer gets. Everything in it is made
 * up: the site does not exist, the numbers are invented. The page says so.
 */
import { readReport } from "../../lunora/lib/report";
import { CURRENT_RULES_VERSION } from "./rule-changes";

export const SAMPLE_SITE_NAME = "Bergmann & Räder (Beispiel)";
export const SAMPLE_SITE_ADDRESS = "bergmann-raeder.example";

const finding = (index: number, fields: { basis: { reference: string; url?: string }[]; group: string; needsLegalReview?: boolean; observation: string; recommendation: string; ruleId: string; severity: string; title: string }) => ({
    ...fields,
    id: `F${index}`,
    kind: "measured",
    needsLegalReview: fields.needsLegalReview ?? false,
    state: "found",
    stepKey: fields.group,
});

const findings = [
    finding(1, {
        basis: [{ reference: "§ 25 TDDDG" }],
        group: "consent",
        needsLegalReview: true,
        observation: "Vor der Auswahl im Banner wurde eine Anfrage an `www.googletagmanager.com` gesendet.",
        recommendation: "Das Skript erst laden, nachdem der Besucher im Banner zugestimmt hat.",
        ruleId: "consent-request-before-choice",
        severity: "high",
        title: "Anfrage an einen Drittanbieter vor der Einwilligung",
    }),
    finding(2, {
        basis: [{ reference: "Art. 13 DSGVO" }],
        group: "legal-pages",
        needsLegalReview: true,
        observation: "Die Datenschutzerklärung nennt Matomo nicht; die Seite lädt `matomo.bergmann-raeder.example`.",
        recommendation: "Den Dienst in der Datenschutzerklärung nennen oder das Skript entfernen.",
        ruleId: "privacy-policy-names-service",
        severity: "medium",
        title: "Eingesetzter Dienst fehlt in der Datenschutzerklärung",
    }),
    finding(3, {
        basis: [{ reference: "WCAG 2.2, Kriterium 1.1.1", url: "https://www.w3.org/TR/WCAG22/#non-text-content" }],
        group: "a11y",
        observation: "Auf `/produkte` haben 4 von 18 Bildern keinen Alternativtext.",
        recommendation: "Jedem inhaltlichen Bild einen kurzen Alternativtext geben, reine Dekoration mit leerem `alt` auszeichnen.",
        ruleId: "a11y-image-alt",
        severity: "medium",
        title: "Bilder ohne Alternativtext",
    }),
    finding(4, {
        basis: [{ reference: "RFC 6797" }],
        group: "technical",
        observation: "Die Antwort von `bergmann-raeder.example` enthält keinen Strict-Transport-Security-Header.",
        recommendation: "Den Header `Strict-Transport-Security` setzen, sobald die Seite durchgehend per HTTPS erreichbar ist.",
        ruleId: "technical-hsts",
        severity: "low",
        title: "HSTS nicht gesetzt",
    }),
];

export const SAMPLE_REPORT = readReport(
    JSON.stringify({
        counts: { high: 1, low: 1, medium: 2, ok: 31, total: findings.length },
        findings,
        fine: [],
        locale: "de",
        notTested: [
            { group: "consent", id: "NT1", reason: "Für diese Prüfung stand kein Browser zur Verfügung. Sie ist im Beispiel absichtlich offen, damit sichtbar wird, wie ein teilweise geprüfter Bericht aussieht.", ruleId: "consent-banner-reject", state: "not-tested", title: "Ablehnen im Banner" },
            { group: "shop", id: "NA1", reason: "Die Seite sieht nicht nach einem Online-Shop aus.", ruleId: "shop-withdrawal", state: "not-applicable", title: "Widerrufsbelehrung" },
        ],
        pagesChecked: 14,
        rulesAsOf: "2026-12-04",
        rulesVersion: CURRENT_RULES_VERSION,
        scannedOn: "04.12.2026",
        schemaVersion: 1,
        services: {
            known: [
                { hosts: ["fonts.googleapis.com", "fonts.gstatic.com"], name: "Google Fonts", role: "fonts" },
                { hosts: ["www.googletagmanager.com"], name: "Google Tag Manager", role: "analytics" },
            ],
            measured: true,
            unknown: ["stats.analytics-anbieter.example"],
        },
    }),
);
