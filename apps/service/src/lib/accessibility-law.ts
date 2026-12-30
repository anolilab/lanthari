import type { LegalArea } from "../../lunora/lib/legal-area";

/** The law the accessibility question of a site is about: the BFSG, the BaFG, or none when its own country's rules take the BFSG's place. */
export type AccessibilityLaw = "bafg" | "bfsg" | "none";

/**
 * Which accessibility law a site's settings and report name, from its legal area, whether the area is shown at all (`enabled`) and which
 * countries have rules of their own. An Austrian site names the BaFG; a Swiss site whose own rules are on has no BFSG question (the
 * report does not weigh its accessibility findings by it); every other site, and every site while the area is off, names the BFSG.
 */
export const accessibilityLaw = (area: LegalArea, enabled: boolean, rules: { ch: boolean }): AccessibilityLaw => {
    if (!enabled) {
        return "bfsg";
    }

    if (area === "at") {
        return "bafg";
    }

    return area === "ch" && rules.ch ? "none" : "bfsg";
};
