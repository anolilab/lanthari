import { describe, expect, it } from "vitest";

import { hasController, hasPostalAddress, hasTaxId, privacyItemsFound, ttdsgQuote, vatIdPlaceholder } from "@/lib/site-check/legal/keywords";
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

describe("the controller in a privacy policy", () => {
    const austrian = "Verantwortlich ist die Muster GmbH, Hauptstraße 5, 1010 Wien.";
    const german = "Verantwortlich ist die Muster GmbH, Hauptstraße 5, 80331 München.";

    it("is read with a four-digit postcode for Austria and Switzerland, and five digits for Germany", () => {
        expect(hasController(austrian, "at")).toBe(true);
        expect(hasController(austrian, "ch")).toBe(true);
        expect(hasController(austrian, "de")).toBe(false);
        expect(hasController(german, "de")).toBe(true);
        expect(hasController(german, "at")).toBe(false);
        expect(hasController(german)).toBe(true);
    });

    it("does not take a copyright year for a postcode", () => {
        expect(hasController("Verantwortlich ist die Muster GmbH. © 2025 Muster GmbH", "at")).toBe(false);
    });

    it("lists the item (1) a for the area's postcode", () => {
        expect(privacyItemsFound(austrian, "at")).toContain("(1) a");
        expect(privacyItemsFound(austrian)).not.toContain("(1) a");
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
