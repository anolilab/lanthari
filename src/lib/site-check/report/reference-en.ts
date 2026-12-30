/**
 * The English report's form of a citation. A statute or a piece of guidance is cited by its German abbreviation and
 * paragraph (`BGB § 312j Abs. 1`), because that is how the text is found; an English reader gets the same citation with the
 * German words of the locator turned into English (`para.`, `no.`, `and`) and, after it, what the abbreviations stand for.
 * The abbreviation, the paragraph number and the margin number are never changed. A source that has its own English
 * reference (`referenceEn`) does not pass through here.
 */

/** German words of a locator and what they say in English. Longer phrases come first. */
const LOCATOR_WORDS: ReadonlyArray<readonly [RegExp, string]> = [
    [/Tenor Nr\./g, "operative part no."],
    [/Urteil vom/g, "judgment of"],
    [/\(Stand ([^)]+)\)/g, "(as of $1)"],
    [/\bVersion\b/g, "version"],
    [/Verordnung \(EU\)/g, "Regulation (EU)"],
    [/\bAbs\./g, "para."],
    [/\bNr\./g, "no."],
    [/\bRz\./g, "margin no."],
    [/\bSatz\b/g, "sentence"],
    [/\bBuchstabe\b/g, "point"],
    [/\bAnlage\b/g, "Annex"],
    [/ und /g, " and "],
    [/ bis /g, " to "],
    [/ mit /g, " with "],
    [/ersetzt das/g, "replaces the"],
];

/** What an abbreviation or a German title stands for, in the order a reference is likely to mention them. */
const GLOSSES: ReadonlyArray<readonly [RegExp, string]> = [
    [/\bBFSGV\b/, "Ordinance to the Accessibility Strengthening Act"],
    [/\bBFSG\b/, "Accessibility Strengthening Act"],
    [/\bTDDDG\b/, "Telecommunications Digital Services Data Protection Act"],
    [/\bEGBGB\b/, "Introductory Act to the Civil Code"],
    [/\bBGB\b/, "German Civil Code"],
    [/\bDDG\b/, "German Digital Services Act"],
    [/\bDSGVO\b/, "General Data Protection Regulation"],
    [/\bPAngV\b/, "Price Indication Ordinance"],
    [/\bVSBG\b/, "Consumer Dispute Resolution Act"],
    [/\bBGBl\./, "Federal Law Gazette"],
    [/\bEuGH\b/, "Court of Justice of the European Union"],
    [/\bDSK\b/, "German Data Protection Conference"],
    [/Orientierungshilfe Digitale Dienste/, "guidance on digital services"],
    [/Orientierungshilfe Telemedien/, "guidance on telemedia"],
];

const englishReference = (reference: string): string => {
    let words = reference;

    for (const [pattern, replacement] of LOCATOR_WORDS) {
        // The replacements are fixed texts of this module, with `$1` for a group where one is captured.
        // eslint-disable-next-line unicorn/no-unsafe-string-replacement -- not a visitor's text
        words = words.replace(pattern, replacement);
    }
    const glosses = GLOSSES.filter(([pattern]) => pattern.test(reference)).map(([, gloss]) => gloss);

    return glosses.length === 0 ? words : `${words} (${glosses.join("; ")})`;
};

export default englishReference;
