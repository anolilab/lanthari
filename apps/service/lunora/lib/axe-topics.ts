/**
 * The plain topics of the axe rules in both languages, as a finding's title carries them: "<topic> (WCAG <criteria>)". A report
 * is written in the language of the site, but the draft of the accessibility information is German whatever the site's language,
 * so its barrier lines take the German topic of a title. Plain data and no imports, like `manual-criteria.ts`.
 *
 * `src/lib/site-check/a11y/plain.test.ts` compares this list with `PLAIN` of the engine (`src/lib/site-check/a11y/plain.ts`) in
 * both directions: a topic added, reworded or removed there fails until it is the same here.
 */
export const AXE_TOPICS: ReadonlyArray<{ de: string; en: string }> = [
    { de: "Bereiche einer Bildkarte ohne Alternativtext", en: "Image map areas without alternative text" },
    { de: "ARIA-Attribute, die nicht zur Rolle passen", en: "ARIA attributes that do not fit the role" },
    { de: "Versteckte Bereiche, die per Tastatur erreichbar sind", en: "Hidden regions that can be reached by keyboard" },
    { de: "ARIA-Rollen ohne nötige Angaben", en: "ARIA roles missing required attributes" },
    { de: "ARIA-Attribute mit ungültigem Wert", en: "ARIA attributes with an invalid value" },
    { de: "Schaltflächen ohne Namen", en: "Buttons without a name" },
    { de: "Text mit zu wenig Kontrast", en: "Text with too little contrast" },
    { de: "Seiten ohne Titel", en: "Pages without a title" },
    { de: "Doppelte IDs, auf die verwiesen wird", en: "Duplicate ids that are referred to" },
    { de: "Eingebettete Inhalte ohne Titel", en: "Embedded content without a title" },
    { de: "Sprache der Seite nicht angegeben", en: "Page language not declared" },
    { de: "Ungültige Sprachangabe", en: "Invalid language declaration" },
    { de: "Bilder ohne Alternativtext", en: "Images without alternative text" },
    { de: "Eingabe-Schaltflächen ohne Namen", en: "Input buttons without a name" },
    { de: "Bild-Schaltflächen ohne Alternativtext", en: "Image buttons without alternative text" },
    { de: "Formularfelder ohne Beschriftung", en: "Form fields without a label" },
    { de: "Sichtbarer Text und zugänglicher Name passen nicht zusammen", en: "Visible text and accessible name do not match" },
    { de: "Links im Text nur an der Farbe erkennbar", en: "Links in text recognisable only by colour" },
    { de: "Links ohne Namen", en: "Links without a name" },
    { de: "Listen mit falschem Aufbau", en: "Lists with a wrong structure" },
    { de: "Listeneinträge außerhalb einer Liste", en: "List items outside a list" },
    { de: "Zoomen gesperrt", en: "Zooming blocked" },
    { de: "Verschachtelte Bedienelemente", en: "Nested controls" },
    { de: "Grafiken ohne Namen", en: "Graphics without a name" },
    { de: "Scrollbare Bereiche ohne Tastaturzugang", en: "Scrollable regions without keyboard access" },
    { de: "Auswahllisten ohne Beschriftung", en: "Select lists without a label" },
    { de: "SVG-Grafiken ohne Namen", en: "SVG graphics without a name" },
    { de: "Zu kleine Klickflächen", en: "Click targets too small" },
    { de: "Videos ohne Untertitel", en: "Videos without captions" },
    { de: "Hürde für die Barrierefreiheit", en: "Accessibility barrier" },
];

const GERMAN_OF = new Map(AXE_TOPICS.flatMap((topic) => [[topic.de, topic.de] as const, [topic.en, topic.de] as const]));
const TOPIC_AND_CRITERIA = /^(.*?)( \(WCAG [^)]*\))?$/;

/** A finding's title with the German topic of its rule, whatever language the title is in. A title that is not a known topic stays as it is. */
export const germanTitle = (title: string): string => {
    const [, topic = title, criteria = ""] = TOPIC_AND_CRITERIA.exec(title) ?? [];

    return `${GERMAN_OF.get(topic) ?? topic}${criteria}`;
};
