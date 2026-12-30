import type { AreaContext, CountryArea, LegalArea } from "@/lib/site-check/legal-area";
import { isCountryArea, LEGAL_AREAS } from "@/lib/site-check/legal-area";

/**
 * Where each rule applies: the decision of plan 032 step 2, one place, as data. A rule that is not applied in a site's legal
 * area is reported as "not applicable" with the reason `law-elsewhere` and never evaluated (`runRules` in `run-rules.ts`); it is
 * never hidden. `area-decisions.test.ts` fails when a rule of any registry has no decision here, or when a decision names a
 * rule that does not exist.
 *
 * How a rule was classified (from the primary sources read on 2026-12-11). The classification says which checks run where; it is
 * not a legal assessment:
 *
 * - `germany-only`: every statute the rule rests on is German (TDDDG, DDG, BGB, EGBGB, PAngV, BFSG, VSBG, ElektroG, VerpackDG,
 *   JuSchG), the DSK guidance counting for the TDDDG as in `counts.ts`. The rule's text cites that statute, so on an Austrian
 *   or Swiss site it would report a violation of a law that does not bind the site.
 * - `gdpr-area`: the rule rests on the GDPR only, which applies in Germany and Austria as a regulation. It does not apply
 *   directly in Switzerland (note G1), where the DSG Art. 19 takes its place (plan step 4).
 * - `everywhere`: no statute (a technical, search or performance observation), or a standard that is not a national law.
 * - `mixed-basis`: the rule rests on a mix of laws, on an EU regulation the notes say nothing about, or on a standard and a
 *   German statute at once, so its basis does not settle the areas. The rule runs wherever the notes do not rule it
 *   out, which for the consent rules leaves Switzerland out (note C2 and C5: Swiss law asks for information and a way to
 *   refuse, not the prior consent the German rules look for).
 *
 * An area-only rule (`onlyIn` on the rule, `runRules` in `run-rules.ts`) is not decided here: it has no entry in this table, and
 * `area-decisions.test.ts` does not ask for one. It runs only for a site of its own country whose country flag is on, and is
 * skipped without a trace otherwise, so it never produces a "not applicable" row. `ruleRunsIn` below is the one place that
 * says whether a rule runs.
 *
 * Plan step 3 re-opens a `germany-only` consent or imprint rule for Austria with an Austrian basis (TKG 2021 § 165 Abs. 3,
 * ECG § 5 Abs. 1, MedienG § 25 Abs. 1); until a rule says so, it stays German.
 */

type AreaClass = "everywhere" | "gdpr-area" | "germany-only" | "mixed-basis";

interface AreaDecision {
    /** The areas the rule runs in. */
    areas: ReadonlyArray<LegalArea>;
    class: AreaClass;
    /** Why, in one or two sentences. For a `mixed-basis`, what the basis leaves open. */
    reason: string;
    /** The statute or source the decision rests on; each rule's own `basis` names the exact paragraph. */
    reference: string;
}

interface AreaGroup extends AreaDecision {
    /** The rules this decision covers. */
    ids: ReadonlyArray<string>;
}

const GERMANY: ReadonlyArray<LegalArea> = ["de"];
const GDPR_AREA: ReadonlyArray<LegalArea> = ["at", "de"];

const GERMANY_ONLY_LAWS = "Austrian and Swiss counterparts are different statutes (plan step 3 and 4) and are not in the notes for these rules.";

const AREA_GROUPS: ReadonlyArray<AreaGroup> = [
    {
        areas: GERMANY,
        class: "germany-only",
        ids: [
            "legal-imprint-link-not-found",
            "legal-imprint-unreachable",
            "legal-imprint-link-missing-on-pages",
            "legal-imprint-link-everywhere",
            "legal-imprint-link-text",
            "legal-imprint-address-missing",
            "legal-imprint-representative-missing",
            "legal-imprint-email-missing",
            "legal-imprint-second-contact-missing",
            "legal-imprint-register-missing",
            "legal-imprint-vat-id-question",
            "legal-imprint-vat-id-placeholder",
            "legal-imprint-vat-id-malformed",
            "legal-imprint-template-text",
            "legal-imprint-conditional-keywords",
            "legal-imprint-conditional-ask",
            "legal-imprint-tmg-reference",
            "legal-imprint-items-found",
        ],
        reason: "The imprint duty and the items the rules look for are those of the German DDG § 5. Austria has ECG § 5 Abs. 1 and MedienG § 25 Abs. 1 (step 3.2), Switzerland UWG Art. 3 Abs. 1 lit. s Z 1 (step 4.3): other statutes with other items.",
        reference: "DDG § 5 Abs. 1",
    },
    {
        areas: GERMANY,
        class: "germany-only",
        ids: ["legal-privacy-ttdsg-reference"],
        reason: "It reports the old name of a German law. Austria's counterpart is TKG 2021 § 165 Abs. 3, Switzerland's FMG Art. 45c, and neither was renamed with it.",
        reference: "BGBl. 2024 I Nr. 149 Art. 8 Nr. 1",
    },
    {
        areas: GERMANY,
        class: "germany-only",
        ids: ["legal-imprint-rstv-reference"],
        reason: "It reports the old name of a German interstate treaty: the MStV repealed the RStV in Germany, and § 18 Abs. 2 MStV is the current basis for naming the person responsible for editorial content. Austria and Switzerland have no such repeal.",
        reference: "MStV § 18 Abs. 2; Staatsvertrag zur Modernisierung der Medienordnung in Deutschland Art. 2",
    },
    {
        areas: GERMANY,
        class: "germany-only",
        ids: ["legal-imprint-tdg-mdstv-reference"],
        reason: "It reports a German act and a German interstate treaty that were repealed on the same day. Austria and Switzerland never had them.",
        reference: "ElGVG Art. 5; Neunter Rundfunkänderungsstaatsvertrag Art. 2",
    },
    {
        areas: GERMANY,
        class: "germany-only",
        ids: ["legal-affiliate-label-missing", "legal-prize-draw-conditions-missing"],
        reason: `The labelling duty is that of the German DDG § 6 Abs. 1. ${GERMANY_ONLY_LAWS}`,
        reference: "DDG § 6 Abs. 1 Nr. 1 und 4",
    },
    {
        areas: GERMANY,
        class: "germany-only",
        ids: ["legal-dispute-notice-not-found", "legal-dispute-notice-unclear", "legal-dispute-body-missing", "legal-dispute-notice-found"],
        reason: `The notice about a consumer dispute resolution body is the duty of the German VSBG § 36. ${GERMANY_ONLY_LAWS}`,
        reference: "VSBG § 36 Abs. 1 bis 3",
    },
    {
        areas: GERMANY,
        class: "germany-only",
        ids: [
            "consent-storage-before-click",
            "consent-choice-changes-nothing",
            "consent-reject-first-layer",
            "consent-button-values",
            "consent-reject-label",
            "consent-legal-links-covered",
            "consent-asked-again-after-reject",
            "consent-cookie-lifetime",
            "consent-added-without-click",
            "consent-services-vs-hosts",
            "consent-google-consent-after-reject",
            "consent-tcf-consent-before-choice",
            "consent-tcf-consent-after-reject",
            "consent-fingerprinting-before-choice",
        ],
        reason: "The rules look for what loads or is offered before a choice, as the German TDDDG § 25 Abs. 1 and the DSK guidance on it ask. The text of each names those. Austria's TKG 2021 § 165 Abs. 3 asks for active consent on clear information, and the data protection authority's decision of 2023-09-19 asks for an equal way to refuse on the first level; plan step 3.1 re-opens these rules for Austria with that basis. Switzerland's FMG Art. 45c asks for information and a way to refuse (notes C2, C5).",
        reference: "TDDDG § 25 Abs. 1; DSK Orientierungshilfe Digitale Dienste",
    },
    {
        areas: GERMANY,
        class: "germany-only",
        ids: ["a11y-info-page-missing", "a11y-info-page-authority", "a11y-info-page-links", "a11y-info-page-axe", "a11y-info-page-ok"],
        reason: "The accessibility information the rules look for is the duty of the German BFSG § 14 Abs. 1 Nr. 2 with Anlage 3. Austria's BaFG is in force from 2025-06-28, and its Anlage 1 (3. Abschnitt lit. c, read on 2026-12-13) names no web standard (`BAFG_ANLAGE_1_LIT_C` in `rules/legal/sources.ts`); Switzerland's BehiG names none either (C4).",
        reference: "BFSG § 14 Abs. 1 Nr. 2, Anlage 3 Nr. 1 d)",
    },
    {
        areas: GERMANY,
        class: "germany-only",
        ids: ["a11y-info-page-requirements", "a11y-info-page-barriers", "a11y-info-page-feedback", "a11y-info-page-enforcement"],
        reason: "The rules search the page that the German information rules find (BFSG § 14 Abs. 1 Nr. 2) for words. The first rests on BFSG Anlage 3 Nr. 1 c), a description of how the service meets the requirements (read on 2026-12-21). Austria's BaFG Anlage 3 Z 1 lit. c has the same item (read on 2026-12-21), but the rule cites the German statute and the information rules do not run in Austria, so it is not run there. The other three parts are the model of BGG § 12b Abs. 2, a duty of federal public bodies: neither BFSG Anlage 3 (Nr. 1 ends at d)) nor BaFG Anlage 3 (Z 1 ends at lit. c)) asks a private provider for them. The BFSG's own routes against a private provider, § 32 (application to the market-surveillance authority) and § 34 (conciliation under § 16 BGG), are cited in the basis of the enforcement rule. Switzerland's BehiG has no such duty (C4).",
        reference: "BFSG § 14 Abs. 1 Nr. 2, Anlage 3 Nr. 1 c); BGG § 12b Abs. 2 Nr. 1 bis 3 (a model)",
    },
    {
        areas: LEGAL_AREAS,
        class: "everywhere",
        ids: ["a11y-overlay-widget"],
        reason: "No statute is behind it: it observes a script address and cites what the Bundesfachstelle Barrierefreiheit, the European Disability Forum and the International Association of Accessibility Professionals write about overlays, which is no statute of any country: the Bundesfachstelle's page says that an online shop cannot meet its duties under the BFSG with an overlay tool, a statement about the BFSG that it does not rest on a Swiss or Austrian counterpart, and the other two say nothing of a country's law. No law read forbids an overlay. The text states only what was seen and says what a widget cannot do, so it holds for a site of any area.",
        reference: "none: the guidance named in its basis (read on 2026-12-21)",
    },
    {
        areas: GERMANY,
        class: "germany-only",
        ids: [
            "shop-withdrawal-page-missing",
            "shop-withdrawal-period-missing",
            "shop-withdrawal-form-missing",
            "shop-return-cost-question",
            "shop-withdrawal-function-missing",
            "shop-withdrawal-function-label-question",
            "shop-subscription-question",
            "shop-cancellation-button-missing",
            "shop-cancellation-button-label-question",
            "shop-delivery-time-missing",
            "shop-terms-question",
            "shop-order-button-vague",
            "shop-order-button-label-question",
            "shop-checkout-payment-missing",
            "shop-checkout-delivery-missing",
            "shop-withdrawal-confirm-question",
            "shop-cancellation-confirm-question",
        ],
        reason: `The duties about withdrawal, the order button, cancellation and checkout are those of the German BGB and EGBGB. ${GERMANY_ONLY_LAWS} Swiss UWG Art. 3 Abs. 1 lit. s Z 2 to 4 (steps in the order, correcting input, confirmation) are read but not quoted in the notes.`,
        reference: "BGB §§ 312i, 312j, 312k, 355, 356, 356a, 357; EGBGB Art. 246a § 1 and Anlagen 1 and 2",
    },
    {
        areas: GERMANY,
        class: "germany-only",
        ids: [
            "shop-vat-notice-missing",
            "shop-shipping-notice-missing",
            "shop-price-missing-at-product",
            "shop-net-price-shown",
            "shop-unit-price-question",
            "shop-lowest-price-missing",
        ],
        reason: `The price indication duties are those of the German PAngV. ${GERMANY_ONLY_LAWS} ECG § 5 Abs. 2 (prices in information society services, notes A2a) is a different, narrower duty.`,
        reference: "PAngV §§ 2 to 6, 10, 11",
    },
    {
        areas: GERMANY,
        class: "germany-only",
        ids: ["shop-weee-number-missing", "shop-packaging-register-question", "shop-age-check-question"],
        reason: `The duties about the electrical equipment register number, the packaging register and the age check are those of the German ElektroG, VerpackDG and JuSchG. ${GERMANY_ONLY_LAWS}`,
        reference: "ElektroG § 6; VerpackDG § 6; JuSchG § 10",
    },
    {
        areas: GDPR_AREA,
        class: "gdpr-area",
        ids: [
            "legal-privacy-link-not-found",
            "legal-privacy-unreachable",
            "legal-privacy-link-missing-on-pages",
            "legal-privacy-controller-missing",
            "legal-privacy-dpo-question",
            "legal-privacy-legal-basis-missing",
            "legal-privacy-legitimate-interest-missing",
            "legal-privacy-recipients-missing",
            "legal-privacy-third-country-missing",
            "legal-privacy-third-country-hedged",
            "legal-privacy-retention-missing",
            "legal-privacy-rights-incomplete",
            "legal-privacy-withdrawal-missing",
            "legal-privacy-complaint-missing",
            "legal-privacy-required-data-question",
            "legal-privacy-automated-decision-question",
            "legal-privacy-template-text",
            "legal-privacy-items-found",
        ],
        reason: "The privacy notice items rest on the GDPR alone (Art. 12 and 13), a regulation that applies in Germany and Austria. In Switzerland it applies only to offers to people in the EU or the observation of their behaviour (note G1); otherwise DSG Art. 19 asks for the notice (step 4.2).",
        reference: "DSGVO Art. 12, Art. 13",
    },
    {
        areas: GDPR_AREA,
        class: "gdpr-area",
        ids: ["legal-privacy-privacy-shield-reference"],
        reason: "It reports an adequacy decision under GDPR Art. 45 that the CJEU annulled for the whole Union; the GDPR applies in Germany and Austria. In Switzerland the corresponding adequacy rests on DSG Art. 16 and a decision of the EDÖB, which this rule does not cite (note G1).",
        reference: "DSGVO Art. 45 Abs. 1; Durchführungsbeschluss (EU) 2016/1250; EuGH C-311/18",
    },
    {
        areas: GDPR_AREA,
        class: "gdpr-area",
        ids: ["legal-form-privacy-notice-missing", "legal-newsletter-double-opt-in-question"],
        reason: "The note at a form rests on the GDPR alone: Art. 13 Abs. 1 has the controller give the information at the time the data is collected, and Art. 7 Abs. 1 has it prove a consent. Both are a regulation that applies in Germany and Austria; DDG § 5 says nothing about it (read on 2026-12-20). In Switzerland the GDPR applies only to offers to people in the EU or the observation of their behaviour (note G1); otherwise DSG Art. 19 Abs. 1 and 2 (read on 2026-12-20) asks the controller to inform the person when it obtains the data, and a Swiss counterpart of the rule is not built.",
        reference: "DSGVO Art. 13 Abs. 1, Art. 7 Abs. 1",
    },
    {
        areas: GDPR_AREA,
        class: "mixed-basis",
        ids: ["consent-third-party-before-click", "consent-pre-ticked-toggle", "consent-withdrawal-control", "consent-google-consent-mode-before-choice"],
        reason: "The basis mixes the GDPR (Art. 4 Nr. 11, Art. 6 Abs. 1, Art. 7 Abs. 3) with the TDDDG, the DSK guidance on it or the Planet49 ruling. The GDPR part applies in Austria; whether the TDDDG and DSK part carries over to TKG 2021 § 165 Abs. 3 is open. Runs for Austria as today; not for Switzerland (notes C2, C5, G1).",
        reference: "DSGVO Art. 4 Nr. 11, Art. 6 Abs. 1, Art. 7 Abs. 3; TDDDG § 25 Abs. 1; DSK; EuGH C-673/17",
    },
    {
        areas: GERMANY,
        class: "germany-only",
        ids: ["consent-google-consent-denied-after-reject"],
        reason: "Its basis is a vendor note only, and it says that the counterpart rule (consent-google-consent-after-reject, TDDDG § 25 Abs. 1) has nothing to report. It follows that rule: on a site where the counterpart is left out, it is left out too.",
        reference: "none of its own; follows consent-google-consent-after-reject (TDDDG § 25 Abs. 1)",
    },
    {
        areas: GDPR_AREA,
        class: "mixed-basis",
        ids: ["legal-privacy-service-not-seen", "legal-privacy-services-match"],
        reason: "The basis is the DSK's guidance (Rz. 40) and a table of known services, with no statute of its own. The rules follow legal-privacy-service-not-named and its counterpart, which rest on the GDPR (Art. 13 Abs. 1 lit. e) with the same guidance. Whether the guidance carries over to Austria is open. Runs for Austria as today; not for Switzerland (note G1).",
        reference: "DSK Orientierungshilfe Digitale Dienste Rz. 40; follows DSGVO Art. 13 Abs. 1 lit. e",
    },
    {
        areas: GDPR_AREA,
        class: "mixed-basis",
        ids: ["legal-privacy-service-not-named", "legal-privacy-service-possibly-not-named"],
        reason: "The rules compare the privacy notice with the hosts the start page contacted before a click. The duty to name recipients is the GDPR's (Art. 13 Abs. 1 lit. e), which applies in Austria; the list of services and the reading of what counts as one rest on the DSK's guidance (Rz. 40) on the German consent model. Whether that carries over is open. Runs for Austria as today; not for Switzerland (note G1).",
        reference: "DSGVO Art. 13 Abs. 1 lit. e; DSK Orientierungshilfe Digitale Dienste Rz. 40",
    },
    {
        areas: GDPR_AREA,
        class: "mixed-basis",
        ids: ["shop-product-safety-question"],
        reason: "The basis is an EU regulation, (EU) 2023/988 Art. 19 (the General Product Safety Regulation, applicable since 2024-12-13), which applies directly in Germany and Austria. The check is not run for a site whose legal area is Switzerland, because the Swiss Produktesicherheitsgesetz (SR 930.11, Stand 1. September 2023, read on 2026-12-20) has no provision on information in an online offer. That is what the check does and not a statement that the Regulation does not apply: under Art. 4 an offer online counts as made available on the market of the Union when it is aimed at consumers in the Union, so a Swiss shop that sells into the Union can be in scope. The owner's EU target statement switches on the GDPR rules only (class gdpr-area) and does not run this rule. Whether to run it for a Swiss shop aimed at the Union is open.",
        reference: "Verordnung (EU) 2023/988 Art. 19; PrSG (SR 930.11) read, no counterpart found",
    },
    {
        areas: GDPR_AREA,
        class: "mixed-basis",
        ids: ["shop-energy-label-question", "shop-textile-fibre-question"],
        reason: "The basis is EU regulations that apply directly in Germany and Austria: (EU) 2017/1369 Art. 5 Abs. 1 with the delegated acts per product group, and (EU) 2020/740 Art. 6 Abs. 7 for tyres (the energy label), and (EU) 1007/2011 Art. 16 Abs. 1 (textile fibre composition), read on 2026-12-21. The check is not run for a site whose legal area is Switzerland, and that is what the check does and not a statement that no Swiss duty exists. For the energy label Switzerland has its own Energieeffizienzverordnung (SR 730.02), whose text on online offers was not read, so a Swiss counterpart is not built. For textile fibre composition a search of the titles in Fedlex for Textil, Faserzusammensetzung and Faserbezeichnung found no statute, which is not proof that there is none. Whether a Swiss shop that sells to consumers in the Union is in scope of these acts was not checked, and the owner's EU target statement switches on the GDPR rules only and does not run these rules. Whether to run them for a Swiss shop aimed at the Union is open.",
        reference:
            "Verordnung (EU) 2017/1369 Art. 5 Abs. 1; Verordnung (EU) 2020/740 Art. 6 Abs. 7; Verordnung (EU) 1007/2011 Art. 16 Abs. 1; EnEV (SR 730.02) not read",
    },
    {
        areas: GERMANY,
        class: "mixed-basis",
        ids: ["shop-battery-information-question"],
        reason: "The duty on a website is that of the German BattDG § 24 Abs. 3, which gives the Regulation (EU) 2023/1542 Art. 74 Abs. 1, 2, 4 and 5 its form for distance sellers (Chapter VIII has applied since 2025-08-18, the BattDG is in force since 2025-10-07, both read on 2026-12-21). The Regulation applies directly in Austria as well, but the Austrian law that gives its Art. 74 the form of a duty for distance sellers was not read, and neither were the Swiss rules on batteries, so the check is not run there. That is what the check does and not a statement that no duty exists in those countries. Whether to run it for Austria is open.",
        reference: "BattDG § 24 Abs. 3; Verordnung (EU) 2023/1542 Art. 74",
    },
    {
        areas: GDPR_AREA,
        class: "mixed-basis",
        ids: ["legal-reviews-verification-question"],
        reason: "Germany has UWG § 5b Abs. 3 (since 2022-05-28) and Austria UWG § 2 Abs. 6b, two statutes with the same content that both bind a site of their own country, and the rule's text names both. The check is not run for a site whose legal area is Switzerland: the Swiss UWG (SR 241, Stand 1. Januar 2025, Art. 3, read on 2026-12-20) has no provision on reviews in the text read, and Art. 3 Abs. 1 Bst. b on false or misleading statements is general and is not read as a duty to say how reviews are checked. That is what the check does and not a statement that no Swiss rule applies. Whether Art. 3 carries that reading is open.",
        reference: "UWG § 5b Abs. 3 (DE); UWG § 2 Abs. 6b (AT); UWG Art. 3 Abs. 1 Bst. b (CH) not applied",
    },
    {
        areas: GDPR_AREA,
        class: "mixed-basis",
        ids: ["legal-environment-claim-question", "legal-top-position-claim-question"],
        reason: "Germany and Austria both transpose the same EU directives: the annexes of the two UWG (Nr. 4a and 4c, Z 4a and 4c, read on 2026-12-24) prohibit the same environmental claims, and § 5 (DE) and § 2 (AT) the same misleading statements; the rules' texts name both. The checks are not run for a site whose legal area is Switzerland, and that is what the check does and not a statement that no Swiss duty exists: the Swiss UWG (SR 241, Stand 1. Januar 2025, read on 2026-12-24) has Art. 3 Abs. 1 Bst. x, which asks for objective and verifiable grounds for climate claims, and Bst. b on false or misleading statements. A Swiss question of its own is not built.",
        reference: "UWG Anhang Nr. 4a und 4c, § 5 (DE); UWG Anhang Z 4a und 4c, § 2 Abs. 1 (AT); UWG Art. 3 Abs. 1 Bst. b und x (CH) not built",
    },
    {
        areas: LEGAL_AREAS,
        class: "mixed-basis",
        ids: ["a11y-violation", "a11y-violation-wcag22", "a11y-reflow-horizontal-scroll", "a11y-focus-trap", "a11y-logged-in-violation", "a11y-coverage"],
        reason: "The measurement is WCAG, a standard and not a national law, and runs everywhere (plan steps 3.4 and 4.4). The basis also names BFSG § 3 Abs. 1 with BFSGV § 12 Nr. 3, and the coverage text names the BFSG, which on an Austrian or Swiss site is not the statute that applies (BaFG; BehiG, whose Art. 6 names no standard). Whether the statute line should change per area is open; Anlage 1 of Austria's BaFG names no technical standard.",
        reference: "WCAG 2.1 and 2.2 level A and AA (EN 301 549 clause 9); BFSG § 3 Abs. 1 with BFSGV § 12 Nr. 3",
    },
    {
        areas: LEGAL_AREAS,
        class: "mixed-basis",
        ids: ["legal-odr-link", "legal-ai-chat-disclosure-question"],
        reason: "The basis is an EU regulation (2024/3228 on the end of the online dispute platform, 2024/1689 Art. 50 on AI disclosure), which the notes do not cover; the ODR text also names DDG § 5 Abs. 1 Nr. 2 for the e-mail address in the imprint. Whether and how they bind an Austrian or Swiss site is open. Runs everywhere as today.",
        reference: "Verordnung (EU) 2024/3228 Art. 1 und 2; Verordnung (EU) 2024/1689 Art. 50 Abs. 1 und 5; DDG § 5 Abs. 1 Nr. 2",
    },
    {
        areas: LEGAL_AREAS,
        class: "everywhere",
        ids: [
            "a11y-needs-review",
            "a11y-needs-review-wcag22",
            "a11y-best-practice",
            "a11y-page-not-scanned",
            "a11y-document-not-tested",
            "a11y-closed-regions",
            "a11y-text-spacing-clipped",
            "a11y-focus-not-visible",
            "a11y-focus-order-jump",
            "a11y-focus-order-visual",
            "a11y-keyboard-unreachable",
            "a11y-focus-hidden-element",
            "a11y-probe-not-run",
            "a11y-logged-in-not-checked",
            "a11y-logged-in-read",
        ],
        reason: "A measurement against WCAG or the axe-core documentation, or a statement about what was not tested. Neither is a national law, and no statute is named in the basis.",
        reference: "none (WCAG 2.1 and 2.2, axe-core documentation)",
    },
    {
        areas: LEGAL_AREAS,
        class: "everywhere",
        ids: ["consent-gpc-signal", "consent-frame-not-loaded"],
        reason: "An observation only; the basis says that no source read regulates what a site must do with the signal, and that the second is a note about the reach of the check.",
        reference: "none",
    },
    {
        areas: LEGAL_AREAS,
        class: "everywhere",
        ids: [
            "technical-cookie-secure-missing",
            "technical-cookie-samesite-none-insecure",
            "technical-cookie-session-httponly",
            "technical-cookie-secure-all",
            "technical-caa-missing",
            "technical-caa-ok",
            "technical-certificate-algorithm-weak",
            "technical-certificate-algorithms",
            "technical-certificate-expiry",
            "technical-certificate-expiry-ok",
            "technical-dmarc-missing",
            "technical-dmarc-none",
            "technical-dnssec-algorithm-legacy",
            "technical-dnssec-algorithms",
            "technical-dnssec-missing",
            "technical-dnssec-ok",
            "technical-domain-expiry",
            "technical-domain-expiry-ok",
            "technical-hsts-present",
            "technical-hsts-preload",
            "technical-hsts-preload-ok",
            "technical-hsts-preload-possible",
            "technical-html-weight",
            "technical-http-first-redirect-other-host",
            "technical-http-not-redirected",
            "technical-integrity-policy-missing",
            "technical-integrity-policy-ok",
            "technical-mail-records-ok",
            "technical-many-requests",
            "technical-mixed-content",
            "technical-outdated-library",
            "technical-secret-in-script",
            "technical-source-map-exposed",
            "technical-mta-sts-missing",
            "technical-mta-sts-ok",
            "technical-isolation-headers-missing",
            "technical-blank-noopener",
            "technical-sri-missing",
            "technical-csp-weak",
            "technical-no-compression",
            "technical-pq-key-exchange-missing",
            "technical-pq-key-exchange-ok",
            "technical-redirect-chain-long",
            "technical-redirect-chain-three-hops",
            "technical-redirects-single-hop",
            "technical-security-headers-missing",
            "technical-security-txt-contact-missing",
            "technical-security-txt-expired",
            "technical-security-txt-expires-missing",
            "technical-security-txt-missing",
            "technical-security-txt-ok",
            "technical-spf-missing",
            "technical-spf-permissive",
            "technical-tls-modern",
            "technical-tls-rpt-missing",
            "technical-tls13-not-offered",
            "technical-wordpress-users-public",
            "technical-wordpress-version-in-assets",
            "technical-www-variant-no-redirect",
        ],
        reason: "A technical observation on the HTTP, TLS, DNS or cookie attributes of the site, resting on an RFC, a W3C or vendor document, or a convention. No statute is named in the basis.",
        reference:
            "none (RFCs, W3C, IANA registries, NIST FIPS 203 to 205, CA/Browser Forum Baseline Requirements, BSI TR-03182, vendor documentation, convention)",
    },
    {
        areas: LEGAL_AREAS,
        class: "everywhere",
        ids: ["technical-exposed-backup-file", "technical-exposed-config-file", "technical-exposed-directory-listing", "technical-exposed-repository"],
        reason: "An observation about what a request reaches: a file whose first bytes match its signature. It says nothing about whether personal data are in it, so no verdict is stated and it runs in all three areas. The duty of security of processing that it touches is GDPR Art. 32 Abs. 1 and 2 (Germany, Austria; read on 2026-12-21) and, in Switzerland, DSG Art. 8 Abs. 1 and 2 with DSV Art. 1 to 3 (read on 2026-12-21). The rule's basis names the first; the report of a Swiss site with the Swiss rules on shows the second (`rules/area-wording.ts`).",
        reference: "DSGVO Art. 32 Abs. 1 und 2; DSG Art. 8 Abs. 1 und 2 mit DSV Art. 1 bis 3",
    },
    {
        areas: LEGAL_AREAS,
        class: "everywhere",
        ids: ["ai-llms-txt", "ai-markdown-answer", "ai-page-not-quotable", "ai-text-needs-script"],
        reason: "An observation about what a request or a page shows to AI assistants, resting on a search engine's documentation, a proposal or an RFC. No statute is named in the basis.",
        reference: "none (Google Search Central, llmstxt.org, RFC 9110, RFC 7763)",
    },
    {
        areas: LEGAL_AREAS,
        class: "everywhere",
        ids: ["ai-crawler-visit"],
        reason: "An observation of how the start page answers a request under the name of two AI crawlers from the check's own address, always with the severity ok and never a finding. It rests on the operators' own documentation (OpenAI and Perplexity name the user agent and advise allowing the crawler by name and by its published addresses). No statute is named in the basis and none turns on the answer: a site that turns the visit away is normally protected, and the row says it proves nothing about the real crawler. It runs in Germany, Austria and Switzerland alike.",
        reference: "none (OpenAI, Overview of OpenAI crawlers; Perplexity, Perplexity Crawlers)",
    },
    {
        areas: LEGAL_AREAS,
        class: "everywhere",
        ids: ["ai-agent-file-invalid", "ai-agent-files-disagree", "ai-agent-interfaces", "ai-skill-digest-mismatch"],
        reason: "An observation about which files a site offers agents and whether a file matches the standard it names, resting on RFCs and published drafts (the API catalogue, OAuth metadata, the AI catalogue, A2A agent cards, agent skills, UCP and ACP, and the declarative WebMCP attributes). No statute is named in the basis and none turns on a missing file: it is information, and a wrong file is a low finding.",
        reference: "none (RFC 9727, RFC 8414, RFC 9728, A2A, AI Catalog draft, agent skills discovery draft, WebMCP draft, UCP, ACP)",
    },
    {
        areas: LEGAL_AREAS,
        class: "everywhere",
        ids: ["ai-agent-file-secret"],
        reason: "An observation about what a request reaches: a file that anyone can request holds what has the form of a key or a token of a well-known service. It says nothing about whether personal data are in it or which statute is touched, so no verdict is stated and it runs in all three areas, like the exposed configuration files. The duty of security of processing that it touches is GDPR Art. 32 Abs. 1 and 2 (Germany, Austria; read on 2026-12-21) and, in Switzerland, DSG Art. 8 Abs. 1 and 2 with DSV Art. 1 to 3 (read on 2026-12-21). The rule's basis names the first; the report of a Swiss site with the Swiss rules on shows the second (`rules/area-wording.ts`).",
        reference: "DSGVO Art. 32 Abs. 1 und 2; DSG Art. 8 Abs. 1 und 2 mit DSV Art. 1 bis 3",
    },
    {
        areas: ["at", "de"],
        class: "mixed-basis",
        ids: ["ai-rights-contradiction", "ai-rights-signals"],
        reason: "The rules state which explicit signals about the use of content for AI training a site gives and whether two of them point in opposite directions, and say nothing of their validity. Whether a reservation is valid differs by country and is open: in Germany UrhG § 44b Abs. 3 (read on 2026-12-23) makes an online reservation effective only in machine-readable form, in Austria UrhG § 42h Abs. 6 (RIS, version of 2026-12-23) denies the free use for own use where the ban is stated by an appropriate reservation, for example by machine-readable means, and the Bundesgerichtshof asked the Court of Justice on 2026-12-17 (I ZR 281/25) what machine-readable means. The Swiss provision was not read (the consolidated text of Fedlex could not be fetched as text). So the rules run in Germany and Austria, name no statute, and are left out for Switzerland until its law was read.",
        reference: "UrhG § 44b Abs. 3 (DE), UrhG § 42h Abs. 6 (AT), BGH I ZR 281/25; Swiss law not read",
    },
    {
        areas: LEGAL_AREAS,
        class: "everywhere",
        ids: [
            "seo-ai-crawlers",
            "seo-broken-links",
            "seo-canonical-everywhere",
            "seo-canonical-missing",
            "seo-canonical-other-host",
            "seo-h1-count",
            "seo-hreflang-invalid",
            "seo-hreflang-no-return",
            "seo-hreflang-no-self",
            "seo-hreflang-x-default-missing",
            "seo-lang-missing",
            "seo-legal-page-article-type",
            "seo-favicon-missing",
            "seo-links-checked",
            "seo-local-business-schema-missing",
            "seo-meta-description-duplicate",
            "seo-meta-description-long",
            "seo-meta-description-missing",
            "seo-meta-email-mismatch",
            "seo-meta-phone-mismatch",
            "seo-nav-page-not-in-sitemap",
            "seo-noindex-in-sitemap",
            "seo-not-found-status",
            "seo-og-image-missing",
            "seo-og-tags-missing",
            "seo-placeholder-content",
            "seo-product-schema-missing",
            "seo-robots-sitemap-ok",
            "seo-sitemap-broken-urls",
            "seo-sitemap-urls-ok",
            "seo-structured-data-incomplete",
            "seo-structured-data-invalid",
            "seo-structured-data-ok",
            "seo-title-duplicate",
            "seo-title-missing",
            "seo-title-site-name-only",
            "seo-utm-outbound-links",
            "seo-viewport-missing",
        ],
        reason: "A search or markup observation resting on a search engine's or a protocol's documentation, or a convention. No statute is named in the basis.",
        reference: "none (search engine documentation, sitemaps.org, Open Graph, convention)",
    },
    {
        areas: LEGAL_AREAS,
        class: "everywhere",
        ids: [
            "performance-lcp-slow",
            "performance-cls-high",
            "performance-tbt-high",
            "performance-page-heavy",
            "performance-images-broken",
            "performance-images-oversized",
            "performance-ttfb-slow",
            "performance-page-not-measured",
            "performance-frames-not-loaded",
            "performance-measurement-capped",
        ],
        reason: "A page speed measurement against the customary thresholds, shown as a measured value. No statute is named in the basis.",
        reference: "none (convention)",
    },
];

/** The decision of each rule, by its id. */
const AREA_DECISIONS: Readonly<Record<string, AreaDecision>> = Object.fromEntries(
    AREA_GROUPS.flatMap(({ ids, ...decision }) => ids.map((id): [string, AreaDecision] => [id, decision])),
);

/**
 * Whether a rule runs in an area. A rule's own `appliesIn` wins; otherwise the decision above; a rule with neither runs
 * everywhere (so no rule changes meaning by this module alone).
 */
const ruleAppliesIn = (rule: { appliesIn?: ReadonlyArray<LegalArea> | undefined; id: string }, area: LegalArea): boolean =>
    (rule.appliesIn ?? AREA_DECISIONS[rule.id]?.areas ?? LEGAL_AREAS).includes(area);

/** What the rules that really ran stand for, as a report states it (`buildReport`): the one reading of an `AreaContext` that every layer uses. */
interface EffectiveArea {
    /** The countries whose own rules were switched on, for a site of a country area; empty for a German site, whose report states none. */
    areaRules: ReadonlyArray<CountryArea>;
    /** The country rules that are on for the site's own area: only these word the report by the country (`rules/area-wording.ts`). */
    countries: ReadonlyArray<CountryArea>;
    /** Set only when the GDPR rules ran for a Swiss site on the owner's statement: it takes the statement only with the Swiss rules on. */
    euTarget?: true;
    /** The site's area when it is a country's; missing for Germany, whose report states none. */
    legalArea?: CountryArea;
}

const effectiveArea = ({ area, areaRules, euTarget }: AreaContext): EffectiveArea => {
    return {
        areaRules: isCountryArea(area) ? areaRules : [],
        countries: areaRules.filter((country) => country === area),
        ...(euTarget && area === "ch" && areaRules.includes("ch") && { euTarget: true as const }),
        ...(isCountryArea(area) && { legalArea: area }),
    };
};

/**
 * Whether the GDPR rules run for a Swiss site: its owner says the site is offered to people in the EU or observes their behaviour (`euTarget`), and
 * the Swiss rules are on. The commissioner writes that the GDPR can then apply to a Swiss company (note G1); it is the owner's statement and not a
 * finding. Only the rules classed `gdpr-area` follow it: a `mixed-basis` rule keeps the areas it has, and the decisions above stay as they are.
 */
const runsForEuTarget = (rule: { appliesIn?: ReadonlyArray<LegalArea> | undefined; id: string }, context: AreaContext): boolean =>
    effectiveArea(context).euTarget === true && rule.appliesIn === undefined && AREA_DECISIONS[rule.id]?.class === "gdpr-area";

/**
 * A rule that runs for a country's sites on a basis shared with Germany, and that the country's own rule replaces when its rules are on:
 * both read the same capture and find the same host, so running both would report each host twice. The German rule then reports "not
 * applicable" for that country, as the German-only counterparts of the other Austrian consent rules do.
 */
const REPLACED_BY_OWN_RULE: Readonly<Record<string, CountryArea>> = { "consent-third-party-before-click": "at" };

/**
 * Whether a rule is evaluated for a site of `area` when the countries in `areaRules` have their own rules switched on. An
 * area-only rule (`onlyIn`) runs only for a site of its own country whose flag is on; any other rule runs where
 * `ruleAppliesIn` says it does, whatever the flags are (except where the country's own rule replaces it, `REPLACED_BY_OWN_RULE`), and for a
 * Swiss site with `euTarget` also where `runsForEuTarget` says it does.
 */
const ruleRunsIn = (
    rule: { appliesIn?: ReadonlyArray<LegalArea> | undefined; id: string; onlyIn?: ReadonlyArray<CountryArea> | undefined },
    context: AreaContext,
): boolean => {
    const { area, areaRules } = context;

    return rule.onlyIn === undefined
        ? (ruleAppliesIn(rule, area) || runsForEuTarget(rule, context)) && !(REPLACED_BY_OWN_RULE[rule.id] === area && areaRules.includes(area))
        : rule.onlyIn.some((country) => country === area) && areaRules.some((country) => country === area);
};

export type { AreaClass, AreaDecision, AreaGroup, EffectiveArea };
export { AREA_DECISIONS, AREA_GROUPS, effectiveArea, ruleAppliesIn, ruleRunsIn };
