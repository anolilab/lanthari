import { describe, expect, it } from "vitest";

import {
    disputeNotice,
    hasAutomatedDecisionNote,
    hasComplaintRight,
    hasConsentMention,
    hasController,
    hasDataProtectionOfficer,
    hasEmail,
    hasLegalBasis,
    hasLegitimateInterestClaim,
    hasOdrMention,
    hasPostalAddress,
    hasPrizeDraw,
    hasProfessionDetails,
    hasRegisterNumber,
    hasRequiredNote,
    hasRetention,
    hasTaxId,
    isSmallBusiness,
    legalFormsIn,
    missingRights,
    ownText,
    privacyItemsFound,
    privacyShieldQuote,
    rstvQuote,
    sectorWordsIn,
    tdgMdstvQuote,
    templateQuote,
    transferWithoutSafeguard,
    ttdsgQuote,
    vatIdMalformed,
    vatIdPlaceholder,
} from "@/lib/site-check/legal/keywords";
import { parseHtml } from "@/lib/site-check/scan/html";

const parsed = (html = "<p>x</p>") => parseHtml(html);
const plain = parsed();
const withAddressElement = parsed("<address>Muster</address>");

describe("an Austrian or Swiss house number", () => {
    it.each([
        "Mariahilfer Straße 12, 1060 Wien",
        "Mariahilfer Straße 12/3, 1060 Wien",
        "Mariahilfer Straße 12/3/5, 1060 Wien",
        "Mariahilfer Straße 12a/3, 1060 Wien",
        "Mariahilfer Straße 12-14/3/5, 1060 Wien",
        "Mariahilfer Straße 12/Top 4, 1060 Wien",
        "Mariahilfer Straße 12, Top 4, 1060 Wien",
    ])("is read as a street in %s", (text) => {
        expect(hasPostalAddress(text, plain, "at")).toBe(true);
    });

    it("is read in a Swiss address with staircase and door too", () => {
        expect(hasPostalAddress("Bahnhofstrasse 12/3/5, 8001 Zürich", plain, "ch")).toBe(true);
    });

    it("does not make a postcode with no street an address", () => {
        expect(hasPostalAddress("Kontakt: 1060 Wien", plain, "at")).toBe(false);
    });

    it("leaves a German address as it was", () => {
        expect(hasPostalAddress("Musterweg 12, 80331 München", plain)).toBe(true);
        expect(hasPostalAddress("Musterweg 12/3, 80331 München", plain)).toBe(true);
    });
});

describe("a year after a copyright sign", () => {
    it.each(["© 2025 Muster GmbH", "(c) 2025 Muster GmbH", "Copyright 2025 Muster GmbH", "© 2020–2025 Muster GmbH", "©2025 Muster GmbH"])(
        "is no postcode in %s",
        (text) => {
            for (const area of ["at", "ch"] as const) {
                expect(hasPostalAddress(`Impressum ${text}`, withAddressElement, area), `${area} ${text}`).toBe(false);
            }
        },
    );

    it("leaves real Austrian and Swiss postcodes working, with and without an address element", () => {
        expect(hasPostalAddress("Muster GmbH 1010 Wien", withAddressElement, "at")).toBe(true);
        expect(hasPostalAddress("Muster GmbH 9992 Ort", withAddressElement, "at")).toBe(true);
        expect(hasPostalAddress("Muster AG 1000 Lausanne", withAddressElement, "ch")).toBe(true);
        expect(hasPostalAddress("Muster AG 9658 Wildhaus", withAddressElement, "ch")).toBe(true);
        expect(hasPostalAddress("© 2025 Muster GmbH, Hauptstraße 5, 1010 Wien", plain, "at")).toBe(true);
    });
});

describe("what real imprints write", () => {
    it.each([
        "Muster GmbH Musterallee 8/9A 80331 Musterstadt",
        "Muster GmbH Musterstraße 5 Haus Nord 80331 Musterstadt",
        "Muster Beispiel AG Musterlinienstraße 6 A -1170 Wien",
        "Muster GmbH Musterpark 11 4999 Musterdorf",
        "Muster PartG mbB Beispielstr, 26D, 80331 Musterstadt",
    ])("reads the address in %s", (text) => {
        expect(hasPostalAddress(text, plain)).toBe(true);
    });

    it.each(["Telefon: 0123 4567 Mo bis Fr", "Fax 089 1234 Erika Beispiel", "HRB 1234 5678 München", "Geöffnet von 10 1230 Uhr"])(
        "does not take %s for an address",
        (text) => {
            expect(hasPostalAddress(text, plain)).toBe(false);
        },
    );

    it("reads the legal form of the provider, not of another company the imprint names", () => {
        const labels = (text: string): string[] => legalFormsIn(text).map((form) => form.label);
        const filler = "Es gelten die berufsrechtlichen Regelungen. ".repeat(6);

        expect(
            labels(`Impressum Kanzlei Beispiel Beispielplatz 6 80331 Musterstadt ${filler} Berufshaftpflicht: Muster Versicherungs-AG in 10900 Berlin`),
        ).toStrictEqual([]);
        expect(labels(`Impressum Praxis Beispiel Musterweg 1, 80331 Musterstadt ${filler} Bildnachweis: Musterverein e.V.`)).toStrictEqual([]);
        expect(labels("Impressum Rechtsanwalt Beispiel. Haftpflichtversicherung: Muster Allgemeine Versicherung AG")).toStrictEqual([]);
        expect(labels(`Impressum Muster Bau GmbH Musterweg 1, 80331 Musterstadt ${filler} Hosting: Beispiel AG`)).toStrictEqual(["GmbH"]);
        expect(labels("Impressum Muster Bau GmbH, Geschäftsführerin Erika Beispiel")).toStrictEqual(["GmbH"]);
    });

    it("reads register numbers and VAT ids of other countries, and the register of cooperatives", () => {
        for (const text of ["Registergericht Musterstadt, GenReg Nr. 12", "Firmenbuchnummer: FN 123456 a", "HRB 12345"]) {
            expect(hasRegisterNumber(text), text).toBe(true);
        }

        for (const text of [
            "UID: ATU12345678",
            "UID-Nummer ATU 12345678",
            "Umsatzsteuer-Identifikationsnummer: 123456789B01",
            "Umsatzsteuer-Identifikationsnummer nach § 27a Umsatzsteuergesetz: IE1234567X",
            "USt-IdNr.: FR 12345678901",
            "CHE-123.456.789",
        ]) {
            expect(hasTaxId(text), text).toBe(true);
        }

        expect(hasTaxId("Umsatzsteuer-Identifikationsnummer gemäß § 27 a Umsatzsteuergesetz: Telefon 089 12345678")).toBe(false);
        expect(hasTaxId("Umsatzsteuer-ID: DE123456789")).toBe(false);
    });

    it("reads an e-mail address with both signs written out", () => {
        expect(hasEmail("E-Mail team (at) muster (punkt) com", plain)).toBe(true);
        expect(hasEmail("Schreiben Sie uns (at) any time", plain)).toBe(false);
    });
});

describe("what real privacy policies write", () => {
    it.each([
        "Sie können sich bei einer Datenschutz-Aufsichtsbehörde beschweren.",
        "Du kannst dich bei der österreichischen Datenschutzbehörde beschweren.",
        "Recht auf Beschwerde gemäß Art. 77 DSGVO.",
    ])("finds the right to complain in: %s", (text) => {
        expect(hasComplaintRight(text)).toBe(true);
    });

    it("finds the rights by the verb and by the article of the right to data portability", () => {
        expect(
            missingRights(
                "Recht auf Auskunft, das Recht, Daten berichtigen und löschen zu lassen, die Verarbeitung einzuschränken und ihr zu widersprechen, sowie nach Art. 20 DSGVO Ihre Daten zu erhalten.",
            ),
        ).toStrictEqual([]);
        expect(missingRights("Recht auf Auskunft und Löschung")).toStrictEqual(["Berichtigung", "Einschränkung", "Widerspruch", "Datenübertragbarkeit"]);
    });

    it("finds how long data is kept under its other names", () => {
        expect(hasRetention("4 Aufbewahrungsdauer")).toBe(true);
        expect(hasRetention("die Dauer der Datenspeicherung")).toBe(true);
    });
});

describe("whether the policy answers a question", () => {
    it.each([
        "Sie sind weder gesetzlich noch vertraglich verpflichtet, uns Daten bereitzustellen.",
        "Pflichtangaben: Name und E-Mail-Adresse.",
        "Die Angabe weiterer Daten ist freiwillig.",
        "Ohne diese Angaben können wir Ihre Anfrage nicht beantworten.",
        "Die Bereitstellung ist gesetzlich oder vertraglich vorgeschrieben.",
    ])("finds whether data must be given in: %s", (text) => {
        expect(hasRequiredNote(text)).toBe(true);
    });

    it.each([
        "zur Erfüllung unserer vertraglichen oder gesetzlichen Pflichten",
        "Dies ist zur Bereitstellung der Website erforderlich.",
        "nach Ablauf der gesetzlich vorgeschriebenen Fristen",
    ])("does not take something else for it: %s", (text) => {
        expect(hasRequiredNote(text)).toBe(false);
    });

    it("does not take the profiling of the right to object for a statement on automated decisions", () => {
        expect(hasAutomatedDecisionNote("Sie können Widerspruch einlegen. DIES GILT AUCH FÜR EIN AUF DIESE BESTIMMUNGEN GESTÜTZTES PROFILING.")).toBe(false);
        expect(hasAutomatedDecisionNote("Ein Profiling findet nicht statt.")).toBe(true);
        expect(hasAutomatedDecisionNote("Automatisierte Entscheidungen treffen wir nicht.")).toBe(true);
    });

    it("does not take a sentence that needs no consent for processing that rests on it", () => {
        expect(hasConsentMention("Dafür ist keine Einwilligung nötig.")).toBe(false);
        expect(hasConsentMention("Rechtsgrundlage ist Ihre Einwilligung.")).toBe(true);
    });

    it("reads a period in words, and the letter of a legal basis written as Buchst.", () => {
        expect(hasRetention("Die Daten werden spätestens nach sieben Tagen wieder gelöscht.")).toBe(true);
        expect(hasLegitimateInterestClaim("Art. 6 Abs. 1 Buchst. f DSGVO")).toBe(true);
    });
});

describe("a notice on consumer arbitration", () => {
    it("is the place that takes a position, not the heading in a table of contents", () => {
        const text = `Inhalt 12. Haftung 13. Alternative Streitbeilegung ${"Es gelten die Bedingungen. ".repeat(40)} 13. Alternative Streitbeilegung Wir sind nicht verpflichtet und nicht bereit, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.`;

        expect(disputeNotice(text).kind).toBe("not-willing");
        expect(disputeNotice("Die Muster GmbH beteiligt sich nicht an einem Streitbeilegungsverfahren.").kind).toBe("not-willing");
        expect(disputeNotice("Inhalt 13. Alternative Streitbeilegung 14. Schluss").kind).toBe("unclear");
    });

    it("finds the body's address some lines after the statement", () => {
        const text = `Wir nehmen an einem Streitbeilegungsverfahren vor der Universalschlichtungsstelle teil. ${"Näheres regelt die Verfahrensordnung. ".repeat(12)} Universalschlichtungsstelle Musterstraße 8 80331 Musterstadt www.schlichter.example`;

        expect(disputeNotice(text)).toMatchObject({ hasBodyDetails: true, kind: "willing" });
    });

    it("reads both addresses of the closed EU platform", () => {
        expect(hasOdrMention("unter http://ec.europa.eu/odr/ finden", plain)).toBe(true);
        expect(hasOdrMention("https://ec.europa.eu/consumers/odr", plain)).toBe(true);
    });
});

describe("a prize draw", () => {
    it.each([
        ["<p>Unser Gewinnspiel zum Advent: jetzt mitmachen.</p>", true],
        ["<p>Bei uns gibt es Preise zu gewinnen.</p>", true],
        ["<p>Wir helfen Ihnen, neue Kunden zu gewinnen.</p>", false],
        ["<p>Rechtliche Prüfung von Gewinnspielen und Rabattaktionen</p>", false],
        ['<nav><a href="/gewinnspiel">Gewinnspiel</a></nav><p>Willkommen</p>', false],
    ])("%s: %s", (html, expected) => {
        expect(hasPrizeDraw(parsed(html))).toBe(expected);
    });
});

describe("what an imprint says about a profession", () => {
    it("is read without the navigation and without picture credits", () => {
        const html = `<body><header><nav><a href="/z">Webdesign für Zahnarztpraxen</a></nav></header><main><p>${"Impressum der Muster Agentur. ".repeat(8)}</p><p>Foto: Rechtsanwalt am Schreibtisch, Unsplash</p></main></body>`;

        expect(sectorWordsIn(ownText(parsed(html)))).toStrictEqual([]);
        expect(sectorWordsIn(ownText(parsed(html.replace("Muster Agentur", "Rechtsanwältin Beispiel"))))).toStrictEqual(["Rechtsanwältin"]);
    });

    it("gives the details of a trade too", () => {
        expect(hasProfessionDetails("Zuständige Kammer: Handwerkskammer Musterstadt")).toBe(true);
        expect(hasProfessionDetails("Impressum Muster GmbH")).toBe(false);
    });

    it("says that a small business charges no VAT", () => {
        expect(isSmallBusiness("Als Kleinunternehmer im Sinne von § 19 Abs. 1 UStG")).toBe(true);
        expect(isSmallBusiness("USt-IdNr. nach § 27a UStG")).toBe(false);
    });
});

describe("a transfer to a third country", () => {
    it.each([
        "Die Informationen werden an einen Server von Google in den USA übertragen und dort gespeichert.",
        "Anbieter ist die Muster Inc., San Francisco, USA. Sie haben das Recht auf Auskunft über die geeigneten Garantien im Zusammenhang mit der Übermittlung.",
        "Eine Verarbeitung außerhalb der EU, insbesondere in den USA, ist möglich. Der Anbieter ist nach dem EU-US Privacy Shield zertifiziert.",
    ])("has no safeguard in: %s", (text) => {
        expect(transferWithoutSafeguard(text)).toContain("USA");
    });

    it.each([
        "Daten werden in die USA übertragen. Grundlage sind die Standardvertragsklauseln der EU-Kommission.",
        "Daten werden in die USA übertragen. Der Anbieter ist nach dem EU-US Data Privacy Framework zertifiziert.",
        "Die Verarbeitung in den USA erfolgt auf Grundlage von Art. 49 Abs. 1 lit. a DSGVO.",
        "Eine Übermittlung in die USA findet nicht statt, wir geben keine Daten weiter.",
        "Sie können Auskunft verlangen, ob Daten in ein Drittland übermittelt werden.",
    ])("is settled or not named in: %s", (text) => {
        expect(transferWithoutSafeguard(text)).toBeUndefined();
    });
});

describe("what the second comparison with live sites showed", () => {
    it("reads more ways to write a register number, a VAT id and an address", () => {
        for (const text of ["Handelsregister Abt. A Nr. 1234", "Firmenbuchnummer: 123456k", "FN: 123456"]) {
            expect(hasRegisterNumber(text), text).toBe(text !== "FN: 123456");
        }

        for (const text of ["USt.-IdNr.: DE 8137 0452 6", "UID-Nr: ATU 123 45 678", "Eine Umsatzsteuer-Identifikationsnummer liegt nicht vor."]) {
            expect(hasTaxId(text), text).toBe(true);
        }

        expect(hasTaxId("USt-IdNr: DE12345678901")).toBe(false);
        expect(hasPostalAddress("Musterplatz-11 80331-Musterstadt", plain)).toBe(true);
    });

    it("reads the profession from the imprint only, not from the policy or the disclaimer on the same page", () => {
        const page = (more: string) =>
            parsed(
                `<main><p>Impressum Fotostudio Beispiel Musterweg 1 80331 Musterstadt, E-Mail info@example.test. ${"Wir fotografieren Hochzeiten. ".repeat(6)}</p>${more}</main>`,
            );

        expect(
            sectorWordsIn(ownText(page("<h2>Datenschutzerklärung</h2><p>Daten müssten an einen Arzt, ein Krankenhaus weitergegeben werden.</p>"))),
        ).toStrictEqual([]);
        expect(sectorWordsIn(ownText(page("<h2>Disclaimer</h2><p>Von Rechtsanwalt Beispiel</p>")))).toStrictEqual([]);
        expect(sectorWordsIn(ownText(page("<p>Inhaber: Rechtsanwalt Beispiel</p>")))).toStrictEqual(["Rechtsanwalt"]);
    });

    it("does not take the author of a template for the data protection officer", () => {
        expect(hasDataProtectionOfficer("Erstellt vom Generator der Muster GmbH, die als Externer Datenschutzbeauftragter Musterstadt tätig ist.")).toBe(false);
        expect(hasDataProtectionOfficer("Unser Datenschutzbeauftragter ist Herr Beispiel.")).toBe(true);
    });

    it("does not take the right of access for a statement on automated decisions", () => {
        expect(hasAutomatedDecisionNote("Auskunft über das Bestehen einer automatisierten Entscheidungsfindung einschließlich Profiling gemäß Art. 22")).toBe(
            false,
        );
    });

    it("reads the acts of the churches as a legal basis", () => {
        expect(hasLegalBasis("Rechtsgrundlage ist § 6 Nr. 2 DSG-EKD.")).toBe(true);
    });
});

describe("outdated law names", () => {
    it.each([
        "Eine Übermittlung in die USA erfolgt auf Grundlage des EU-US Privacy Shield.",
        "Der Anbieter ist nach dem EU-US-Datenschutzschild zertifiziert.",
        "Die Übermittlung erfolgt auf Grundlage des EU-US-Datenschutzschildes.",
        "Wir stützen uns auf das EU-US Privacy Shield.",
        "We rely on the EU-US Privacy Shield.",
        "We rely on the EU-US Privacy Shield for transfers to the United States.",
        "Rechtsgrundlage für die Übermittlung in die USA ist das Privacy-Shield-Abkommen.",
    ])("reports the Privacy Shield as a current transfer basis in: %s", (text) => {
        expect(privacyShieldQuote(text), text).toMatch(/Privacy|Datenschutzschild/);
    });

    it.each([
        "Das EU-US Privacy Shield wurde mit Urteil C-311/18 vom 16. Juli 2020 für ungültig erklärt.",
        "Das frühere EU-US Privacy Shield wurde durch das EU-US Data Privacy Framework abgelöst.",
        "Übermittlungen in die USA stützen sich auf das EU-US Data Privacy Framework (Beschluss 2023/1795).",
        "Bis 2020 nutzten wir das EU-US Privacy Shield, heute die Standardvertragsklauseln.",
        "The Privacy Shield was invalidated by Schrems II and is no longer valid.",
        "Unser Cookie namens Privacy Shield speichert nur die Auswahl im Banner.",
    ])("leaves out a historical mention or another meaning in: %s", (text) => {
        expect(privacyShieldQuote(text), text).toBeUndefined();
    });

    it.each([
        "Verantwortlich für den Inhalt nach § 18 Abs. 2 RStV.",
        "Angaben gemäß dem Rundfunkstaatsvertrag (RStV).",
        "Der redaktionell Verantwortliche wird nach § 18 Abs. 2 RStV benannt.",
        "Verantwortlich für den Inhalt nach § 18 Abs. 2 des Rundfunkstaatsvertrages.",
        "Aufgrund des Rundfunkstaatsvertrags ist der Redakteur zu nennen.",
    ])("reports the RStV as a current basis in: %s", (text) => {
        expect(rstvQuote(text), text).toMatch(/RStV|Rundfunkstaatsvertrag/);
    });

    it.each([
        "Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV.",
        "Der RStV wurde am 7. November 2020 durch den Medienstaatsvertrag abgelöst.",
        "Der frühere RStV gilt nicht mehr, maßgeblich ist § 18 Abs. 2 MStV.",
        "Im Archiv liegt das PDF zum RStV aus dem Jahr 1991.",
    ])("leaves out the new name and historical mentions in: %s", (text) => {
        expect(rstvQuote(text), text).toBeUndefined();
    });
});

describe("the controller in a privacy policy", () => {
    const austrian = "Verantwortlich ist die Muster GmbH, Hauptstraße 5, 1010 Wien.";
    const german = "Verantwortlich ist die Muster GmbH, Hauptstraße 5, 80331 München.";

    it("is read with a four-digit postcode for Austria and Switzerland, and both with a street for Germany", () => {
        expect(hasController(austrian, "at")).toBe(true);
        expect(hasController(austrian, "ch")).toBe(true);
        expect(hasController(austrian, "de")).toBe(true);
        expect(hasController("Verantwortlich ist die Muster GmbH, Telefon 0123 4567 Wien.", "de")).toBe(false);
        expect(hasController(german, "de")).toBe(true);
        expect(hasController(german, "at")).toBe(false);
        expect(hasController(german)).toBe(true);
    });

    it("is read with an e-mail address that is hidden from crawlers, and with the postal address on another page", () => {
        for (const email of ["[email protected]", "[email\u00A0protected]", "kontakt (at) example.test", "kontakt@example.test"]) {
            expect(
                hasController(
                    `1. Verantwortlicher Muster Studio, Inhaberin Erika Beispiel Postanschrift: siehe Impressum E-Mail: ${email} Telefon: +49 89 1234567`,
                ),
                email,
            ).toBe(true);
        }

        expect(hasController("1. Verantwortlicher Muster Studio Postanschrift: siehe Impressum Telefon: +49 89 1234567")).toBe(false);
    });

    it("does not take a copyright year for a postcode", () => {
        expect(hasController("Verantwortlich ist die Muster GmbH. © 2025 Muster GmbH", "at")).toBe(false);
    });

    it("lists the item (1) a for the area's postcode", () => {
        expect(privacyItemsFound(austrian, "at")).toContain("(1) a");
        expect(privacyItemsFound(austrian)).toContain("(1) a");
    });
});

describe("a placeholder in the place of the VAT id", () => {
    it.each([
        "DE000000000",
        "DE 000 000 000",
        "DE123456789",
        "DE 123.456.789",
        "DE999999999",
        "DE987654321",
        "DEXXXXXXXXX",
        "DE xxx xxx xxx",
        "DE123456789-00001",
    ])("is %s", (number) => {
        expect(vatIdPlaceholder(`USt-IdNr.: ${number}, Musterstadt`)).toBe(number.replace("-00001", ""));
        expect(hasTaxId(`USt-IdNr.: ${number}, Musterstadt`)).toBe(false);
    });

    it("is not a number that could be real", () => {
        for (const number of ["DE246813570", "DE 246 813 570", "DE123456788", "DE111111112"]) {
            expect(vatIdPlaceholder(`USt-IdNr.: ${number}`), number).toBeUndefined();
            expect(hasTaxId(`USt-IdNr.: ${number}`), number).toBe(true);
        }
    });

    it("is not an IBAN, a packaging register number or a part of a word", () => {
        for (const text of [
            "IBAN DE00 0000 0000 0000 0000 00",
            "IBAN DEXX XXXX XXXX XXXX XXXX XX",
            "LUCID DE1234567890123",
            "LUCID DE0000000000000",
            "CODE000000000",
            "Tel. 000000000",
        ]) {
            expect(vatIdPlaceholder(text), text).toBeUndefined();
        }
    });

    it("does not hide a real number on the same page", () => {
        expect(hasTaxId("Vorlage: DE123456789. USt-IdNr.: DE246813570")).toBe(true);
    });
});

describe("the old name of the TDDDG", () => {
    it.each(["§ 25 Abs. 1 TTDSG", "TTDSG-konform", "Telekommunikation-Telemedien-Datenschutz-Gesetz", "des Telekommunikation-Telemedien-Datenschutzgesetzes"])(
        "is found in %s",
        (text) => {
            expect(ttdsgQuote(`Das Speichern beruht auf Ihrer Einwilligung, ${text}.`)).toContain(text);
        },
    );

    it("is not found where the new name stands beside it, and not in the new name", () => {
        for (const text of [
            "§ 25 TDDDG (früher TTDSG)",
            "§ 25 TTDSG, jetzt TDDDG",
            "Telekommunikation-Digitale-Dienste-Datenschutz-Gesetz (vormals TTDSG)",
            "§ 25 TDDDG",
            "ABTTDSGX",
        ]) {
            expect(ttdsgQuote(text), text).toBeUndefined();
        }
    });

    it("is found further down when only the first place explains the change", () => {
        expect(ttdsgQuote(`§ 25 TDDDG (früher TTDSG). ${"Wir speichern Zugriffsdaten. ".repeat(6)}Rechtsgrundlage ist § 25 TTDSG.`)).toContain(
            "Rechtsgrundlage ist § 25 TTDSG",
        );
    });
});

describe("a VAT id in the wrong form", () => {
    it.each([
        ["USt-IdNr.: DE24681357011", "DE24681357011"],
        ["USt-IdNr: DE2468135", "DE2468135"],
        ["Umsatzsteuer-Identifikationsnummer: DE2468135701", "DE2468135701"],
        ["Umsatzsteuer-Identifikationsnummer gemäß §27 a Umsatzsteuergesetz: 24681357011", "24681357011"],
        ["Umsatzsteuer-Identifikationsnummer gemäß § 27a UStG: 11007/02468", "11007/02468"],
        ["USt.-ID: 2468135701 Telefon 089 1234567", "2468135701"],
        ["USt-IdNr. 246813570", "246813570"],
    ])("is found in %s", (text, number) => {
        expect(vatIdMalformed(text)).toBe(number);
    });

    it.each([
        "USt-IdNr.: DE246813570",
        "USt.-IdNr.: DE 2468 1357 0",
        "USt-IdNr.: DE246813570 0151 2345678",
        "USt-IdNr.: DE246813570-00001",
        "USt-IdNr.: DE000000000",
        "Umsatzsteuer-ID: ATU24681357",
        "USt-IdNr.: NL246813570B01",
        "USt-IdNr.: 246813570B01",
        "Steuernummer / USt-IdNr.: 12/345/67890",
        "USt-IdNr. / Steuernummer: 12/345/67890",
        "USt-IdNr. auf Anfrage, Telefon 1234567890",
        "USt-IdNr.: 089 12345678",
        "Umsatzsteuer-Identifikationsnummer gemäß § 27 a Umsatzsteuergesetz liegt nicht vor.",
        "Steuernummer: 12/345/67890",
    ])("is not found in %s", (text) => {
        expect(vatIdMalformed(text)).toBeUndefined();
    });
});

describe("the names of the TDG and the MDStV", () => {
    it.each([
        "Angaben gemäß § 6 TDG",
        "Rechtsbelehrung nach TDG",
        "Inhaltlich Verantwortlicher gemäß § 10 Absatz 3 MDStV: Erika Beispiel",
        "Angaben gemäß § 6 des Teledienstegesetzes (TDG)",
        "Verantwortlich nach § 6 Mediendienste-Staatsvertrag",
    ])("are found in: %s", (text) => {
        expect(tdgMdstvQuote(text)).toBeDefined();
    });

    it.each([
        "Verantwortlich nach § 18 Abs. 2 MStV",
        "Angaben gemäß § 5 DDG, früher § 6 TDG",
        "Das Teledienstegesetz wurde nach zehn Jahren durch das Telemediengesetz ersetzt.",
        "Vertreten durch die TDG Holding GmbH, verantwortlich für den Inhalt",
        "Das Speichern beruht auf § 25 TTDSG",
        "Das Speichern beruht auf § 25 TDDDG",
    ])("are not found in: %s", (text) => {
        expect(tdgMdstvQuote(text)).toBeUndefined();
    });
});

describe("text left over from a template", () => {
    it.each([
        "Hostinganbieter: [HIER EINTRAGEN]",
        "E-Mail: [hier entsprechende E-Mail-Adresse eingeben]",
        "Verantwortlich ist {Name und Anschrift einfügen}.",
        "Verantwortlich ist [Ihr Name].",
        "Verantwortlich ist [Firmenname], Beispielweg 12",
        "Vertreten durch Max Mustermann",
        "Musterversicherung Musterstraße 13 12345 Musterstadt",
        "E-Mail: mail@musterfirma.de",
    ])("is found in: %s", (text) => {
        expect(templateQuote(text)).toBeDefined();
    });

    it.each([
        "E-Mail: [email protected]",
        "E-Mail: info [at] example.test",
        "Karte [hier klicken] öffnen",
        "Newsletter: [Link zum Eintragen]",
        "Fußnote [1] und Auslassung [...]",
        "Bitte tragen Sie Ihren Namen ein (z. B. Max Mustermann).",
        "Muster Beispiel GmbH, Beispielweg 12, 80331 Musterstadt",
        "Sie können Ihre Daten hier eintragen und jederzeit ergänzen.",
    ])("is not found in: %s", (text) => {
        expect(templateQuote(text)).toBeUndefined();
    });
});

describe("the searches for a template and a wrong VAT id", () => {
    it.each(["[hier ", "[einfügen", "USt-IdNr. ", "USt-IdNr. § § § § ", "§ TDG ", "1 1 1 1 "])("stay fast on a long run of %j", (part) => {
        const text = part.repeat(Math.ceil(200_000 / part.length));
        const start = performance.now();

        templateQuote(text);
        vatIdMalformed(text);
        tdgMdstvQuote(text);

        expect(performance.now() - start).toBeLessThan(2000);
    });
});
