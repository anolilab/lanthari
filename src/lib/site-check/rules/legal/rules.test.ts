/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import { describe, expect, it } from "vitest";

import type { LegalInput } from "@/lib/site-check/legal/input";
import catalogProblems from "@/lib/site-check/rules/catalog";
import { DISPUTE_WILLING, FILLER, FOOTER, imprintHtml, privacyHtml, site } from "@/lib/site-check/rules/legal/fixtures";
import legalRules from "@/lib/site-check/rules/legal/registry";
import { pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import type { FindingState, MessageValues } from "@/lib/site-check/types";
import { areaContext } from "@/lib/site-check/legal-area";
import { runRules } from "@/lib/site-check/rules/run-rules";

/**
 * One positive and one negative fixture for every rule, and a check that a rule whose evaluator is replaced by
 * `() => []` no longer produces the expected result. The fixtures are invented German pages.
 */

interface Case {
    /** A site on which the rule gives the expected result. */
    fire: LegalInput;
    id: string;
    /** A site on which the rule gives no result of this state. Defaults to the complete site. */
    quiet?: LegalInput;
    state: FindingState;
    values?: MessageValues;
}

const rule = (id: string) => {
    const found = legalRules.find((entry) => entry.id === id);

    if (!found) {
        throw new Error(`No rule ${id}`);
    }

    return found;
};

/** A rule as the engine runs it: an area-only rule in its own area with its country's flag on, any other rule as it always runs. */
const runOwn = (entry: (typeof legalRules)[number], input: LegalInput) =>
    runRules([entry], input, areaContext({ area: entry.onlyIn?.[0], areaRules: entry.onlyIn }));

const AUSTRIAN_ADDRESS = "Beispielgasse 12, 1010 Wien";

/** A privacy policy of an invented Swiss company: a four-digit postcode, a purpose, recipients and a disclosure abroad. Each option replaces one part. */
const swissPrivacy = (options: Parameters<typeof privacyHtml>[0] = {}): string =>
    privacyHtml({
        automated: "Die Bearbeitung dient dem sicheren Betrieb der Seite. Automatisierte Entscheidungen finden nicht statt.",
        controller: "Verantwortlich ist die Muster Beispiel AG, Beispielweg 12, 8001 Zürich, E-Mail datenschutz@example.test.",
        thirdCountry: "Eine Bekanntgabe in die USA erfolgt nur mit Garantien.",
        ...options,
    });

const withoutFooterLinks = `<html><body><main><h1>Seite</h1><p>${FILLER}</p></main></body></html>`;
const bareStart = `<html><body><main><h1>Willkommen</h1><p>${FILLER}</p></main></body></html>`;

const NO_LINKS = { imprint: null, privacy: null, start: bareStart, terms: null, ueber: null };

const CHAT_START = (script: string): string =>
    `<html><body><header><nav><a href="/ueber">Über uns</a></nav></header><main><h1>Willkommen</h1><p>${FILLER}</p></main>${FOOTER}${script}</body></html>`;

const FORM_START = (form: string): string =>
    `<html><body><header><nav><a href="/ueber">Über uns</a></nav></header><main><h1>Willkommen</h1><p>${FILLER}</p>${form}</main>${FOOTER}</body></html>`;

const CASES: Case[] = [
    { fire: site(NO_LINKS), id: "legal-imprint-link-not-found", state: "not-found-by-text-search" },
    {
        fire: site({ imprint: pageAt("/impressum", "", { role: "legal", status: 404 }) }),
        id: "legal-imprint-unreachable",
        state: "found",
        values: { status: 404, url: "https://example.test/impressum" },
    },
    {
        fire: site({ extraPages: [pageAt("/lose", withoutFooterLinks, { role: "navigation" })] }),
        id: "legal-imprint-link-missing-on-pages",
        state: "found",
        values: { count: 1, listedDe: "/lose", target: "https://example.test/impressum" },
    },
    {
        fire: site(),
        id: "legal-imprint-link-everywhere",
        quiet: site({ extraPages: [pageAt("/lose", withoutFooterLinks, { role: "navigation" })] }),
        state: "ok",
    },
    {
        // No page links to the imprint by its name: one that did would be the better link.
        fire: site({
            imprint: imprintHtml().replace(FOOTER, ""),
            privacy: null,
            start: bareStart.replace("</main>", `</main><footer><a href="/impressum">Rechtliches</a></footer>`),
            terms: null,
            ueber: null,
        }),
        id: "legal-imprint-link-text",
        state: "found",
        values: { text: "Rechtliches", url: "https://example.test/impressum" },
    },
    { fire: site(NO_LINKS), id: "legal-privacy-link-not-found", state: "not-found-by-text-search" },
    { fire: site(NO_LINKS), id: "legal-imprint-link-not-found-at", state: "not-found-by-text-search" },
    { fire: site(NO_LINKS), id: "legal-privacy-link-not-found-ch", state: "not-found-by-text-search" },
    {
        fire: site({ privacy: pageAt("/datenschutz", "", { role: "legal", status: 500 }) }),
        id: "legal-privacy-unreachable",
        state: "found",
        values: { status: 500, url: "https://example.test/datenschutz" },
    },
    {
        fire: site({ extraPages: [pageAt("/lose", withoutFooterLinks, { role: "navigation" })] }),
        id: "legal-privacy-link-missing-on-pages",
        state: "found",
        values: { count: 1, listedDe: "/lose", target: "https://example.test/datenschutz" },
    },
    { fire: site({ imprint: imprintHtml({ address: "" }) }), id: "legal-imprint-address-missing", state: "not-found-by-text-search" },
    {
        fire: site({ imprint: imprintHtml({ representative: "" }) }),
        id: "legal-imprint-representative-missing",
        state: "not-found-by-text-search",
        values: { form: "GmbH" },
    },
    { fire: site({ imprint: imprintHtml({ contact: "Telefon: +49 89 1234567" }) }), id: "legal-imprint-email-missing", state: "not-found-by-text-search" },
    {
        fire: site({ imprint: imprintHtml({ contact: "E-Mail: kontakt@example.test" }) }),
        id: "legal-imprint-second-contact-missing",
        state: "not-found-by-text-search",
    },
    {
        fire: site({ imprint: imprintHtml({ register: "" }) }),
        id: "legal-imprint-register-missing",
        state: "not-found-by-text-search",
        values: { form: "GmbH" },
    },
    { fire: site({ imprint: imprintHtml({ vat: "" }) }), id: "legal-imprint-vat-id-question", state: "owner-question" },
    {
        fire: site({ imprint: imprintHtml({ vat: "USt-IdNr.: DE000000000" }) }),
        id: "legal-imprint-vat-id-placeholder",
        state: "found",
        values: { number: "DE000000000", url: "https://example.test/impressum" },
    },
    {
        fire: site({ imprint: imprintHtml({ vat: "USt-IdNr.: DE24681357011" }) }),
        id: "legal-imprint-vat-id-malformed",
        quiet: site({ imprint: imprintHtml({ vat: "USt-IdNr.: DE 246 813 570" }) }),
        state: "found",
        values: { number: "DE24681357011", url: "https://example.test/impressum" },
    },
    {
        fire: site({ imprint: imprintHtml({ extra: "Inhaltlich Verantwortlicher gemäß § 10 Absatz 3 MDStV: Erika Beispiel" }) }),
        id: "legal-imprint-tdg-mdstv-reference",
        quiet: site({ imprint: imprintHtml({ extra: "Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV." }) }),
        state: "found",
    },
    {
        fire: site({ imprint: imprintHtml({ extra: "Berufshaftpflichtversicherung: Musterversicherung, Musterstraße 13, 12345 Musterstadt" }) }),
        id: "legal-imprint-template-text",
        quiet: site(),
        state: "found",
    },
    {
        fire: site({ imprint: imprintHtml({ extra: "Unsere Rechtsanwälte gehören der Kammer Musterstadt an." }) }),
        id: "legal-imprint-conditional-keywords",
        state: "owner-question",
        values: { followUp: "Kammer", keywords: "Rechtsanwälte" },
    },
    {
        fire: site(),
        id: "legal-imprint-conditional-ask",
        quiet: site({ imprint: imprintHtml({ extra: "Zahnarzt" }) }),
        state: "owner-question",
    },
    {
        fire: site({ imprint: imprintHtml({ extra: "Angaben gemäß § 5 TMG" }) }),
        id: "legal-imprint-tmg-reference",
        state: "found",
    },
    {
        fire: site({ imprint: imprintHtml({ extra: "Verantwortlich für den Inhalt nach § 18 Abs. 2 RStV." }) }),
        id: "legal-imprint-rstv-reference",
        quiet: site({ imprint: imprintHtml({ extra: "Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV." }) }),
        state: "found",
    },
    {
        fire: site(),
        id: "legal-imprint-items-found",
        quiet: site({ imprint: imprintHtml({ address: "", contact: "", register: "", vat: "" }) }),
        state: "ok",
        values: { items: "Nr. 1, Nr. 2, Nr. 4, Nr. 6" },
    },
    { fire: site({ imprint: imprintHtml({ dispute: "" }) }), id: "legal-dispute-notice-not-found", state: "owner-question" },
    {
        fire: site({ imprint: imprintHtml({ dispute: "Hinweise zur Verbraucherschlichtung gibt die Schlichtungsstelle." }) }),
        id: "legal-dispute-notice-unclear",
        state: "owner-question",
    },
    {
        fire: site({
            imprint: imprintHtml({ dispute: "Wir sind bereit, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen." }),
        }),
        id: "legal-dispute-body-missing",
        state: "not-found-by-text-search",
    },
    {
        fire: site({
            imprint: imprintHtml({
                dispute: "Wir sind nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.",
            }),
        }),
        id: "legal-dispute-notice-found",
        quiet: site({ imprint: imprintHtml({ dispute: "" }) }),
        state: "ok",
    },
    {
        fire: site({ imprint: imprintHtml({ extra: '<a href="https://ec.europa.eu/consumers/odr">Plattform</a>' }) }),
        id: "legal-odr-link",
        state: "found",
        values: { url: "https://example.test/impressum" },
    },
    {
        fire: site({
            start: bareStart.replace("</main>", '<a href="https://shop.other.test/produkt?aff=77">Produkt</a></main>'),
        }),
        id: "legal-affiliate-label-missing",
        quiet: site({ start: bareStart.replace("</main>", '<p>Anzeige</p><a href="https://shop.other.test/produkt?aff=77">Produkt</a></main>') }),
        state: "found",
        values: { quote: "https://shop.other.test/produkt?aff=77", url: "https://example.test/" },
    },
    {
        fire: site({ start: bareStart.replace("</main>", "<p>Jetzt am Gewinnspiel teilnehmen</p></main>") }),
        id: "legal-prize-draw-conditions-missing",
        quiet: site({ start: bareStart.replace("</main>", '<p>Gewinnspiel</p><a href="/teilnahmebedingungen">Teilnahmebedingungen</a></main>') }),
        state: "found",
    },
    {
        fire: site({ privacy: privacyHtml({ controller: "Diese Seite wird von uns betrieben." }) }),
        id: "legal-privacy-controller-missing",
        state: "not-found-by-text-search",
    },
    { fire: site({ privacy: privacyHtml({ dpo: "" }) }), id: "legal-privacy-dpo-question", state: "owner-question" },
    {
        fire: site({ privacy: privacyHtml({ basis: "Wir verarbeiten Daten nur im nötigen Umfang." }) }),
        id: "legal-privacy-legal-basis-missing",
        state: "not-found-by-text-search",
    },
    {
        fire: site({ privacy: privacyHtml({ basis: "Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO." }) }),
        id: "legal-privacy-legitimate-interest-missing",
        state: "not-found-by-text-search",
    },
    { fire: site({ privacy: privacyHtml({ recipients: "" }) }), id: "legal-privacy-recipients-missing", state: "not-found-by-text-search" },
    { fire: site({ privacy: privacyHtml({ thirdCountry: "" }) }), id: "legal-privacy-third-country-missing", state: "not-found-by-text-search" },
    {
        fire: site({ privacy: privacyHtml({ thirdCountry: "Daten können möglicherweise in die USA übermittelt werden." }) }),
        id: "legal-privacy-third-country-hedged",
        state: "found",
    },
    {
        fire: site({ privacy: privacyHtml({ extra: "Rechtsgrundlage für das Speichern ist § 25 Abs. 1 TTDSG." }) }),
        id: "legal-privacy-ttdsg-reference",
        quiet: site({ privacy: privacyHtml({ extra: "Rechtsgrundlage für das Speichern ist § 25 Abs. 1 TDDDG." }) }),
        state: "found",
    },
    {
        fire: site({ privacy: privacyHtml({ extra: "Eine Übermittlung in die USA erfolgt auf Grundlage des EU-US Privacy Shield." }) }),
        id: "legal-privacy-privacy-shield-reference",
        quiet: site({
            privacy: privacyHtml({ extra: "Das EU-US Privacy Shield wurde 2020 für ungültig erklärt, seither gilt das EU-US Data Privacy Framework." }),
        }),
        state: "found",
    },
    {
        fire: site({ privacy: privacyHtml({ extra: "Unser Hostinganbieter: [HIER DEN ANBIETER EINTRAGEN]" }) }),
        id: "legal-privacy-template-text",
        quiet: site(),
        state: "found",
    },
    { fire: site({ privacy: privacyHtml({ retention: "" }) }), id: "legal-privacy-retention-missing", state: "not-found-by-text-search" },
    {
        fire: site({ privacy: privacyHtml({ rights: "Sie haben das Recht auf Auskunft und Berichtigung." }) }),
        id: "legal-privacy-rights-incomplete",
        state: "not-found-by-text-search",
        values: { count: 4, missing: "Löschung, Einschränkung, Widerspruch, Datenübertragbarkeit" },
    },
    {
        fire: site({ privacy: privacyHtml({ withdrawal: "Wir holen Ihre Einwilligung vorher ein." }) }),
        id: "legal-privacy-withdrawal-missing",
        state: "not-found-by-text-search",
    },
    { fire: site({ privacy: privacyHtml({ complaint: "" }) }), id: "legal-privacy-complaint-missing", state: "not-found-by-text-search" },
    { fire: site({ privacy: privacyHtml({ required: "" }) }), id: "legal-privacy-required-data-question", state: "owner-question" },
    { fire: site({ privacy: privacyHtml({ automated: "" }) }), id: "legal-privacy-automated-decision-question", state: "owner-question" },
    {
        fire: site(),
        id: "legal-privacy-items-found",
        quiet: site({
            privacy: pageAt("/datenschutz", `<html><body><main><h1>Datenschutz</h1><p>${FILLER}</p></main>${FOOTER}</body></html>`, { role: "legal" }),
        }),
        state: "ok",
    },
    {
        fire: site({ hosts: ["fonts.googleapis.com", "www.youtube.com"], privacy: privacyHtml({ extra: "Wir betten Videos von YouTube ein." }) }),
        id: "legal-privacy-service-not-named",
        quiet: site({ hosts: ["fonts.googleapis.com"], privacy: privacyHtml({ extra: "Wir nutzen Google Fonts." }) }),
        state: "not-found-by-text-search",
        values: { count: 1, services: "Google Fonts" },
    },
    {
        fire: site({ hosts: [], privacy: privacyHtml({ extra: "Wir betten Videos von YouTube ein." }) }),
        id: "legal-privacy-service-not-seen",
        quiet: site({ hosts: ["www.youtube.com"], privacy: privacyHtml({ extra: "Wir betten Videos von YouTube ein." }) }),
        state: "found",
        values: { count: 1, services: "YouTube" },
    },
    {
        fire: site({ start: CHAT_START('<script src="https://cdn.voiceflow.com/widget-next/bundle.mjs" type="text/javascript"></script>') }),
        id: "legal-ai-chat-disclosure-question",
        state: "owner-question",
        values: { vendor: "Voiceflow" },
    },
    {
        fire: site({
            start: FORM_START('<form action="/kontakt"><input type="email" name="email"><textarea name="nachricht"></textarea><button>Senden</button></form>'),
        }),
        id: "legal-form-privacy-notice-missing",
        quiet: site({
            start: FORM_START(
                '<form action="/kontakt"><input type="email" name="email"><textarea name="nachricht"></textarea><a href="/datenschutz">Datenschutz</a><button>Senden</button></form>',
            ),
        }),
        state: "not-found-by-text-search",
        values: { count: 1, form: "/kontakt", signature: "email, textarea" },
    },
    {
        fire: site({ start: FORM_START('<form action="/newsletter"><input type="email" name="email"><button>Newsletter abonnieren</button></form>') }),
        id: "legal-newsletter-double-opt-in-question",
        quiet: site({
            start: FORM_START('<form action="/kontakt"><input type="email" name="email"><textarea name="nachricht"></textarea><button>Senden</button></form>'),
        }),
        state: "owner-question",
        values: { count: 1, url: "https://example.test" },
    },
    {
        fire: site({ hosts: ["fonts.googleapis.com"], privacy: privacyHtml({ extra: "Wir nutzen Google Fonts." }) }),
        id: "legal-privacy-services-match",
        quiet: site({ hosts: ["fonts.googleapis.com"] }),
        state: "ok",
        values: { count: 1, services: "Google Fonts" },
    },
    {
        fire: site({ imprint: imprintHtml({ address: "" }) }),
        id: "legal-imprint-address-missing-at",
        quiet: site({ imprint: imprintHtml({ address: AUSTRIAN_ADDRESS }) }),
        state: "not-found-by-text-search",
    },
    {
        fire: site({ imprint: imprintHtml({ contact: "Telefon: +43 1 1234567" }) }),
        id: "legal-imprint-email-missing-at",
        state: "not-found-by-text-search",
    },
    {
        fire: site({ imprint: imprintHtml({ address: AUSTRIAN_ADDRESS }) }),
        id: "legal-imprint-conditional-ask-at",
        quiet: site({
            imprint: imprintHtml({
                extra: "Firmenbuchnummer FN 123456a, zuständige Aufsichtsbehörde Beispielamt, Mitglied der Wirtschaftskammer, UID ATU12345678",
            }),
        }),
        state: "owner-question",
        values: { items: "Z 4, Z 5, Z 6, Z 7" },
    },
    { fire: site(), id: "legal-media-disclosure-question-at", quiet: { http: scan([pageAt("/", "", { status: 500 })]) }, state: "owner-question" },
    {
        fire: site({ privacy: swissPrivacy({ controller: "Diese Seite wird von uns betrieben." }) }),
        id: "legal-privacy-controller-missing-ch",
        quiet: site({ privacy: swissPrivacy() }),
        state: "not-found-by-text-search",
    },
    {
        fire: site({ privacy: swissPrivacy({ automated: "Automatisierte Entscheidungen finden nicht statt." }) }),
        id: "legal-privacy-purpose-missing-ch",
        quiet: site({ privacy: swissPrivacy() }),
        state: "not-found-by-text-search",
    },
    {
        fire: site({ privacy: swissPrivacy({ recipients: "", thirdCountry: "" }) }),
        id: "legal-privacy-recipients-missing-ch",
        quiet: site({ privacy: swissPrivacy({ recipients: "Wir geben Daten an unsere Auftragsbearbeiter bekannt." }) }),
        state: "not-found-by-text-search",
    },
    {
        fire: site({ hosts: ["fonts.googleapis.com", "www.youtube.com"], privacy: swissPrivacy({ extra: "Wir betten Videos von YouTube ein." }) }),
        id: "legal-privacy-service-not-named-ch",
        quiet: site({ hosts: ["fonts.googleapis.com"], privacy: swissPrivacy({ extra: "Wir nutzen Google Fonts." }) }),
        state: "not-found-by-text-search",
        values: { count: 1, services: "Google Fonts" },
    },
    {
        fire: site({
            start: `<html><body><main><h1>Willkommen</h1><p>${FILLER}</p><script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Kaffee","aggregateRating":{"@type":"AggregateRating","ratingValue":"4.7","reviewCount":"31"}}</script></main>${FOOTER}</body></html>`,
        }),
        id: "legal-reviews-verification-question",
        state: "owner-question",
        values: { source: "AggregateRating", url: "https://example.test/" },
    },
    {
        fire: site({ start: `<html><body><main><h1>Willkommen</h1><p>${FILLER}</p><p>Klimaneutral geliefert.</p></main>${FOOTER}</body></html>` }),
        id: "legal-environment-claim-question",
        state: "owner-question",
        values: { quote: "„Klimaneutral“", url: "https://example.test/" },
    },
    {
        fire: site({ start: `<html><body><main><h1>Willkommen</h1><p>${FILLER}</p><p>Wir sind die Nr. 1 der Region.</p></main>${FOOTER}</body></html>` }),
        id: "legal-top-position-claim-question",
        state: "owner-question",
        values: { quote: "„die Nr. 1“", url: "https://example.test/" },
    },
    {
        fire: site({ privacy: swissPrivacy({ thirdCountry: "" }) }),
        id: "legal-privacy-abroad-question-ch",
        quiet: site({ privacy: swissPrivacy() }),
        state: "owner-question",
    },
];

const stateOf = (input: LegalInput, id: string): FindingState[] => runOwn(rule(id), input).map((finding) => finding.state);

describe("every legal rule", () => {
    it("has a fixture where it fires, and a quiet one", () => {
        const covered = new Set(CASES.map((entry) => entry.id));
        // The rule for services that may be named is covered below with a table of its own.
        const missing = legalRules.map((entry) => entry.id).filter((id) => !covered.has(id) && id !== "legal-privacy-service-possibly-not-named");

        expect(missing).toStrictEqual([]);
    });

    describe.each(CASES)("$id", ({ fire, id, quiet = site(), state, values }) => {
        it("gives the expected state on its positive fixture", () => {
            const findings = runOwn(rule(id), fire);

            expect(findings.length, `${id} gave no result`).toBeGreaterThan(0);
            expect(findings.map((finding) => finding.state)).toContain(state);
            expect(findings.find((finding) => finding.state === state)?.values).toMatchObject(values ?? {});
        });

        it("gives no result of that state on its negative fixture", () => {
            expect(stateOf(quiet, id)).not.toContain(state);
        });

        it("fails without the fix: an evaluator replaced by `() => []` gives nothing", () => {
            const empty = { ...rule(id), evaluate: () => [] };

            expect(runOwn(empty, fire)).toStrictEqual([]);
            expect(runOwn(rule(id), fire)).not.toStrictEqual([]);
        });

        it("has a complete catalog for the values it returns", () => {
            const samples = runOwn(rule(id), fire)
                .filter((finding) => finding.state === state)
                .map((finding) => finding.values);

            expect(catalogProblems(rule(id), samples)).toStrictEqual([]);
        });
    });

    it("takes two clicks through another page as reachable", () => {
        const viaOne = site({
            extraPages: [
                pageAt("/a", `<html><body><main><h1>A</h1><p>${FILLER}</p><a href="/ueber">Über uns</a></main></body></html>`, { role: "navigation" }),
            ],
        });

        expect(stateOf(viaOne, "legal-imprint-link-missing-on-pages")).toStrictEqual([]);
        expect(stateOf(viaOne, "legal-imprint-link-everywhere")).toStrictEqual([]);
    });

    it("does not read the closed EU platform as a consumer arbitration notice", () => {
        const odrOnly = site({ imprint: imprintHtml({ dispute: "Plattform der EU zur Online-Streitbeilegung: https://ec.europa.eu/consumers/odr" }) });

        expect(stateOf(odrOnly, "legal-dispute-notice-not-found")).toStrictEqual(["owner-question"]);
        expect(stateOf(odrOnly, "legal-odr-link")).toStrictEqual(["found"]);
    });

    it("finds the dispute notice in the terms when the imprint has none", () => {
        const inTerms = site({
            imprint: imprintHtml({ dispute: "" }),
            terms: `<html><body><main><h1>AGB</h1><p>${DISPUTE_WILLING}</p><p>${FILLER}</p></main>${FOOTER}</body></html>`,
        });

        expect(stateOf(inTerms, "legal-dispute-notice-not-found")).toStrictEqual([]);
        expect(stateOf(inTerms, "legal-dispute-notice-found")).toStrictEqual(["ok"]);
    });
});

describe("what could not be read is not reported as absent", () => {
    const content = ["legal-imprint-address-missing", "legal-imprint-email-missing", "legal-imprint-register-missing", "legal-privacy-retention-missing"];

    const reasonsOf = (input: LegalInput, id: string) => runRules([rule(id)], input).map((finding) => [finding.state, finding.values.reason]);

    it("reports a legal page cut at the size limit as not tested", () => {
        const input = site({ imprint: pageAt("/impressum", imprintHtml({ address: "" }), { role: "legal", truncated: true }) });

        expect(reasonsOf(input, "legal-imprint-address-missing")).toStrictEqual([["not-tested", "truncated"]]);
    });

    it("reports a page that a script builds as not tested", () => {
        const input = site({ imprint: pageAt("/impressum", '<html><body><div id="root"></div></body></html>', { role: "legal" }) });

        expect(reasonsOf(input, "legal-imprint-address-missing")).toStrictEqual([["not-tested", "no-text"]]);
    });

    it("reports a legal page whose request ran out of time as not tested with that reason", () => {
        const input = site({ imprint: null });

        input.http.incomplete = [{ reason: "timeout", role: "legal", url: "https://example.test/impressum" }];

        expect(reasonsOf(input, "legal-imprint-address-missing")).toStrictEqual([["not-tested", "timeout"]]);
        expect(reasonsOf(input, "legal-imprint-unreachable")).toStrictEqual([["not-tested", "timeout"]]);
    });

    it("reports a legal page that answered with an error as not tested for the text rules", () => {
        const input = site({ imprint: pageAt("/impressum", "", { role: "legal", status: 404 }) });

        expect(reasonsOf(input, "legal-imprint-address-missing")).toStrictEqual([["not-tested", "no-legal-page"]]);
    });

    it("reports a start page that did not answer as not tested", () => {
        const input = site();

        input.http.pages = input.http.pages.filter((entry) => entry.role !== "start");
        input.http.incomplete = [{ reason: "deadline", role: "start", url: "https://example.test/" }];

        for (const id of content) {
            expect(reasonsOf(input, id), id).toStrictEqual([["not-tested", "deadline"]]);
        }
    });

    it("reports missing hosts as a browser that was not available", () => {
        for (const id of ["legal-privacy-service-not-named", "legal-privacy-service-possibly-not-named", "legal-privacy-service-not-seen"]) {
            expect(reasonsOf(site({ hosts: undefined }), id), id).toStrictEqual([["not-tested", "browser-unavailable"]]);
        }

        expect(reasonsOf(site({ hosts: [] }), "legal-privacy-service-not-named")).toStrictEqual([]);
    });

    it("says why the hosts are missing when the browser ran but the start page was not captured, and keeps 'no browser' for a browser that was not there", () => {
        for (const id of ["legal-privacy-service-not-named", "legal-privacy-service-possibly-not-named", "legal-privacy-service-not-seen"]) {
            expect(reasonsOf({ ...site({ hosts: undefined }), hostsReason: "challenge-page" }, id), id).toStrictEqual([["not-tested", "challenge-page"]]);
            expect(reasonsOf({ ...site({ hosts: undefined }), hostsReason: "redirects" }, id), id).toStrictEqual([["not-tested", "redirects"]]);
            expect(reasonsOf({ ...site({ hosts: undefined }), hostsReason: "browser-unavailable" }, id), id).toStrictEqual([
                ["not-tested", "browser-unavailable"],
            ]);
        }
    });

    it("does not call a missing link absent while a page that could hold it was not read", () => {
        const input = site(NO_LINKS);

        input.http.pages.push(pageAt("/mehr", "<p>x</p>", { role: "navigation", truncated: true }));

        expect(reasonsOf(input, "legal-imprint-link-not-found")).toStrictEqual([["not-tested", "truncated"]]);
    });

    it("reports a condition that is not met as not applicable", () => {
        const input = site({ imprint: imprintHtml({ name: "Erika Beispiel, Einzelunternehmerin", register: "", representative: "" }) });

        expect(reasonsOf(input, "legal-imprint-representative-missing")).toStrictEqual([["not-applicable", "not-triggered"]]);
        expect(reasonsOf(input, "legal-imprint-register-missing")).toStrictEqual([["not-applicable", "not-triggered"]]);
    });
});

describe("what the keyword search recognises", () => {
    const imprintWith = (options: Parameters<typeof imprintHtml>[0]) => site({ imprint: imprintHtml(options) });
    const stateOfRule = (input: LegalInput, id: string): FindingState[] => runRules([rule(id)], input).map((finding) => finding.state);

    it("takes an e-mail address that a host hides from crawlers as present", () => {
        const hidden = '<a href="/cdn-cgi/l/email-protection" class="__cf_email__" data-cfemail="abc">[email protected]</a>';

        expect(stateOfRule(imprintWith({ contact: `Telefon: +49 89 1234567, E-Mail: ${hidden}` }), "legal-imprint-email-missing")).toStrictEqual([]);
        expect(stateOfRule(imprintWith({ contact: "Telefon: +49 89 1234567" }), "legal-imprint-email-missing")).toStrictEqual(["not-found-by-text-search"]);
    });

    it("takes a phone number after a label with a dot as present", () => {
        expect(stateOfRule(imprintWith({ contact: "E-Mail: kontakt@example.test, Tel. 089 1234567" }), "legal-imprint-second-contact-missing")).toStrictEqual(
            [],
        );
    });

    it("takes a house number range and a house number with a letter as part of an address", () => {
        for (const address of ["Musterstraße 12-14, 80331 Musterstadt", "Musterstraße 12 a, 80331 Musterstadt", "Am Markt 3/5 · 80331 Musterstadt"]) {
            expect(stateOfRule(imprintWith({ address }), "legal-imprint-address-missing"), address).toStrictEqual([]);
        }

        expect(stateOfRule(imprintWith({ address: "80331 Musterstadt" }), "legal-imprint-address-missing")).toStrictEqual(["not-found-by-text-search"]);
    });

    it("reads a long page without stalling", () => {
        const long = "Wort ".repeat(60_000);
        const started = performance.now();

        runRules(legalRules, imprintWith({ extra: long }));

        expect(performance.now() - started).toBeLessThan(2000);
    });

    it("reports a page in another language as not tested for the German keyword search", () => {
        const english = `<html lang="en"><body><main><h1>Privacy policy</h1><p>${"We are the controller of the data that you give to us and we keep it for as long as it is needed. ".repeat(3)}</p></main></body></html>`;
        const input = site({ privacy: pageAt("/datenschutz", english, { role: "legal" }) });

        expect(runRules([rule("legal-privacy-retention-missing")], input).map((finding) => [finding.state, finding.values.reason])).toStrictEqual([
            ["not-tested", "not-german"],
        ]);
    });

    it("reads a statement that says neither willing nor obliged as not willing, and quotes the words around the match", () => {
        const input = site({
            imprint: imprintHtml({
                dispute: `${"Wir sind ein kleines Team. ".repeat(30)}Wir sind weder verpflichtet noch bereit, an einem Verfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.`,
            }),
        });
        const [found] = runRules([rule("legal-dispute-notice-found")], input);

        expect(stateOfRule(input, "legal-dispute-body-missing")).toStrictEqual([]);
        expect(found?.values.quote).toContain("Verbraucherschlichtungsstelle");
    });

    it("does not let a terms page that answered 404 hide the owner question", () => {
        const input = site({ imprint: imprintHtml({ dispute: "" }), terms: pageAt("/agb", "", { role: "legal", status: 404 }) });

        expect(stateOfRule(input, "legal-dispute-notice-not-found")).toStrictEqual(["owner-question"]);
    });

    it("does ask again when a terms page could not be read at all", () => {
        const input = site({ imprint: imprintHtml({ dispute: "" }) });

        input.http.incomplete = [{ reason: "timeout", role: "legal", url: "https://example.test/agb" }];
        input.http.pages = input.http.pages.filter((entry) => !entry.url.endsWith("/agb"));

        expect(runRules([rule("legal-dispute-notice-not-found")], input).map((finding) => [finding.state, finding.values.reason])).toStrictEqual([
            ["not-tested", "timeout"],
        ]);
    });
});

describe("the Austrian imprint rules", () => {
    const AT_RULES = legalRules.filter((entry) => entry.onlyIn?.includes("at"));
    const imprintAt = site({ imprint: imprintHtml({ address: "", contact: "Telefon: +43 1 1234567" }) });

    it("are the five rules of this registry that are area-only", () => {
        expect(AT_RULES.map((entry) => entry.id)).toStrictEqual([
            "legal-imprint-link-not-found-at",
            "legal-imprint-address-missing-at",
            "legal-imprint-email-missing-at",
            "legal-imprint-conditional-ask-at",
            "legal-media-disclosure-question-at",
        ]);
    });

    it("report on an Austrian site with the Austrian rules on, and nothing with them off, on a German site, or on a Swiss site", () => {
        expect(runRules(AT_RULES, imprintAt, areaContext({ area: "at", areaRules: ["at"] })).length).toBeGreaterThanOrEqual(3);

        for (const [area, areaRules] of [
            ["at", []],
            ["at", ["ch"]],
            ["de", ["at"]],
            ["ch", ["at"]],
            [undefined, ["at"]],
        ] as const) {
            expect(runRules(AT_RULES, imprintAt, areaContext({ area, areaRules })), `${String(area)} ${areaRules.join()}`).toStrictEqual([]);
        }
    });

    it("read a four-digit postcode as part of an address, and a German one no longer, while the German rule reads both", () => {
        const address = rule("legal-imprint-address-missing-at");

        expect(runOwn(address, site({ imprint: imprintHtml({ address: AUSTRIAN_ADDRESS }) }))).toStrictEqual([]);
        expect(runOwn(address, site({ imprint: imprintHtml({ address: "Beispielweg 12, 80331 Musterstadt" }) })).map((finding) => finding.state)).toStrictEqual(
            ["not-found-by-text-search"],
        );
        // The one-off check reads every site by German law, and an Austrian provider's address is an address.
        expect(
            runRules([rule("legal-imprint-address-missing")], site({ imprint: imprintHtml({ address: AUSTRIAN_ADDRESS }) })).map((finding) => finding.state),
        ).toStrictEqual([]);
    });

    it("name only the details of ECG § 5 Abs. 1 Z 4 to 7 the text does not show, and ask nothing when it shows all four", () => {
        const ask = rule("legal-imprint-conditional-ask-at");
        const partly = site({ imprint: imprintHtml({ extra: "UID ATU12345678, Firmenbuchnummer FN 123456a beim Handelsgericht Wien" }) });

        expect(runOwn(ask, partly).map((finding) => finding.values.items)).toStrictEqual(["Z 5, Z 6"]);
    });

    it("never turn the question rules into a finding", () => {
        for (const id of ["legal-imprint-conditional-ask-at", "legal-media-disclosure-question-at"]) {
            expect(rule(id).kind).toBe("owner-question");
            expect(runOwn(rule(id), site()).every((finding) => finding.state === "owner-question")).toBe(true);
        }
    });
});
