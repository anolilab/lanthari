/**
 * What the owner says about the country whose law binds a site: the legal area. It is the owner's statement, like the BFSG scope
 * (`bfsg-scope.ts`), and a domain ending does not decide it: `.at` and `.ch` only suggest an answer for the owner to confirm.
 *
 * A site with no answer is German, so a check made before the setting existed is the check made now. The engine takes the area in
 * its request (`area`, omitted for Germany), and leaves out the rules that do not apply in it (`src/lib/site-check/legal-area.ts`
 * and `rules/area-decisions.ts` at the repository root; `src/lib/site-check/legal-area.test.ts` compares this file with them).
 *
 * Shown to customers only while `LEGAL_AREA_ENABLED=1`: the rule texts of each country are approved first.
 */

export const LEGAL_AREAS = ["at", "ch", "de"] as const;

export type LegalArea = (typeof LEGAL_AREAS)[number];

/** An area with rules of its own country (every area but Germany); `LEGAL_AREA_AT` and `LEGAL_AREA_CH` switch them on, each by itself. */
export type CountryArea = Exclude<LegalArea, "de">;

export const COUNTRY_AREAS: ReadonlyArray<CountryArea> = ["at", "ch"];

export const DEFAULT_LEGAL_AREA: LegalArea = "de";

/** A site's answer; a site that never gave one is German. */
export const areaOf = (site: { legalArea?: LegalArea | undefined }): LegalArea => site.legalArea ?? DEFAULT_LEGAL_AREA;

/** The owner's statement for a Swiss site that it is offered to people in the EU or observes them; a site that never said so has not. */
export const euTargetOf = (site: { euTarget?: boolean | undefined }): boolean => site.euTarget === true;

/**
 * The area a site's host suggests: `.at` suggests Austria, `.ch` Switzerland, anything else Germany. A suggestion for the owner to
 * confirm, never applied by itself.
 */
export const suggestLegalArea = (host: string): LegalArea => {
    const name = host.trim().toLowerCase().replace(/\.$/, "");

    if (name.endsWith(".at")) {
        return "at";
    }

    return name.endsWith(".ch") ? "ch" : DEFAULT_LEGAL_AREA;
};

/** Whether one of the switches (`LEGAL_AREA_ENABLED`, `LEGAL_AREA_AT`, `LEGAL_AREA_CH`) is on: off unless the variable is "1". */
export const isFlagOn = (value: string | undefined): boolean => value === "1";

/** The switches as booleans: whether customers may see and set the area (`enabled`), and whether each country's own rules are on (`rules`). */
export interface LegalAreaFlags {
    enabled: boolean;
    rules: Record<CountryArea, boolean>;
}

/**
 * Whether a site gets the draft of the accessibility information (§ 14 Abs. 1 Nr. 2 BFSG with Anlage 3), which is a duty under German law:
 * while the legal area is on (`enabled`), only a site whose area is Germany. With the area off, every site is German as before.
 */
export const statementDraftApplies = (enabled: boolean, site: { legalArea?: LegalArea | undefined }): boolean => !enabled || areaOf(site) === DEFAULT_LEGAL_AREA;

/**
 * The countries whose own rules a check of a site in `area` asks the engine for: the site's own country when its flag is on, else none.
 * The flag of another country is no part of it, so a site's report does not change when a flag it does not use is switched. `area` is
 * the one the check passes (`undefined` while `LEGAL_AREA_ENABLED` is off or for a German site), and the engine runs a country's rules
 * only for a site of that country.
 */
export const areaRulesFor = (area: LegalArea | undefined, rules: Record<CountryArea, boolean>): CountryArea[] => (area === undefined || area === "de" || !rules[area] ? [] : [area]);

/** What a check of a site asks the engine about the law that binds it. */
export interface ResolvedLegalArea {
    /** The country whose law the owner says binds the site, only while `LEGAL_AREA_ENABLED` is on; missing for a German site and with the switch off, whatever was stored. */
    area?: CountryArea;
    /** The countries whose own rules run: the site's own country when its flag is on, else none. */
    areaRules: CountryArea[];
    /** The statement about the EU, with the Swiss rules only: it changes which rules run for a Swiss site whose rules are on, and means nothing otherwise. */
    euTarget: boolean;
}

/** The one place that turns a site's stored answers and the switches into what a check asks of the engine. */
export const resolveLegalArea = (site: { euTarget?: boolean | undefined; legalArea?: LegalArea | undefined }, flags: LegalAreaFlags): ResolvedLegalArea => {
    const stored = areaOf(site);
    const area = flags.enabled && stored !== DEFAULT_LEGAL_AREA ? stored : undefined;
    const areaRules = areaRulesFor(area, flags.rules);

    return { ...(area === undefined ? {} : { area }), areaRules, euTarget: euTargetOf(site) && areaRules.includes("ch") };
};

/** The country areas a stored list names, in the order of `COUNTRY_AREAS`; anything that is not a list of them is none. */
export const readAreaRules = (value: unknown): CountryArea[] => (Array.isArray(value) ? COUNTRY_AREAS.filter((area) => value.includes(area)) : []);

/** What a stored report says of the area it was made for: the engine writes it into the report. Read as it is, with no condition between the three. */
export const reportArea = (report: Readonly<Record<string, unknown>>): { area?: CountryArea; areaRules: CountryArea[]; euTarget: boolean } => {
    const area = COUNTRY_AREAS.find((country) => country === report["legalArea"]);

    return { ...(area === undefined ? {} : { area }), areaRules: readAreaRules(report["areaRules"]), euTarget: report["euTarget"] === true };
};

/**
 * The rules of one country only (`onlyIn` in the engine), by rule id: a copy, since the service does not load the engine's rules.
 * `src/lib/site-check/rules/austria.test.ts` compares it with the engine's registries, so a new area-only rule that is not listed here fails there.
 */
export const AREA_ONLY_RULES: Readonly<Record<string, CountryArea>> = {
    "consent-added-without-click-at": "at",
    "consent-reject-first-layer-at": "at",
    "consent-storage-before-choice-at": "at",
    "consent-high-risk-question-ch": "ch",
    "consent-information-and-refusal-ch": "ch",
    "consent-third-party-before-choice-at": "at",
    "legal-imprint-address-missing-at": "at",
    "legal-imprint-conditional-ask-at": "at",
    "legal-imprint-email-missing-at": "at",
    "legal-imprint-link-not-found-at": "at",
    "legal-media-disclosure-question-at": "at",
    "legal-privacy-abroad-question-ch": "ch",
    "legal-privacy-controller-missing-ch": "ch",
    "legal-privacy-link-not-found-ch": "ch",
    "legal-privacy-purpose-missing-ch": "ch",
    "legal-privacy-recipients-missing-ch": "ch",
    "legal-privacy-service-not-named-ch": "ch",
    "shop-identity-contact-ch": "ch",
};

/**
 * The area-only rules a check did not run because its country's rules were not on in it (`areaRules` of the report): the engine skips them
 * without a trace, so they have no "not applicable" row, and what they found before is neither fixed nor still open. The findings of these
 * rules close as "no longer applies" (`settleRun`), and come back as new when the country's rules are switched on again.
 */
export const areaRulesSwitchedOff = (areaRules: ReadonlyArray<CountryArea>): Set<string> =>
    new Set(Object.entries(AREA_ONLY_RULES).filter(([, country]) => !areaRules.includes(country)).map(([ruleId]) => ruleId));
