/**
 * The legal area of a site: the country whose law the owner says the site is bound by. It is the owner's statement, like the
 * BFSG scope; a domain ending does not decide it. A site that has none is German, so every report made before the setting
 * existed is the report made now.
 */

type LegalArea = "at" | "ch" | "de";

const LEGAL_AREAS: ReadonlyArray<LegalArea> = ["at", "ch", "de"];

const DEFAULT_LEGAL_AREA: LegalArea = "de";

const isLegalArea = (value: unknown): value is LegalArea => LEGAL_AREAS.includes(value as LegalArea);

/** An area that has rules of its own country: every area but Germany, whose rules every rule without an `onlyIn` already is. */
type CountryArea = Exclude<LegalArea, "de">;

const COUNTRY_AREAS: ReadonlyArray<CountryArea> = ["at", "ch"];

const isCountryArea = (value: unknown): value is CountryArea => COUNTRY_AREAS.includes(value as CountryArea);

/**
 * What decides which rules run for a site, as one value: its legal area, the countries whose own rules are switched on (`onlyIn`), and the owner's
 * statement that a Swiss site is offered to people in the EU or observes them (the GDPR rules then run too). Built once from a request
 * (`areaContext`) and handed on whole, so no layer copies the three values or re-derives what they decide (`effectiveArea`, `rules/area-decisions.ts`).
 */
interface AreaContext {
    area: LegalArea;
    areaRules: ReadonlyArray<CountryArea>;
    euTarget: boolean;
}

/** The context of a site that stated nothing: German, no country rules, no EU statement. A value left out, or `undefined`, is that default. */
const areaContext = ({
    area = DEFAULT_LEGAL_AREA,
    areaRules = [],
    euTarget = false,
}: { area?: LegalArea | undefined; areaRules?: ReadonlyArray<CountryArea> | undefined; euTarget?: boolean | undefined } = {}): AreaContext => {
    return { area, areaRules, euTarget };
};

/** The area as a report names it, in the report's language: "Österreich" in a German text, "Austria" in an English one. */
const AREA_NAMES: Record<LegalArea, { de: string; en: string }> = {
    at: { de: "Österreich", en: "Austria" },
    ch: { de: "Schweiz", en: "Switzerland" },
    de: { de: "Deutschland", en: "Germany" },
};

/**
 * The area a site's address suggests: `.at` suggests Austria, `.ch` Switzerland, anything else Germany. It is a suggestion for
 * the owner to confirm and nothing else. A domain ending does not decide which law binds a business, so nothing applies it:
 * the area of a site is only what the owner set.
 */
const suggestLegalArea = (host: string): LegalArea => {
    const name = host.trim().toLowerCase().replace(/\.$/, "");

    if (name.endsWith(".at")) {
        return "at";
    }

    return name.endsWith(".ch") ? "ch" : DEFAULT_LEGAL_AREA;
};

export type { AreaContext, CountryArea, LegalArea };
export { AREA_NAMES, areaContext, COUNTRY_AREAS, DEFAULT_LEGAL_AREA, isCountryArea, isLegalArea, LEGAL_AREAS, suggestLegalArea };
