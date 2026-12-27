/**
 * The axe rules a site owner meets most, in plain words: what is wrong (`topic`) and what to change (`action`), in German
 * and English. A finding's title and recommendation use them; the observation keeps the rule id, page, selector and
 * snippet, because a finding's anchor is made from those. A rule not listed here falls back to a neutral wording.
 */

interface Plain {
    action: { de: string; en: string };
    topic: { de: string; en: string };
}

const PLAIN: Readonly<Record<string, Plain>> = {
    "area-alt": {
        action: {
            de: "Jedem verlinkten Bereich einer Bildkarte einen Alternativtext geben, der das Ziel nennt.",
            en: "Give every linked area of an image map an alternative text that names its target.",
        },
        topic: { de: "Bereiche einer Bildkarte ohne Alternativtext", en: "Image map areas without alternative text" },
    },
    "aria-allowed-attr": {
        action: {
            de: "Nur ARIA-Attribute verwenden, die zur Rolle des Elements passen, die übrigen entfernen.",
            en: "Use only ARIA attributes that fit the element's role, and remove the others.",
        },
        topic: { de: "ARIA-Attribute, die nicht zur Rolle passen", en: "ARIA attributes that do not fit the role" },
    },
    "aria-hidden-focus": {
        action: {
            de: "Versteckte Bereiche (aria-hidden) dürfen nichts enthalten, das per Tastatur erreichbar ist.",
            en: "Hidden regions (aria-hidden) must not contain anything reachable by keyboard.",
        },
        topic: { de: "Versteckte Bereiche, die per Tastatur erreichbar sind", en: "Hidden regions that can be reached by keyboard" },
    },
    "aria-required-attr": {
        action: { de: "Die Attribute ergänzen, die die ARIA-Rolle verlangt.", en: "Add the attributes the ARIA role requires." },
        topic: { de: "ARIA-Rollen ohne nötige Angaben", en: "ARIA roles missing required attributes" },
    },
    "aria-valid-attr-value": {
        action: {
            de: "Den Wert des ARIA-Attributs auf einen erlaubten Wert setzen, etwa die ID eines vorhandenen Elements.",
            en: "Set the ARIA attribute to an allowed value, such as the id of an existing element.",
        },
        topic: { de: "ARIA-Attribute mit ungültigem Wert", en: "ARIA attributes with an invalid value" },
    },
    "button-name": {
        action: {
            de: "Jeder Schaltfläche einen sichtbaren Text oder ein aria-label geben, das sagt, was sie tut.",
            en: "Give every button visible text or an aria-label that says what it does.",
        },
        topic: { de: "Schaltflächen ohne Namen", en: "Buttons without a name" },
    },
    "color-contrast": {
        action: {
            de: "Text- oder Hintergrundfarbe so ändern, dass der Kontrast mindestens 4,5 zu 1 beträgt (bei großer Schrift 3 zu 1).",
            en: "Change the text or background colour so the contrast is at least 4.5 to 1 (3 to 1 for large text).",
        },
        topic: { de: "Text mit zu wenig Kontrast", en: "Text with too little contrast" },
    },
    "document-title": {
        action: { de: "Jeder Seite einen aussagekräftigen Titel im title-Element geben.", en: "Give every page a meaningful title in its title element." },
        topic: { de: "Seiten ohne Titel", en: "Pages without a title" },
    },
    "duplicate-id-aria": {
        action: {
            de: "Jede ID, auf die ARIA oder ein Label verweist, nur einmal pro Seite vergeben.",
            en: "Use every id that ARIA or a label refers to only once per page.",
        },
        topic: { de: "Doppelte IDs, auf die verwiesen wird", en: "Duplicate ids that are referred to" },
    },
    "frame-title": {
        action: {
            de: "Jedem eingebetteten Rahmen (iframe) einen title geben, der seinen Inhalt nennt.",
            en: "Give every embedded frame (iframe) a title that names its content.",
        },
        topic: { de: "Eingebettete Inhalte ohne Titel", en: "Embedded content without a title" },
    },
    "html-has-lang": {
        action: {
            de: "Die Sprache der Seite im lang-Attribut des html-Elements angeben, etwa de.",
            en: 'Declare the page language on the html element, for example lang="de".',
        },
        topic: { de: "Sprache der Seite nicht angegeben", en: "Page language not declared" },
    },
    "html-lang-valid": {
        action: {
            de: "Einen gültigen Sprachcode im lang-Attribut verwenden, etwa de oder en.",
            en: 'Use a valid language code in the lang attribute, such as "de" or "en".',
        },
        topic: { de: "Ungültige Sprachangabe", en: "Invalid language declaration" },
    },
    "image-alt": {
        action: {
            de: "Jedem Bild einen Alternativtext geben, der sagt, was es zeigt. Ein Bild nur zur Zierde bekommt einen leeren Alternativtext.",
            en: 'Give every image an alternative text that says what it shows; a purely decorative image gets an empty one (alt="").',
        },
        topic: { de: "Bilder ohne Alternativtext", en: "Images without alternative text" },
    },
    "input-button-name": {
        action: { de: "Jeder Eingabe-Schaltfläche einen Wert oder ein aria-label geben.", en: "Give every input button a value or an aria-label." },
        topic: { de: "Eingabe-Schaltflächen ohne Namen", en: "Input buttons without a name" },
    },
    "input-image-alt": {
        action: {
            de: "Jeder Bild-Schaltfläche einen Alternativtext geben, der ihre Aktion nennt.",
            en: "Give every image button an alternative text that names its action.",
        },
        topic: { de: "Bild-Schaltflächen ohne Alternativtext", en: "Image buttons without alternative text" },
    },
    label: {
        action: {
            de: "Jedem Formularfeld eine sichtbare Beschriftung geben, die mit dem Feld verbunden ist (label for).",
            en: "Give every form field a visible label connected to it (label for).",
        },
        topic: { de: "Formularfelder ohne Beschriftung", en: "Form fields without a label" },
    },
    "label-content-name-mismatch": {
        action: {
            de: "Den zugänglichen Namen (etwa aria-label) so wählen, dass er den sichtbaren Text enthält.",
            en: "Choose the accessible name (such as aria-label) so it contains the visible text.",
        },
        topic: { de: "Sichtbarer Text und zugänglicher Name passen nicht zusammen", en: "Visible text and accessible name do not match" },
    },
    "link-in-text-block": {
        action: {
            de: "Links im Fließtext nicht nur an der Farbe erkennbar machen, etwa mit einer Unterstreichung.",
            en: "Make links in running text recognisable by more than colour, for example with an underline.",
        },
        topic: { de: "Links im Text nur an der Farbe erkennbar", en: "Links in text recognisable only by colour" },
    },
    "link-name": {
        action: {
            de: "Jedem Link einen Text oder ein aria-label geben, das sein Ziel nennt.",
            en: "Give every link text or an aria-label that names its target.",
        },
        topic: { de: "Links ohne Namen", en: "Links without a name" },
    },
    list: {
        action: { de: "In ul- und ol-Listen nur li-Elemente direkt verschachteln.", en: "Nest only li elements directly in ul and ol lists." },
        topic: { de: "Listen mit falschem Aufbau", en: "Lists with a wrong structure" },
    },
    listitem: {
        action: { de: "li-Elemente nur innerhalb von ul oder ol verwenden.", en: "Use li elements only inside ul or ol." },
        topic: { de: "Listeneinträge außerhalb einer Liste", en: "List items outside a list" },
    },
    "meta-viewport": {
        action: {
            de: "Das Zoomen erlauben: user-scalable=no und maximum-scale unter 2 aus dem viewport-Meta-Tag entfernen.",
            en: "Allow zooming: remove user-scalable=no and a maximum-scale below 2 from the viewport meta tag.",
        },
        topic: { de: "Zoomen gesperrt", en: "Zooming blocked" },
    },
    "nested-interactive": {
        action: {
            de: "Bedienelemente nicht ineinander verschachteln, etwa keinen Link in einer Schaltfläche.",
            en: "Do not nest controls inside each other, for example no link inside a button.",
        },
        topic: { de: "Verschachtelte Bedienelemente", en: "Nested controls" },
    },
    "role-img-alt": {
        action: {
            de: "Elementen mit der Rolle img einen Namen geben, etwa mit aria-label.",
            en: 'Give elements with role="img" a name, for example with aria-label.',
        },
        topic: { de: "Grafiken ohne Namen", en: "Graphics without a name" },
    },
    "scrollable-region-focusable": {
        action: {
            de: "Scrollbare Bereiche per Tastatur erreichbar machen, etwa mit tabindex 0.",
            en: 'Make scrollable regions reachable by keyboard, for example with tabindex="0".',
        },
        topic: { de: "Scrollbare Bereiche ohne Tastaturzugang", en: "Scrollable regions without keyboard access" },
    },
    "select-name": {
        action: { de: "Jeder Auswahlliste eine sichtbare, verbundene Beschriftung geben.", en: "Give every select list a visible, connected label." },
        topic: { de: "Auswahllisten ohne Beschriftung", en: "Select lists without a label" },
    },
    "svg-img-alt": {
        action: {
            de: "SVG-Grafiken mit Bedeutung einen Namen geben, etwa ein title-Element.",
            en: "Give meaningful SVG graphics a name, for example a title element.",
        },
        topic: { de: "SVG-Grafiken ohne Namen", en: "SVG graphics without a name" },
    },
    "target-size": {
        action: {
            de: "Klickflächen mindestens 24 mal 24 Pixel groß machen oder genug Abstand lassen.",
            en: "Make click targets at least 24 by 24 pixels or leave enough space around them.",
        },
        topic: { de: "Zu kleine Klickflächen", en: "Click targets too small" },
    },
    "video-caption": {
        action: { de: "Videos mit Ton Untertitel geben.", en: "Give videos with sound captions." },
        topic: { de: "Videos ohne Untertitel", en: "Videos without captions" },
    },
};

const FALLBACK: Plain = {
    action: { de: "Die gemeldeten Elemente nach der verlinkten Regel anpassen.", en: "Adjust the reported elements as the linked rule describes." },
    topic: { de: "Hürde für die Barrierefreiheit", en: "Accessibility barrier" },
};

/** The plain words for an axe rule, as message values for both languages. */
const plainValues = (axeRule: string): { actionDe: string; actionEn: string; topicDe: string; topicEn: string } => {
    const plain = Object.hasOwn(PLAIN, axeRule) ? (PLAIN[axeRule] as Plain) : FALLBACK;

    return { actionDe: plain.action.de, actionEn: plain.action.en, topicDe: plain.topic.de, topicEn: plain.topic.en };
};

export { FALLBACK, PLAIN, plainValues };
