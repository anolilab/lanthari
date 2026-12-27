import type { Basis } from "@/lib/site-check/types";

/**
 * The sources of the exposed-files rules, read on 2026-12-21 (the texts of the German Fassung of the GDPR at EUR-Lex and the consolidated Fedlex files
 * of the DSG, Stand 7. Juli 2025, and the DSV, Stand 1. Dezember 2025). The rules make an observation about what a request reaches and say nothing about
 * whether personal data are in a file: the sources name the duty of security of processing that such an observation touches.
 */

const READ_ON = "2026-12-21";

/** GDPR Art. 32 "Sicherheit der Verarbeitung", paragraphs 1 and 2: the controller and the processor take suitable technical and organisational measures for a level of protection that fits the risk, among them against unauthorised disclosure of or access to personal data. Germany and Austria. */
const DSGVO_32: Basis = {
    kind: "statute",
    readOn: READ_ON,
    reference: "DSGVO Art. 32 Abs. 1 und 2",
    referenceEn: "GDPR Art. 32(1) and (2)",
    url: "https://eur-lex.europa.eu/legal-content/DE/TXT/HTML/?uri=CELEX:32016R0679",
};

/** DSG Art. 8 Abs. 1 and 2 (data security through suitable technical and organisational measures) with DSV Art. 1 to 3 (protection needs, goals, measures). The report of a Swiss site with the Swiss rules on shows it in place of `DSGVO_32`. */
const DSG_8_DSV_1_3: Basis = {
    kind: "statute",
    readOn: READ_ON,
    reference: "DSG Art. 8 Abs. 1 und 2 (SR 235.1, Stand 7. Juli 2025) mit DSV Art. 1 bis 3 (SR 235.11, Stand 1. Dezember 2025)",
    referenceEn:
        "DSG (Federal Act on Data Protection) Art. 8 paras. 1 and 2 (SR 235.1, as of 7 July 2025) with DSV (Data Protection Ordinance) Art. 1 to 3 (SR 235.11, as of 1 December 2025)",
    url: "https://www.fedlex.admin.ch/eli/cc/2022/491/de",
};

/** RFC 9116 "A File Format to Aid in Security Vulnerability Disclosure": the location (section 3) and the fields Contact (2.5.3) and Expires (2.5.5). */
const RFC_9116: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "RFC 9116, Abschnitt 2.5.3 (Contact), 2.5.5 (Expires) und 3 (Ort der Datei)",
    referenceEn: "RFC 9116, sections 2.5.3 (Contact), 2.5.5 (Expires) and 3 (location of the file)",
    url: "https://www.rfc-editor.org/rfc/rfc9116",
};

export { DSG_8_DSV_1_3, DSGVO_32, RFC_9116 };
