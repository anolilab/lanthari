/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import type { PageResponse } from "@/lib/site-check/http-types";
import type { LegalInput } from "@/lib/site-check/legal/input";
import { pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";

/** Synthetic German pages for the legal rule tests. Invented names, `example.test` hosts, no real site's text. */

const FOOTER = '<footer><a href="/impressum">Impressum</a> <a href="/datenschutz">Datenschutzerklärung</a> <a href="/agb">AGB</a></footer>';

const FILLER = "Wir beraten kleine Unternehmen bei der Planung und Umsetzung ihrer Vorhaben und freuen uns auf Ihre Anfrage zu unseren Angeboten.";

const DISPUTE_WILLING =
    "Wir sind bereit, an Streitbeilegungsverfahren vor der Verbraucherschlichtungsstelle, 77694 Kehl, https://schlichtung.example.test teilzunehmen.";

interface ImprintOptions {
    address?: string;
    contact?: string;
    dispute?: string;
    extra?: string;
    name?: string;
    register?: string;
    representative?: string;
    vat?: string;
}

/** A complete imprint of an invented GmbH. Each option replaces one part; an empty string removes it. */
const imprintHtml = (options: ImprintOptions = {}): string => {
    const {
        address = "Beispielweg 12, 80331 Musterstadt",
        contact = "Telefon: +49 89 1234567, E-Mail: kontakt@example.test",
        dispute = DISPUTE_WILLING,
        extra = "",
        name = "Muster Beispiel GmbH",
        register = "Handelsregister: Amtsgericht Musterstadt, HRB 123456",
        representative = "Vertreten durch die Geschäftsführerin Erika Beispiel",
        vat = "USt-IdNr.: DE246813570",
    } = options;

    return `<html><body><main><h1>Impressum</h1><p>Angaben gemäß § 5 DDG</p><p>${name}</p><p>${address}</p><p>${representative}</p><p>${contact}</p><p>${register}</p><p>${vat}</p><p>${dispute}</p><p>${extra}</p></main>${FOOTER}</body></html>`;
};

interface PrivacyOptions {
    automated?: string;
    basis?: string;
    complaint?: string;
    controller?: string;
    dpo?: string;
    extra?: string;
    recipients?: string;
    required?: string;
    retention?: string;
    rights?: string;
    thirdCountry?: string;
    withdrawal?: string;
}

/** A privacy policy that names every Art. 13 item the keyword module looks for. */
const privacyHtml = (options: PrivacyOptions = {}): string => {
    const {
        automated = "Automatisierte Entscheidungen einschließlich Profiling finden nicht statt.",
        basis = "Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO. Unser berechtigtes Interesse liegt im sicheren Betrieb der Seite.",
        complaint = "Es besteht ein Beschwerderecht bei einer Aufsichtsbehörde.",
        controller = "Verantwortlich ist die Muster Beispiel GmbH, Beispielweg 12, 80331 Musterstadt, E-Mail datenschutz@example.test.",
        dpo = "Unseren Datenschutzbeauftragten erreichen Sie unter dsb@example.test.",
        extra = "",
        recipients = "Empfänger sind unsere Hosting-Anbieter als Auftragsverarbeiter.",
        required = "Die Bereitstellung der Daten ist weder gesetzlich oder vertraglich vorgeschrieben noch für einen Vertragsschluss nötig.",
        retention = "Die Speicherdauer der Zugriffsdaten beträgt 30 Tage.",
        rights = "Sie haben das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung, Widerspruch und Datenübertragbarkeit.",
        thirdCountry = "Eine Übermittlung in die USA erfolgt auf Grundlage des Data Privacy Framework.",
        withdrawal = "Eine erteilte Einwilligung können Sie jederzeit widerrufen.",
    } = options;

    return `<html><body><main><h1>Datenschutzerklärung</h1><p>${controller}</p><p>${dpo}</p><p>${basis}</p><p>${recipients}</p><p>${thirdCountry}</p><p>${retention}</p><p>${rights}</p><p>${withdrawal}</p><p>${complaint}</p><p>${required}</p><p>${automated}</p><p>${extra}</p></main>${FOOTER}</body></html>`;
};

const termsHtml = (): string => `<html><body><main><h1>Allgemeine Geschäftsbedingungen</h1><p>${FILLER}</p></main>${FOOTER}</body></html>`;

const ueberHtml = (): string => `<html><body><main><h1>Über uns</h1><p>${FILLER}</p></main>${FOOTER}</body></html>`;

/** A page as a response, as the HTML of a legal page, or `null` to leave it out. */
type PageSource = PageResponse | string | null;

interface SiteOptions {
    extraPages?: PageResponse[];
    hosts?: ReadonlyArray<string> | undefined;
    imprint?: PageSource;
    privacy?: PageSource;
    /** Replaces the start page's body. */
    start?: string;
    terms?: PageSource;
    /** The page the start page's navigation links to; `null` leaves it out. */
    ueber?: string | null;
}

const asLegalPage = (path: string, value: PageResponse | string): PageResponse => (typeof value === "string" ? pageAt(path, value, { role: "legal" }) : value);

/** A site with a start page, an imprint and a privacy policy. `null` leaves a page out, a string replaces its HTML. */
const site = (options: SiteOptions = {}): LegalInput => {
    const { extraPages = [], hosts, imprint = imprintHtml(), privacy = privacyHtml(), start, terms = termsHtml(), ueber = ueberHtml() } = options;
    const startHtml =
        start ?? `<html><body><header><nav><a href="/ueber">Über uns</a></nav></header><main><h1>Willkommen</h1><p>${FILLER}</p></main>${FOOTER}</body></html>`;
    const pages = [
        pageAt("/", startHtml),
        ...(ueber === null ? [] : [pageAt("/ueber", ueber)]),
        ...(imprint === null ? [] : [asLegalPage("/impressum", imprint)]),
        ...(privacy === null ? [] : [asLegalPage("/datenschutz", privacy)]),
        ...(terms === null ? [] : [asLegalPage("/agb", terms)]),
        ...extraPages,
    ];

    return { hosts, http: scan(pages) };
};

export type { ImprintOptions, PrivacyOptions, SiteOptions };
export { DISPUTE_WILLING, FILLER, FOOTER, imprintHtml, privacyHtml, site };
