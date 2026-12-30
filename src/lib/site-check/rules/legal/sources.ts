import type { Basis, Locale } from "@/lib/site-check/types";

/**
 * The sources the legal rules rest on. Each one was read for the research notes on the date in `readOn`; the paragraph
 * numbers and the quotes are in `notes/law-sources/` of the plans repository. A paragraph that was not read is not cited.
 */

const READ_ON = "2026-11-27";

const ddg5 = (reference: string): Basis => {
    return { kind: "statute", readOn: READ_ON, reference: `DDG § 5 Abs. 1${reference}`, url: "https://www.gesetze-im-internet.de/ddg/__5.html" };
};

const DDG_6: Basis = { kind: "statute", readOn: READ_ON, reference: "DDG § 6 Abs. 1 Nr. 1 und 4", url: "https://www.gesetze-im-internet.de/ddg/__6.html" };

const VSBG_36: Basis = { kind: "statute", readOn: READ_ON, reference: "VSBG § 36 Abs. 1 bis 3", url: "https://www.gesetze-im-internet.de/vsbg/__36.html" };

const ODR_CLOSED: Basis[] = [
    {
        kind: "statute",
        readOn: READ_ON,
        reference: "Verordnung (EU) 2024/3228 Art. 1 und Art. 2 Abs. 1",
        url: "https://publications.europa.eu/resource/celex/32024R3228",
    },
    {
        kind: "note",
        readOn: READ_ON,
        reference: "Europäische Kommission, Hinweis zur Einstellung der Plattform",
        referenceEn: "European Commission, notice on the closure of the platform",
        url: "https://consumer-redress.ec.europa.eu/site-relocation_en",
    },
];

const TMG_REPEALED: Basis = {
    kind: "statute",
    readOn: READ_ON,
    reference: "BGBl. 2024 I Nr. 149 Art. 37 (DDG ersetzt das TMG)",
    url: "https://www.recht.bund.de/bgbl/1/2024/149/regelungstext.pdf",
};

const TTDSG_RENAMED: Basis = {
    kind: "statute",
    readOn: "2026-12-27",
    reference: "BGBl. 2024 I Nr. 149 Art. 8 Nr. 1 (das TTDSG heißt TDDDG)",
    url: "https://www.gesetze-im-internet.de/ttdsg/BJNR198210021.html",
};

const DSGVO_URL = "https://publications.europa.eu/resource/celex/02016R0679-20160504";

/** The day the sources of the outdated law names below were read (CELEX, 5. MAEStV). */
const OUTDATED_READ_ON = "2026-12-28";

/** DSGVO Art. 45 Abs. 1, the basis of an adequacy decision for a third country. */
const DSGVO_45: Basis = { kind: "statute", readOn: OUTDATED_READ_ON, reference: "DSGVO Art. 45 Abs. 1", url: DSGVO_URL };

/** Commission Implementing Decision (EU) 2016/1250 on the EU-US Privacy Shield, annulled on 16 July 2020. */
const PRIVACY_SHIELD_DECISION: Basis = {
    kind: "statute",
    readOn: OUTDATED_READ_ON,
    reference: "Durchführungsbeschluss (EU) 2016/1250 (EU-US Privacy Shield, für ungültig erklärt)",
    referenceEn: "Implementing Decision (EU) 2016/1250 (EU-US Privacy Shield, annulled)",
    url: "https://publications.europa.eu/resource/celex/32016D1250",
};

/** CJEU judgment of 16 July 2020, C-311/18 (Schrems II), which annulled Implementing Decision (EU) 2016/1250. */
const PRIVACY_SHIELD_ANNULLED: Basis = {
    kind: "guidance",
    readOn: OUTDATED_READ_ON,
    reference: "EuGH C-311/18 (Schrems II), Urteil vom 16. Juli 2020",
    referenceEn: "CJEU C-311/18 (Schrems II), judgment of 16 July 2020",
    url: "https://publications.europa.eu/resource/celex/62018CJ0311",
};

/** Commission Implementing Decision (EU) 2023/1795 on the EU-US Data Privacy Framework, the successor decision. */
const DPF_DECISION: Basis = {
    kind: "statute",
    readOn: OUTDATED_READ_ON,
    reference: "Durchführungsbeschluss (EU) 2023/1795 (EU-US Data Privacy Framework)",
    referenceEn: "Implementing Decision (EU) 2023/1795 (EU-US Data Privacy Framework)",
    url: "https://publications.europa.eu/resource/celex/32023D1795",
};

/** MStV § 18 Abs. 2 in the version of the 5. MAEStV, which replaced the TMG with the DDG. */
const MSTV_18_2: Basis = {
    kind: "statute",
    readOn: OUTDATED_READ_ON,
    reference: "MStV § 18 Abs. 2 (Fassung des 5. MAEStV)",
    referenceEn: "MStV (Media State Treaty) § 18 para. 2 (as amended by the 5. MAEStV)",
    url: "https://rundfunkkommission.rlp.de/fileadmin/rundfunkkommission/Dokumente/Staatsvertraege_und_andere_Dokumente/5._MAEStV_final.pdf",
};

/** Art. 2 of the Staatsvertrag zur Modernisierung der Medienordnung in Deutschland repealed the RStV with effect from 7 November 2020. */
const RSTV_REPEALED: Basis = {
    kind: "note",
    readOn: OUTDATED_READ_ON,
    reference: "Staatsvertrag zur Modernisierung der Medienordnung in Deutschland Art. 2 (RStV aufgehoben, in Kraft seit 7. November 2020)",
    referenceEn: "Interstate treaty on the modernisation of the media order in Germany Art. 2 (RStV repealed, in force since 7 November 2020)",
    url: "https://de.wikipedia.org/wiki/Medienstaatsvertrag",
};

/** The leaflet of the Federal Central Tax Office: Germany, `DE`, "neun, nur Ziffern". */
const VAT_ID_FORMAT: Basis = {
    kind: "guidance",
    readOn: "2026-12-30",
    reference: "Bundeszentralamt für Steuern, Aufbau der Umsatzsteuer-Identifikationsnummer in den EU-Mitgliedstaaten",
    referenceEn: "Federal Central Tax Office, structure of the VAT identification number in the EU member states (in German)",
    url: "https://www.bzst.de/SharedDocs/Downloads/DE/Merkblaetter/ust_idnr_aufbau.pdf?__blob=publicationFile",
};

/** Art. 5 ElGVG repealed the TDG on the day the Neunter Rundfunkänderungsstaatsvertrag took effect, 1 March 2007. */
const TDG_REPEALED: Basis = {
    kind: "statute",
    readOn: "2026-12-30",
    reference: "ElGVG Art. 5 (TDG aufgehoben, BGBl. 2007 I S. 179)",
    referenceEn: "ElGVG Art. 5 (TDG repealed, BGBl. 2007 I p. 179)",
    url: "https://www.buzer.de/gesetz/7617/a149132.htm",
};

/** Art. 2 of the treaty repealed the MDStV, Art. 9 Abs. 2 set 1 March 2007 as the day. Read in the copy of the Landtag of Baden-Württemberg. */
const MDSTV_REPEALED: Basis = {
    kind: "note",
    readOn: "2026-12-30",
    reference: "Neunter Rundfunkänderungsstaatsvertrag Art. 2 (MDStV aufgehoben, in Kraft seit 1. März 2007)",
    referenceEn: "Ninth amending interstate broadcasting treaty Art. 2 (MDStV repealed, in force since 1 March 2007)",
    url: "https://www.landtag-bw.de/resource/blob/40424/a745e9ed25913c5bb4b9dfa9120b3133/14_0558_D.pdf",
};

const art13 = (reference: string): Basis => {
    return { kind: "statute", readOn: READ_ON, reference: `DSGVO Art. 13 Abs. ${reference}`, url: DSGVO_URL };
};

/**
 * Regulation (EU) 2024/1689 (AI Regulation), read on 2026-12-05 from the Publications Office's copy. Art. 113 applies it
 * from 2 August 2026 and makes no exception for Art. 50. Regulation (EU) 2026/1744 amends Art. 50 only in paragraph 7 and adds a
 * period until 2 December 2026 for paragraph 2 (new Art. 111 para. 4), so paragraph 1 applies since 2 August 2026.
 */
const aiAct = (reference: string): Basis => {
    return {
        kind: "statute",
        readOn: "2026-12-05",
        reference: `Verordnung (EU) 2024/1689 ${reference}`,
        url: "https://eur-lex.europa.eu/eli/reg/2024/1689/oj",
    };
};

/** DSGVO Art. 7 Abs. 1 (proof of consent), read on 2026-12-20 from the Publications Office's copy of the German text. */
const ART_7_ABS_1: Basis = { kind: "statute", readOn: "2026-12-20", reference: "DSGVO Art. 7 Abs. 1", url: DSGVO_URL };

/** Art. 13 Abs. 1 says the information is given "zum Zeitpunkt der Erhebung" of the data and names no place on the page, so where a note counts as "at the form" is a convention. */
const FORM_NOTICE_PLACE: Basis = {
    kind: "convention",
    reference: "Ein Hinweis beim Formular ist üblich, die Vorschrift nennt keinen Ort auf der Seite",
    referenceEn: "A note at the form is customary, the provision names no place on the page",
};

/** The law names no way to confirm a sign-up. Double opt-in (a confirmation by e-mail) is a way to keep proof, not a term of the Regulation. */
const DOUBLE_OPT_IN_CONVENTION: Basis = {
    kind: "convention",
    reference: "Das Double-Opt-in-Verfahren ist üblich, die Verordnung nennt es nicht",
    referenceEn: "The double opt-in procedure is customary, the Regulation does not name it",
};

const ART_12: Basis = { kind: "statute", readOn: READ_ON, reference: "DSGVO Art. 12 Abs. 1", url: DSGVO_URL };

const DSK_POLICY_MATCHES_BANNER: Basis = {
    kind: "guidance",
    readOn: READ_ON,
    reference: "DSK, Orientierungshilfe Digitale Dienste, Rz. 40",
    url: "https://www.datenschutzkonferenz-online.de/media/oh/OH_Digitale_Dienste.pdf",
};

/** The statute gives no number of clicks. Two is a rule of thumb for how far a legal page may sit from any page. */
const TWO_CLICKS: Basis = {
    kind: "convention",
    reference: "Zwei Klicks als Richtwert, das Gesetz nennt keine Zahl",
    referenceEn: "Two clicks as a guide, the law names no number",
};

const IMPRINT_LABEL: Basis = {
    kind: "convention",
    reference: "Die Bezeichnung Impressum ist üblich, das Gesetz schreibt sie nicht vor",
    referenceEn: "The label Impressum is customary, the law does not prescribe it",
};

const HOST_TABLE: Basis = {
    kind: "convention",
    reference: "Tabelle bekannter Dienste, jeder Eintrag mit der Dokumentation des Anbieters als Quelle",
    referenceEn: "Table of known services, each entry with the provider's documentation as its source",
};

/**
 * The Austrian sources of plan 032, read on 2026-12-11 from RIS (the Austrian legal information system); the notes with the full
 * quotes are in `notes/law-sources/at-ch-2026-12-11.md` of the plans repository. A rule text cites only a section quoted here, and the
 * quotes below are verbatim, so a test can hold the rule texts against them. Where the Act does not say something, the text says so.
 */
const AT_READ_ON = "2026-12-11";

const RIS = "https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen";

/** TKG 2021 § 165 Abs. 3, verbatim. The text names neither cookies nor terminal equipment. */
const TKG_165_3 = {
    consent:
        "Eine Ermittlung dieser Daten ist nur zulässig, wenn der Nutzer oder Benutzer seine Einwilligung dazu aktiv und auf Grundlage von klaren und umfassenden Informationen erteilt hat.",
    exception:
        "Dies steht einer technischen Speicherung oder dem Zugang nicht entgegen, wenn der alleinige Zweck die Durchführung der Übertragung einer Nachricht über ein Kommunikationsnetz ist oder, wenn dies unbedingt erforderlich ist, damit der Anbieter eines Dienstes der Informationsgesellschaft, der vom Nutzer oder Benutzer ausdrücklich gewünscht wurde, diesen Dienst zur Verfügung stellen kann.",
} as const;

const tkg165: Basis = {
    kind: "statute",
    readOn: AT_READ_ON,
    reference: "TKG 2021 § 165 Abs. 3",
    referenceEn: "TKG 2021 (Telecommunications Act 2021) § 165 para. 3",
    url: `${RIS}&Gesetzesnummer=20011678&Paragraf=165`,
};

/**
 * The sentence every Austrian consent rule carries: § 165 Abs. 3 does not name cookies, and that it covers them is read from the wording and
 * from the authority's decision, which lists the paragraph among its norms. It supports the reading and does not prove it.
 */
const TKG_INFERENCE_SENTENCE: Record<Locale, string> = {
    de: "Dass § 165 Abs. 3 TKG 2021 für Cookies gilt, ist aus dem Wortlaut und aus einer Entscheidung der Datenschutzbehörde gelesen und steht nicht im Gesetz.",
    en: "That § 165 para. 3 TKG 2021 covers cookies is read from its wording and from a decision of the data protection authority and is not stated in the Act.",
};

/** The data protection authority's decision of 2023-09-19, order 4 b, verbatim as far as it is quoted here. */
const DSB_ORDER_4B =
    "... auf der ersten Ebene des Cookie-Banners neben der Option „Akzeptieren“ („Accept“) eine optisch gleichwertige Option vorhanden ist, um den Cookie-Banner ohne Abgabe einer Einwilligung zu schließen (etwa „Ablehnen“ oder „Schließen des Cookie-Banners ohne Einwilligung“);";

const DSB_URL = "https://www.ris.bka.gv.at/Dokument.wxe?Abfrage=Dsk&Dokumentnummer=DSBT_20230919_2023_0_632_875_00";

/** The decision as the source of one rule: its listing of the norms it applied (supports the reading of § 165 Abs. 3) or its order 4 b (the banner's first level). */
const dsbDecision = (part: "norms" | "order-4b"): Basis => {
    return {
        kind: "guidance",
        readOn: AT_READ_ON,
        reference:
            part === "norms"
                ? "Datenschutzbehörde, Entscheidung vom 19.09.2023, GZ 2023-0.632.875, genannte Normen"
                : "Datenschutzbehörde, Entscheidung vom 19.09.2023, GZ 2023-0.632.875, Spruchpunkt 4 b (eine Entscheidung, keine gefestigte Praxis)",
        referenceEn:
            part === "norms"
                ? "Data protection authority, decision of 19 September 2023, GZ 2023-0.632.875, norms listed"
                : "Data protection authority, decision of 19 September 2023, GZ 2023-0.632.875, order 4 b (one decision, not settled practice)",
        url: DSB_URL,
    };
};

/** ECG § 5 Abs. 1, verbatim, by item. The introduction: "Ein Diensteanbieter hat den Nutzern ständig zumindest folgende Informationen leicht und unmittelbar zugänglich zur Verfügung zu stellen:". */
const ECG_5_1 = {
    1: "seinen Namen oder seine Firma;",
    2: "die geografische Anschrift, unter der er niedergelassen ist;",
    3: "Angaben, auf Grund deren die Nutzer mit ihm rasch und unmittelbar in Verbindung treten können, einschließlich seiner elektronischen Postadresse;",
    4: "sofern vorhanden, die Firmenbuchnummer und das Firmenbuchgericht;",
    5: "soweit die Tätigkeit einer behördlichen Aufsicht unterliegt, die für ihn zuständige Aufsichtsbehörde;",
    6: "bei einem Diensteanbieter, der gewerbe- oder berufsrechtlichen Vorschriften unterliegt, die Kammer, den Berufsverband oder eine ähnliche Einrichtung, der er angehört, die Berufsbezeichnung und den Mitgliedstaat, in dem diese verliehen worden ist, sowie einen Hinweis auf die anwendbaren gewerbe- oder berufsrechtlichen Vorschriften und den Zugang zu diesen;",
    7: "sofern vorhanden, die Umsatzsteuer-Identifikationsnummer.",
} as const;

const ecg5 = (reference: string): Basis => {
    return {
        kind: "statute",
        readOn: AT_READ_ON,
        reference: `ECG § 5 Abs. 1${reference}`,
        referenceEn: `ECG (E-Commerce Act) § 5 para. 1${reference.replace("Z ", reference.includes(" bis ") ? "items " : "item ").replace(" bis ", " to ")}`,
        url: `${RIS}&Gesetzesnummer=20001703&Paragraf=5`,
    };
};

/** MedienG § 25 Abs. 1 and 5, verbatim as far as quoted. Whether a site falls under Abs. 5 depends on its content, which no rule can decide. */
const MEDIENG_25 = {
    abs1: "Der Medieninhaber jedes periodischen Mediums hat die in den Abs. 2 bis 4 bezeichneten Angaben zu veröffentlichen. ... Auf einer Website sind diese Angaben ständig leicht und unmittelbar auffindbar zur Verfügung zu stellen.",
    abs5: "... sind nur der Name oder die Firma, gegebenenfalls der Unternehmensgegenstand, sowie der Wohnort oder der Sitz des Medieninhabers anzugeben.",
} as const;

const medienG25: Basis = {
    kind: "statute",
    readOn: AT_READ_ON,
    reference: "MedienG § 25 Abs. 1 und 5",
    referenceEn: "MedienG (Media Act) § 25 paras. 1 and 5",
    url: `${RIS}&Gesetzesnummer=10000719&Paragraf=25`,
};

/** BaFG Anlage 1, 3. Abschnitt lit. c, verbatim, read on 2026-12-13. The Anlage names no technical standard (no WCAG, no EN 301 549). */
const BAFG_ANLAGE_1_LIT_C =
    "müssen Websites einschließlich der zugehörigen Online-Anwendungen und auf Mobilgeräten angebotenen Dienstleistungen, einschließlich mobiler Apps, auf kohärente und angemessene Weise wahrnehmbar, bedienbar, verständlich und robust gestaltet werden;";

/**
 * The Swiss sources of plan 032, read on 2026-12-11 on fedlex.admin.ch and edoeb.admin.ch (the Federal Data Protection and Information
 * Commissioner, EDÖB). The quotes are verbatim, so a test can hold the rule texts against them. A rule text cites only a section quoted
 * here. The statutes are dated by the version read: FMG as of 1 June 2026, DSG as of 7 July 2025, UWG as of 1 January 2025, BehiG as of
 * 1 July 2020.
 */
const CH_READ_ON = "2026-12-11";

const FEDLEX = "https://www.fedlex.admin.ch/eli/cc";

/**
 * FMG Art. 45c "Daten auf fremden Geräten" (SR 784.10), verbatim. The text names no cookies and asks for no prior consent: it asks that users
 * be informed about the processing and its purpose and be told that they can refuse it.
 */
const FMG_45C =
    "Das Bearbeiten von Daten auf fremden Geräten durch fernmeldetechnische Übertragung ist nur erlaubt: a. für die Fernmeldedienste und ihre Abrechnung; oder b. wenn die Benutzerinnen und Benutzer über die Bearbeitung und ihren Zweck informiert und darauf hingewiesen werden, dass sie die Bearbeitung ablehnen können.";

const fmg45c: Basis = {
    kind: "statute",
    readOn: CH_READ_ON,
    reference: "FMG Art. 45c (SR 784.10, Stand 1. Juni 2026)",
    referenceEn: "FMG (Telecommunications Act) Art. 45c (SR 784.10, as of 1 June 2026)",
    url: `${FEDLEX}/1997/2187_2187_2187/de`,
};

/** The commissioner's leaflet on cookies, dated 31.03.2026, verbatim as far as quoted. It is the commissioner's reading of the Act, not the Act. */
const EDOEB_COOKIE_LEAFLET = {
    comparison:
        "Während das europäische Recht eine vorgängige, ausdrückliche Zustimmung zur Verwendung von Cookies verlangt (ausser bei notwendigen Cookies), legt das Schweizer Recht den Schwerpunkt auf eine transparente Information der Nutzerinnen und Nutzer und ihr Widerspruchsrecht.",
    explicit:
        "Hingegen ist eine vorgängige, ausdrückliche Zustimmung erforderlich, wenn die Datenbearbeitung als «unerwartet» oder als «mit hohem Risiko» eingestuft werden kann oder besonders schützenswerte Personendaten betrifft.",
    optOut: "Grundsätzlich müssen die Nutzerinnen und Nutzer also über die Verwendung nicht notwendiger Cookies und deren Zweck informiert werden und die Möglichkeit haben, der Verwendung nicht zuzustimmen (Opt-out) ‒ prinzipiell vor der Aktivierung der Cookies.",
} as const;

const edoebCookieLeaflet: Basis = {
    kind: "guidance",
    readOn: CH_READ_ON,
    reference:
        "EDÖB, Merkblatt „Verwendung von Cookies und ähnlichen Technologien im Zusammenhang mit Online-Tracking“ vom 31.03.2026, die Auslegung des Beauftragten und nicht das Gesetz",
    referenceEn:
        "Federal Data Protection and Information Commissioner, leaflet on the use of cookies and similar technologies in connection with online tracking, 31 March 2026, the commissioner's reading and not the Act",
    url: "https://www.edoeb.admin.ch/dam/de/sd-web/ByXs53ExpIEy/20260327%20Merkblatt%20Cookies_DE.pdf",
};

/** The commissioner's guidance (Leitfaden of 22 Jan 2025 with the addition of 6 Oct 2025), section 3.10.5, verbatim. It reads Art. 6 para. 7 DSG, which is not quoted here. */
const EDOEB_GUIDANCE_3_10_5 =
    "Zur Rechtfertigung von Bearbeitungen mit hoher Eingriffsintensität und des damit einhergehenden Einsatzes von Cookies muss der Verantwortliche von den Betroffenen eine ausdrückliche Einwilligung i.S.v. Art. 6 Abs. 7 DSG einholen.";

const edoebGuidance: Basis = {
    kind: "guidance",
    readOn: CH_READ_ON,
    reference: "EDÖB, Leitfaden vom 22.01.2025 mit Ergänzung vom 06.10.2025, Ziff. 3.10.5, die Auslegung des Beauftragten",
    referenceEn:
        "Federal Data Protection and Information Commissioner, guidance of 22 January 2025 with the addition of 6 October 2025, section 3.10.5, the commissioner's reading",
};

/** DSG Art. 19 "Informationspflicht bei der Beschaffung von Personendaten" (SR 235.1), verbatim as far as quoted. */
const DSG_19 = {
    abs1: "Der Verantwortliche informiert die betroffene Person angemessen über die Beschaffung von Personendaten; diese Informationspflicht gilt auch, wenn die Daten nicht bei der betroffenen Person beschafft werden.",
    abs2: "... er teilt ihr mindestens mit: a. die Identität und die Kontaktdaten des Verantwortlichen; b. den Bearbeitungszweck; c. gegebenenfalls die Empfängerinnen und Empfänger oder die Kategorien von Empfängerinnen und Empfängern, denen Personendaten bekanntgegeben werden.",
    abs4: "Werden die Personendaten ins Ausland bekanntgegeben, so teilt er der betroffenen Person auch den Staat oder das internationale Organ und gegebenenfalls die Garantien nach Artikel 16 Absatz 2 oder die Anwendung einer Ausnahme nach Artikel 17 mit.",
    commissioner: "Die Datenschutzerklärung konkretisiert die Informationspflichten der Verantwortlichen nach Art. 19 DSG.",
} as const;

/** DSG Art. 19 with the paragraph and letter a rule rests on, for example `dsg19("Abs. 2 Bst. a")`. */
const dsg19 = (part: "Abs. 1" | "Abs. 2 Bst. a" | "Abs. 2 Bst. b" | "Abs. 2 Bst. c" | "Abs. 4"): Basis => {
    return {
        kind: "statute",
        readOn: CH_READ_ON,
        reference: `DSG Art. 19 ${part} (SR 235.1, Stand 7. Juli 2025)`,
        referenceEn: `DSG (Federal Act on Data Protection) Art. 19 ${part.replace("Abs.", "para.").replace("Bst.", "let.")} (SR 235.1, as of 7 July 2025)`,
        url: `${FEDLEX}/2022/491/de`,
    };
};

/** UWG Art. 3 Abs. 1 lit. s Z 1 (SR 241), verbatim. Z 2 to 4 are not built. */
const UWG_3_S_1 =
    "Unlauter handelt insbesondere, wer: ... s. Waren, Werke oder Leistungen im elektronischen Geschäftsverkehr anbietet und es dabei unterlässt: 1. klare und vollständige Angaben über seine Identität und seine Kontaktadresse einschliesslich derjenigen der elektronischen Post zu machen, ...";

const uwg3s1: Basis = {
    kind: "statute",
    readOn: CH_READ_ON,
    reference: "UWG Art. 3 Abs. 1 Bst. s Z 1 (SR 241, Stand 1. Januar 2025)",
    referenceEn: "UWG (Federal Act against Unfair Competition) Art. 3 para. 1 let. s item 1 (SR 241, as of 1 January 2025)",
    url: `${FEDLEX}/1988/223_223_223/de`,
};

/** BehiG Art. 6 (SR 151.3), verbatim. The text read names no technical web standard. */
const BEHIG_6 = "Private, die Dienstleistungen öffentlich anbieten, dürfen Behinderte nicht auf Grund ihrer Behinderung diskriminieren.";

const behig6: Basis = {
    kind: "statute",
    readOn: CH_READ_ON,
    reference: "BehiG Art. 6, der Artikel nennt keine technische Norm (SR 151.3, Stand 1. Juli 2020)",
    referenceEn: "BehiG (Disability Discrimination Act) Art. 6, the Article names no technical standard (SR 151.3, as of 1 July 2020)",
    url: `${FEDLEX}/2003/667/de`,
};

/** What the commissioner says about whether the GDPR binds a Swiss site, verbatim (FAQ). */
const EDOEB_GDPR_FAQ = {
    applies:
        "Die DSGVO gilt nicht unmittelbar in der Schweiz. Sie könnte aber ... auch für Schweizer Unternehmen gelten, wenn diese Daten von in der EU ansässigen Personen bearbeiten, um Waren oder Dienstleistungen in der EU anzubieten, oder wenn die Daten dazu dienen, das Verhalten der Personen zu beobachten, z.B. die Analyse der Daten von Website Besuchern ... aus der EU.",
    primarily: "Schweizer Unternehmen unterliegen in erster Linie Schweizer Recht und sollen deshalb das DSG einhalten.",
} as const;

/** The sentence that says the consent-style observations of a Swiss report are about information and the right to refuse, and where the commissioner expects more. */
const CH_NOT_PRIOR_CONSENT: Record<Locale, string> = {
    de: "Die Beobachtung betrifft die Information und das Ablehnen, nicht eine vorgängige Zustimmung. Art. 45c FMG verlangt nach seinem Wortlaut keine vorgängige Zustimmung.",
    en: "The observation is about information and the right to refuse, not prior consent. By its wording, Art. 45c FMG does not require prior consent.",
};

/** The day the sources of the review rule below were read (raw texts: gesetze-im-internet.de, RIS, fedlex). */
const SAFETY_REVIEWS_READ_ON = "2026-12-20";

/**
 * UWG § 5b Abs. 3 (Germany), verbatim: "Macht ein Unternehmer Bewertungen zugänglich, die Verbraucher im Hinblick auf Waren oder Dienstleistungen
 * vorgenommen haben, so gelten als wesentlich Informationen darüber, ob und wie der Unternehmer sicherstellt, dass die veröffentlichten Bewertungen von
 * solchen Verbrauchern stammen, die die Waren oder Dienstleistungen tatsächlich genutzt oder erworben haben."
 */
const uwg5b3: Basis = {
    kind: "statute",
    readOn: SAFETY_REVIEWS_READ_ON,
    reference: "UWG § 5b Abs. 3",
    referenceEn: "UWG (Act against Unfair Competition, Germany) § 5b para. 3",
    url: "https://www.gesetze-im-internet.de/uwg_2004/__5b.html",
};

/**
 * UWG § 2 Abs. 6b (Austria), verbatim: "Wenn ein Unternehmer Verbraucherbewertungen von Produkten zugänglich macht, gelten Informationen darüber, ob und
 * wie der Unternehmer sicherstellt, dass die veröffentlichten Bewertungen von Verbrauchern stammen, die die Produkte tatsächlich verwendet oder erworben
 * haben, als wesentlich im Sinne des Abs. 4."
 */
const uwg2At6b: Basis = {
    kind: "statute",
    readOn: SAFETY_REVIEWS_READ_ON,
    reference: "UWG (Österreich) § 2 Abs. 6b",
    referenceEn: "UWG (Act against Unfair Competition, Austria) § 2 para. 6b",
    url: `${RIS}&Gesetzesnummer=10002665&Paragraf=2`,
};

/** The day the sources of the two questions about advertising claims were read (raw texts: gesetze-im-internet.de, RIS, fedlex). */
const CLAIMS_READ_ON = "2026-12-24";

/**
 * UWG Anhang (zu § 3 Abs. 3) Nr. 4a and 4c (Germany), "Folgende geschäftliche Handlungen sind gegenüber Verbrauchern stets unzulässig", verbatim: "4a.
 * nicht nachweisbare allgemeine Umweltaussage das Treffen einer allgemeinen Umweltaussage, wenn der Unternehmer keine ihr zugrunde liegende anerkannte
 * hervorragende Umweltleistung nachweisen kann"; "4c. ... das Treffen einer Aussage, die sich auf die Kompensation von Treibhausgasemissionen gründet und
 * nach der ein Produkt hinsichtlich der Treibhausgasemissionen neutrale, verringerte oder positive Auswirkungen auf die Umwelt hat". § 2 Abs. 2 Nr. 1
 * takes a claim out of 4a when its specification is given clearly and prominently on the same medium. Added by the Act of 22 October 2026 (BGBl. 2026 I
 * Nr. 322); for goods placed on the market before 27 September 2026 the Act asks for a weighing of interests before the rules are enforced.
 */
const uwgAnhangClaims: Basis = {
    kind: "statute",
    readOn: CLAIMS_READ_ON,
    reference: "UWG Anhang (zu § 3 Abs. 3) Nr. 4a und 4c",
    referenceEn: "UWG (Act against Unfair Competition, Germany) Annex (to § 3 para. 3) nos. 4a and 4c",
    url: "https://www.gesetze-im-internet.de/uwg_2004/anhang.html",
};

/**
 * UWG Anhang Z 4a and 4c (Austria), verbatim: "Treffen einer allgemeinen Umweltaussage gegenüber Verbrauchern, wobei der Unternehmer die anerkannte
 * hervorragende Umweltleistung, auf die sich die Aussage bezieht, nicht nachweisen kann."; "Treffen einer Aussage gegenüber Verbrauchern, dass ein Produkt
 * hinsichtlich der Treibhausgasemissionen neutrale, verringerte oder positive Auswirkungen auf die Umwelt hat, obwohl sich die Aussage auf der
 * Kompensation von Treibhausgasemissionen begründet." In force since 27 September 2026 (§ 44 Abs. 16, BGBl. I Nr. 58/2026), which limits civil claims about goods for three
 * years to those placed on the market after that day.
 */
const uwgAnhangClaimsAt: Basis = {
    kind: "statute",
    readOn: CLAIMS_READ_ON,
    reference: "UWG (Österreich) Anhang Z 4a und 4c",
    referenceEn: "UWG (Act against Unfair Competition, Austria) Annex items 4a and 4c",
    url: `${RIS}&Gesetzesnummer=10002665&Anlage=1`,
};

/** UWG § 5 Abs. 2 (Germany), verbatim as far as quoted: "Eine geschäftliche Handlung ist irreführend, wenn sie unwahre Angaben enthält oder sonstige zur Täuschung geeignete Angaben über folgende Umstände enthält: ... 3. die Person, Eigenschaften oder Rechte des Unternehmers wie ... Status, ... Auszeichnungen oder Ehrungen, ..." */
const uwg5: Basis = {
    kind: "statute",
    readOn: CLAIMS_READ_ON,
    reference: "UWG § 5 Abs. 1 und 2",
    referenceEn: "UWG (Act against Unfair Competition, Germany) § 5 para. 1 and 2",
    url: "https://www.gesetze-im-internet.de/uwg_2004/__5.html",
};

/** UWG § 2 Abs. 1 (Austria), verbatim as far as quoted: "Eine Geschäftspraktik gilt als irreführend, wenn sie unrichtige Angaben (§ 39) enthält oder sonst geeignet ist, einen Marktteilnehmer in Bezug auf das Produkt über einen oder mehrere der folgenden Punkte derart zu täuschen, dass dieser dazu veranlasst wird, eine geschäftliche Entscheidung zu treffen, die er andernfalls nicht getroffen hätte: ... 6. die Person, die Eigenschaften oder die Rechte des Unternehmers ..., wie ... sein Status, ..." */
const uwg2At1: Basis = {
    kind: "statute",
    readOn: CLAIMS_READ_ON,
    reference: "UWG (Österreich) § 2 Abs. 1",
    referenceEn: "UWG (Act against Unfair Competition, Austria) § 2 para. 1",
    url: `${RIS}&Gesetzesnummer=10002665&Paragraf=2`,
};

export {
    uwg2At1,
    uwg5,
    uwgAnhangClaims,
    uwgAnhangClaimsAt,
    aiAct,
    ART_12,
    ART_7_ABS_1,
    uwg2At6b,
    uwg5b3,
    BAFG_ANLAGE_1_LIT_C,
    art13,
    BEHIG_6,
    behig6,
    CH_NOT_PRIOR_CONSENT,
    DDG_6,
    ddg5,
    DOUBLE_OPT_IN_CONVENTION,
    dsg19,
    DSG_19,
    DSB_ORDER_4B,
    dsbDecision,
    DSK_POLICY_MATCHES_BANNER,
    DPF_DECISION,
    DSGVO_45,
    ecg5,
    ECG_5_1,
    EDOEB_COOKIE_LEAFLET,
    EDOEB_GDPR_FAQ,
    EDOEB_GUIDANCE_3_10_5,
    edoebCookieLeaflet,
    edoebGuidance,
    FMG_45C,
    fmg45c,
    FORM_NOTICE_PLACE,
    HOST_TABLE,
    IMPRINT_LABEL,
    MDSTV_REPEALED,
    medienG25,
    MEDIENG_25,
    MSTV_18_2,
    ODR_CLOSED,
    PRIVACY_SHIELD_ANNULLED,
    PRIVACY_SHIELD_DECISION,
    RSTV_REPEALED,
    TDG_REPEALED,
    tkg165,
    TKG_165_3,
    TKG_INFERENCE_SENTENCE,
    TMG_REPEALED,
    TTDSG_RENAMED,
    TWO_CLICKS,
    UWG_3_S_1,
    uwg3s1,
    VAT_ID_FORMAT,
    VSBG_36,
};
