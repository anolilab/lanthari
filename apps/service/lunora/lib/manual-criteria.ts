/**
 * The guided manual tests: one entry for each WCAG 2.2 success criterion at level A and AA that has no automated rule, and one for
 * each of thirteen criteria that an automated rule covers only in part (those entries say which part), in German and English. Plain data and no imports, so the browser and the tests can take it. The steps are written for a
 * person without accessibility training and use the keyboard, a screen reader (VoiceOver on macOS, NVDA on Windows) or
 * zoom. The wording is our own, based on the W3C's "Understanding" document of each criterion, which the entry links to.
 *
 * `src/lib/site-check/a11y/manual-criteria.test.ts` compares the ids with `computeCoverage`: every criterion is either fully
 * automated or has a guide here, and an entry with a note on what is automated must really have a rule. A new axe-core version
 * that adds a rule, or a criterion removed from this list, fails there.
 */

export type ManualTopic = "display" | "forms" | "keyboard" | "media" | "navigation" | "pointer" | "screen-reader" | "time";

/** The topics in the order the page shows them. */
export const MANUAL_TOPICS: readonly ManualTopic[] = ["keyboard", "screen-reader", "display", "pointer", "navigation", "forms", "time", "media"];

export interface ManualText {
    /** What a pass looks like, in one or two sentences. */
    pass: string;
    /** Three to six steps a person can follow. */
    steps: readonly string[];
    /** A plain title, not the W3C's. */
    title: string;
}

export interface ManualCriterion {
    /** Only for a criterion that an automated rule covers in part: which part the automatic check looks at. The rest is for the guide. */
    automated?: { de: string; en: string };
    de: ManualText;
    en: ManualText;
    /** The criterion as WCAG numbers it, such as `1.4.10`. */
    id: string;
    level: "A" | "AA";
    /** The file name of the W3C "Understanding" page of the criterion. */
    slug: string;
    topic: ManualTopic;
}

const GUIDES: readonly ManualCriterion[] = [
    {
        de: {
            pass: "Jede Tonaufnahme hat eine Textfassung mit demselben Inhalt, jedes Video ohne Ton eine Textfassung oder eine Tonspur. Ausgenommen sind Medien, die selbst als Alternative zu einem Text gekennzeichnet sind. Gibt es solche Inhalte nicht, trifft das Kriterium nicht zu.",
            steps: [
                "Suche Seiten mit Podcasts, Sprachaufnahmen oder Videos ohne Ton, zum Beispiel stumme Erklärfilme.",
                "Zu einer Tonaufnahme: Gibt es in der Nähe ein Transkript, das alles Gesprochene und wichtige Geräusche wiedergibt?",
                "Zu einem Video ohne Ton: Gibt es eine Textbeschreibung oder eine Tonspur, die sagt, was zu sehen ist?",
                "Lies die Alternative für sich allein. Versteht man sie, ohne das Medium abzuspielen?",
                "Ist die Alternative auf derselben Seite oder direkt von ihr aus verlinkt?",
            ],
            title: "Reine Ton- oder Bildinhalte haben eine Alternative",
        },
        en: {
            pass: "Every audio recording has a text version with the same content, and every video without sound has a text version or an audio track. Media that are themselves labelled as an alternative to a text are excluded. If there is no such content, the criterion does not apply.",
            steps: [
                "Look for pages with podcasts, voice recordings or videos without sound, such as silent explainer clips.",
                "For an audio recording: is there a transcript nearby that covers everything said and the important sounds?",
                "For a video without sound: is there a text description or an audio track that says what is shown?",
                "Read the alternative on its own. Can you follow it without playing the media?",
                "Is the alternative on the same page, or linked directly from it?",
            ],
            title: "Audio-only and video-only content has an alternative",
        },
        id: "1.2.1",
        level: "A",
        slug: "audio-only-and-video-only-prerecorded",
        topic: "media",
    },
    {
        de: {
            pass: "Videos, bei denen wichtige Dinge nur zu sehen sind, haben eine Audiodeskription oder eine gleichwertige Textfassung. Wo der Ton schon alles Wichtige sagt, ist beides nicht nötig.",
            steps: [
                "Öffne ein aufgezeichnetes Video mit Ton, in dem etwas Wichtiges nur im Bild vorkommt, etwa eine Handlung, ein Ablauf oder eingeblendeter Text.",
                "Hör dir das Video an, ohne auf den Bildschirm zu sehen. Versteht man alles Wichtige?",
                "Wenn nicht: Gibt es eine Fassung mit Audiodeskription oder einen Text, der auch beschreibt, was zu sehen ist?",
                "Notiere die Videos, bei denen beides fehlt.",
            ],
            title: "Videos haben eine Audiodeskription oder eine Textfassung",
        },
        en: {
            pass: "Videos where something important is only visible have audio description or an equivalent text version. Where the sound already says everything important, neither is needed.",
            steps: [
                "Open a recorded video with sound in which something important appears only on screen, such as an action, a process or text shown in the picture.",
                "Listen to the video without looking at the screen. Do you get everything important?",
                "If not: is there a version with audio description, or a text that also describes what is shown?",
                "Note the videos where both are missing.",
            ],
            title: "Videos have audio description or a text version",
        },
        id: "1.2.3",
        level: "A",
        slug: "audio-description-or-media-alternative-prerecorded",
        topic: "media",
    },
    {
        de: {
            pass: "Jede Live-Übertragung mit Ton hat Live-Untertitel, die dem Gesprochenen folgen. Gibt es keine Live-Übertragungen, trifft das Kriterium nicht zu.",
            steps: [
                "Gibt es Live-Übertragungen mit Ton, etwa Webinare oder Livestreams? Wenn nicht, wähle „trifft nicht zu“.",
                "Sieh in den Einstellungen des Anbieters und im Player nach: Lassen sich Live-Untertitel einschalten?",
                "Schau eine Übertragung an oder eine Probesendung: Folgen die Untertitel dem Gesprochenen, ohne lange Verzögerung?",
                "Notiere die Art der Übertragung, wenn Untertitel fehlen.",
            ],
            title: "Live-Übertragungen haben Untertitel",
        },
        en: {
            pass: "Every live broadcast with sound has live captions that follow what is said. If there are no live broadcasts, the criterion does not apply.",
            steps: [
                "Are there live broadcasts with sound, such as webinars or livestreams? If not, choose “not applicable”.",
                "Check the provider's settings and the player: can live captions be switched on?",
                "Watch a broadcast or a test stream: do the captions follow what is said, without a long delay?",
                "Note the kind of broadcast if captions are missing.",
            ],
            title: "Live broadcasts have captions",
        },
        id: "1.2.4",
        level: "AA",
        slug: "captions-live",
        topic: "media",
    },
    {
        de: {
            pass: "Videos, in denen das Bild wichtige Informationen trägt, haben eine Audiodeskription. Wo der Ton schon alles sagt, ist keine nötig.",
            steps: [
                "Öffne ein aufgezeichnetes Video, in dem das Bild etwas zeigt, das der Ton nicht sagt.",
                "Spiel es mit Ton ab und sieh dabei nicht hin.",
                "Wird das Wichtige in einer Audiodeskription oder Zusatztonspur beschrieben, zum Beispiel Handlungen, Orte und eingeblendeter Text?",
                "Gibt es einen erkennbaren Schalter dafür, oder ist eine zweite Fassung mit Beschreibung verlinkt?",
            ],
            title: "Videos haben eine Audiodeskription",
        },
        en: {
            pass: "Videos in which the picture carries important information have audio description. Where the sound already says everything, none is needed.",
            steps: [
                "Open a recorded video in which the picture shows something the sound does not say.",
                "Play it with sound and do not look at it.",
                "Is what matters described in an audio description or extra audio track, such as actions, places and text shown on screen?",
                "Is there a visible switch for it, or a second version with the description linked?",
            ],
            title: "Videos have audio description",
        },
        id: "1.2.5",
        level: "AA",
        slug: "audio-description-prerecorded",
        topic: "media",
    },
    {
        de: {
            pass: "Nichts auf der Seite blitzt mehr als dreimal pro Sekunde auf, oder es bleibt unter den Grenzwerten für allgemeines und rotes Blitzen.",
            steps: [
                "Suche Animationen, Videos, Banner und Slider, die blinken oder flackern.",
                "Achte auf schnelle Wechsel zwischen hell und dunkel und auf flackerndes Rot. Zähle bei Verdacht die Blitze in einer Sekunde.",
                "Bei Zweifel lass das Element mit einem Werkzeug zur Blitzanalyse prüfen.",
                "Prüfe auch eingebettete Videos und animierte Bilder.",
            ],
            title: "Nichts blitzt mehr als dreimal pro Sekunde",
        },
        en: {
            pass: "Nothing on the page flashes more than three times a second, or it stays under the limits for general flashes and red flashes.",
            steps: [
                "Look for animations, videos, banners and sliders that blink or flicker.",
                "Watch for fast switches between light and dark and for flickering red. If in doubt, count the flashes in one second.",
                "If unsure, have the element checked with a flash analysis tool.",
                "Check embedded videos and animated images too.",
            ],
            title: "Nothing flashes more than three times a second",
        },
        id: "2.3.1",
        level: "A",
        slug: "three-flashes-or-below-threshold",
        topic: "media",
    },
    {
        de: {
            pass: "Der Fokus bleibt nirgends hängen. Aus jedem Element kommst du mit Tab, Esc oder einer Taste, die dabeisteht, wieder heraus.",
            steps: [
                "Gehe mit der Tab-Taste durch die ganze Seite bis zum Ende, danach mit Umschalt und Tab zurück.",
                "Öffne jedes Element mit eigener Bedienung und gehe hinein: Menü, Dialog, Video, Karte, eingebettetes Formular.",
                "Komm aus jedem davon mit Tab, Umschalt und Tab oder Esc wieder heraus?",
                "Wenn eine andere Taste nötig ist: Steht sie sichtbar dabei?",
            ],
            title: "Der Fokus bleibt nirgends hängen",
        },
        en: {
            pass: "Focus never gets stuck. You can leave every element with Tab, Esc or a key that is shown next to it.",
            steps: [
                "Tab through the whole page to the end, then back with Shift and Tab.",
                "Open every element with its own controls and go into it: menu, dialog, video, map, embedded form.",
                "Can you leave each one with Tab, Shift and Tab, or Esc?",
                "If another key is needed: is it shown next to the element?",
            ],
            title: "Keyboard focus never gets stuck",
        },
        id: "2.1.2",
        level: "A",
        slug: "no-keyboard-trap",
        topic: "keyboard",
    },
    {
        de: {
            pass: "Es gibt keine Kurzbefehle aus einer einzelnen Taste, oder sie lassen sich abschalten, mit Strg oder Alt umbelegen oder gelten nur, wenn das Element den Fokus hat.",
            steps: [
                "Suche in der Hilfe oder durch Ausprobieren nach Kurzbefehlen aus einer einzelnen Buchstaben-, Zahlen- oder Zeichentaste, zum Beispiel „s“ für die Suche.",
                "Gibt es welche, lässt sich der Kurzbefehl abschalten oder mit Strg, Alt oder einer ähnlichen Taste umbelegen?",
                "Oder gilt er nur, solange das zugehörige Element den Fokus hat?",
                "Tippe in einem Textfeld ein paar Buchstaben: Löst eine Taste dabei etwas anderes aus?",
            ],
            title: "Einzeltasten-Kurzbefehle lassen sich abschalten",
        },
        en: {
            pass: "There are no shortcuts on a single key, or they can be switched off, remapped with Ctrl or Alt, or only apply while the element has focus.",
            steps: [
                "Look in the help or by trying for shortcuts on a single letter, number or symbol key, such as “s” for search.",
                "If there are any, can the shortcut be switched off or remapped with Ctrl, Alt or a similar key?",
                "Or does it only apply while its element has focus?",
                "Type a few letters in a text field: does any key trigger something else?",
            ],
            title: "Single-key shortcuts can be switched off",
        },
        id: "2.1.4",
        level: "A",
        slug: "character-key-shortcuts",
        topic: "keyboard",
    },
    {
        automated: {
            de: "Die automatische Prüfung geht die ersten fünf Seiten der Auswahl mit der Tab-Taste durch, bis zu 60 Schritte, und meldet einen Fokus, der hängen bleibt, einen Fokus auf Elementen, die nicht zu sehen sind, und Sprünge um mehr als eine Bildschirmhöhe zurück. Sie vergleicht die Reihenfolge außerdem mit der Leserichtung und nennt Elemente, bei denen der Fokus nach oben oder in der Zeile nach links zurückspringt. Das kann auch gewollt sein, etwa bei einer Anordnung mit CSS, und ist eine Beobachtung von geringem Gewicht. Ob die Reihenfolge dem Sinn und der Leserichtung folgt, auch in Menüs und Dialogen, die erst geöffnet werden müssen, zeigt nur der Test von Hand. Das gilt auch für Inhalte in Frames und in verschlossenen Web-Komponenten sowie für eine Seite hinter einem Dialog oder Banner, der den Fokus festhält: Dort geht die automatische Prüfung nicht weiter.",
            en: "The automatic check tabs through the first five pages of the selection, up to 60 steps, and reports focus that gets stuck, focus on elements that cannot be seen, and jumps back by more than one screen height. It also compares the order with the reading direction and names elements where focus jumps back up the page or to the left along a row. That can be intended, for example with a layout set in CSS, and is a low-weight observation. Whether the order follows the sense and the reading direction, also in menus and dialogs that first have to be opened, only the test by hand shows. The same goes for content in frames and in closed web components, and for a page behind a dialog or banner that holds focus: the automatic check does not go further there.",
        },
        de: {
            pass: "Der Fokus wandert in einer Reihenfolge, die zum Inhalt passt. Dialoge und Menüs nehmen den Fokus auf und geben ihn beim Schließen zurück.",
            steps: [
                "Gehe mit der Tab-Taste von oben nach unten durch die Seite.",
                "Folgt der Fokus einer Reihenfolge, die zum Lesen und zur Bedienung passt?",
                "Öffne ein Menü oder einen Dialog: Springt der Fokus hinein, und nach dem Schließen zurück zum Auslöser?",
                "Achte auf Sprünge ins Leere und auf Sprünge zurück nach oben.",
            ],
            title: "Die Fokusreihenfolge ist sinnvoll",
        },
        en: {
            pass: "Focus moves in an order that fits the content. Dialogs and menus take focus and give it back when they close.",
            steps: [
                "Tab through the page from top to bottom.",
                "Does focus follow an order that fits reading and use?",
                "Open a menu or a dialog: does focus move into it, and back to the trigger when it closes?",
                "Watch for jumps into nothing and jumps back to the top.",
            ],
            title: "The focus order makes sense",
        },
        id: "2.4.3",
        level: "A",
        slug: "focus-order",
        topic: "keyboard",
    },
    {
        automated: {
            de: "Die automatische Prüfung vergleicht bei jedem Element, das beim Durchtippen mit der Tab-Taste den Fokus erhält, das Aussehen mit und ohne Fokus (Umriss, Schatten, Rahmen, Farben) und meldet Elemente, bei denen sich nichts ändert. Ob der Fokus auf jedem Hintergrund gut zu erkennen ist, ob er an einem umgebenden Element sichtbar wird und wie er im dunklen Modus wirkt, zeigt nur der Test von Hand.",
            en: "For every element that gets focus while tabbing, the automatic check compares the look with and without focus (outline, shadow, border, colours) and reports elements where nothing changes. Whether focus is easy to see on every background, whether it shows on a surrounding element, and how it looks in dark mode only the test by hand shows.",
        },
        de: {
            pass: "Bei jedem Element ist sofort zu erkennen, wo der Fokus gerade ist, auch auf hellem und dunklem Hintergrund.",
            steps: [
                "Gehe mit der Tab-Taste durch Links, Schaltflächen und Formularfelder.",
                "Siehst du bei jedem Element sofort, wo der Fokus ist?",
                "Prüfe auch Stellen mit dunklem Hintergrund und, falls vorhanden, den dunklen Modus.",
                "Notiere Elemente, bei denen der Fokus unsichtbar ist.",
            ],
            title: "Der Fokus ist sichtbar",
        },
        en: {
            pass: "On every element it is clear at once where focus is, on light and on dark backgrounds.",
            steps: [
                "Tab through links, buttons and form fields.",
                "Can you see at once where focus is on each element?",
                "Check places with a dark background too and, if there is one, dark mode.",
                "Note the elements where focus is invisible.",
            ],
            title: "The focus is visible",
        },
        id: "2.4.7",
        level: "AA",
        slug: "focus-visible",
        topic: "keyboard",
    },
    {
        de: {
            pass: "Das Element mit dem Fokus ist nie ganz von festen Leisten, Bannern oder Chatfenstern verdeckt. Teilweise Verdeckung ist auf dieser Stufe erlaubt.",
            steps: [
                "Öffne eine Seite mit festem Kopf- oder Fußbereich, Cookie-Banner oder Chatfenster.",
                "Gehe mit der Tab-Taste durch die Seite, auch bis an den unteren Rand.",
                "Ist das Element mit dem Fokus immer zumindest zum Teil zu sehen?",
                "Wiederhole das bei 200 % Zoom, weil dann mehr überlagert wird.",
            ],
            title: "Der Fokus wird nicht ganz verdeckt",
        },
        en: {
            pass: "The element with focus is never fully covered by fixed bars, banners or chat windows. Partial covering is allowed at this level.",
            steps: [
                "Open a page with a fixed header or footer, a cookie banner or a chat window.",
                "Tab through the page, down to the bottom edge too.",
                "Is the element with focus always at least partly visible?",
                "Repeat at 200% zoom, because more gets overlaid then.",
            ],
            title: "The focused element is not fully covered",
        },
        id: "2.4.11",
        level: "AA",
        slug: "focus-not-obscured-minimum",
        topic: "keyboard",
    },
    {
        de: {
            pass: "Was bei Hover oder Fokus erscheint, lässt sich schließen (wenn es anderen Inhalt verdeckt), bleibt beim Darüberfahren stehen und verschwindet nicht von selbst. Tooltips, die der Browser selbst zeichnet, etwa aus dem title-Attribut, sind ausgenommen.",
            steps: [
                "Suche Elemente, die bei Hover oder Fokus etwas einblenden, zum Beispiel Tooltips und Untermenüs.",
                "Lässt sich der eingeblendete Inhalt mit Esc schließen, ohne den Zeiger oder den Fokus zu bewegen?",
                "Kannst du mit der Maus auf den eingeblendeten Inhalt fahren, ohne dass er verschwindet?",
                "Bleibt er sichtbar, bis du Zeiger oder Fokus wegbewegst oder ihn schließt?",
            ],
            title: "Zusatzinhalte bei Hover und Fokus bleiben bedienbar",
        },
        en: {
            pass: "What appears on hover or focus can be dismissed (if it covers other content), stays when you move onto it and does not disappear on its own. Tooltips the browser draws itself, such as from the title attribute, are excluded.",
            steps: [
                "Look for elements that show something on hover or focus, such as tooltips and submenus.",
                "Can the content be closed with Esc without moving the pointer or focus?",
                "Can you move the mouse onto the shown content without it disappearing?",
                "Does it stay visible until you move the pointer or focus away, or close it?",
            ],
            title: "Content that appears on hover or focus stays usable",
        },
        id: "1.4.13",
        level: "AA",
        slug: "content-on-hover-or-focus",
        topic: "keyboard",
    },
    {
        de: {
            pass: "Die vorgelesene Reihenfolge ergibt Sinn, so wie man die Seite sehen würde.",
            steps: [
                "Schalte VoiceOver (macOS: Cmd und F5) oder NVDA ein.",
                "Lies die Seite Element für Element von oben nach unten.",
                "Ergibt die vorgelesene Reihenfolge Sinn? Stehen Spalten, Karten und Tabellen nicht durcheinander?",
                "Alternativ: Zeige die Seite im Browser ohne Gestaltung an und lies sie so.",
            ],
            title: "Die Lesereihenfolge ist sinnvoll",
        },
        en: {
            pass: "The order in which the page is read aloud makes sense, as the page would look.",
            steps: [
                "Switch on VoiceOver (macOS: Cmd and F5) or NVDA.",
                "Read the page element by element from top to bottom.",
                "Does the spoken order make sense? Are columns, cards and tables not mixed up?",
                "Alternatively, show the page in the browser without styling and read it that way.",
            ],
            title: "The reading order makes sense",
        },
        id: "1.3.2",
        level: "A",
        slug: "meaningful-sequence",
        topic: "screen-reader",
    },
    {
        de: {
            pass: "Anweisungen verlassen sich nicht allein auf Form, Farbe, Größe, Lage oder Ton eines Elements.",
            steps: [
                "Lies Anleitungen, Formulare und Fehlermeldungen auf Hinweise wie „der runde Knopf“, „rechts oben“ oder „der rote Link“.",
                "Steht zusätzlich ein Name oder Text dabei, zum Beispiel „Schaltfläche Senden“?",
                "Würde die Anweisung ohne Sicht, ohne Farbwahrnehmung oder am Handy mit verschobenem Layout noch funktionieren?",
            ],
            title: "Anweisungen setzen keine Sinneswahrnehmung voraus",
        },
        en: {
            pass: "Instructions do not rely only on the shape, colour, size, position or sound of an element.",
            steps: [
                "Read guides, forms and error messages for hints like “the round button”, “top right” or “the red link”.",
                "Is there also a name or text, such as “Send button”?",
                "Would the instruction still work without sight, without colour perception, or on a phone with a shifted layout?",
            ],
            title: "Instructions do not rely on senses alone",
        },
        id: "1.3.3",
        level: "A",
        slug: "sensory-characteristics",
        topic: "screen-reader",
    },
    {
        de: {
            pass: "Wo es Überschriften und Beschriftungen gibt, beschreiben sie Thema oder Zweck: jede Überschrift ihren Abschnitt und jede Beschriftung, was einzutragen ist. Ob jedes Feld überhaupt eine Beschriftung hat, prüft 3.3.2.",
            steps: [
                "Rufe mit dem Screenreader die Überschriftenliste auf (VoiceOver: Rotor, NVDA: Elementliste).",
                "Beschreibt jede Überschrift den Abschnitt darunter?",
                "Rufe die Formularfelder auf: Sagt jede vorhandene Beschriftung, was einzutragen ist? Fehlt eine ganz, gehört das zu 3.3.2.",
                "Notiere vage Beschriftungen wie „Hier“ oder „Feld 1“ und doppelte, die ihre Gruppe nicht unterscheidet. Beschriftungen müssen nicht eindeutig sein.",
            ],
            title: "Vorhandene Überschriften und Beschriftungen sind aussagekräftig",
        },
        en: {
            pass: "Where headings and labels exist, they describe topic or purpose: each heading its section, and each label what to enter. Whether every field has a label at all is checked under 3.3.2.",
            steps: [
                "With the screen reader, open the list of headings (VoiceOver: rotor, NVDA: elements list).",
                "Does each heading describe the section below it?",
                "Open the form fields: does each existing label say what to enter? If one is missing altogether, that belongs to 3.3.2.",
                "Note vague labels such as “Here” or “Field 1”, and duplicates that their group does not tell apart. Labels do not have to be unique.",
            ],
            title: "Existing headings and labels are descriptive",
        },
        id: "2.4.6",
        level: "AA",
        slug: "headings-and-labels",
        topic: "screen-reader",
    },
    {
        de: {
            pass: "Rückmeldungen ohne Fokuswechsel, etwa Trefferzahlen, Speicherhinweise und Warenkorb-Meldungen, werden vom Screenreader vorgelesen.",
            steps: [
                "Schalte den Screenreader ein.",
                "Löse eine Aktion aus, die eine Rückmeldung zeigt, ohne den Fokus zu verschieben: eine Suche mit Trefferzahl, „In den Warenkorb gelegt“, ein Speicherhinweis oder eine Ladeanzeige.",
                "Wird die Meldung vorgelesen, ohne dass du erst zu ihr navigierst?",
                "Notiere Meldungen, die nur zu sehen, aber nicht zu hören sind.",
            ],
            title: "Statusmeldungen werden vorgelesen",
        },
        en: {
            pass: "Feedback that appears without a focus change, such as result counts, save notices and cart messages, is announced by the screen reader.",
            steps: [
                "Switch on the screen reader.",
                "Trigger an action that shows feedback without moving focus: a search with a result count, “Added to cart”, a save notice or a loading indicator.",
                "Is the message announced without you navigating to it first?",
                "Note messages that can be seen but not heard.",
            ],
            title: "Status messages are announced",
        },
        id: "4.1.3",
        level: "AA",
        slug: "status-messages",
        topic: "screen-reader",
    },
    {
        de: {
            pass: "Die Seite lässt sich im Hoch- und im Querformat nutzen. Nur wenn eine Ausrichtung wesentlich ist, darf sie vorgegeben sein.",
            steps: [
                "Öffne die Seite auf einem Handy oder Tablet, oder in den Entwicklerwerkzeugen des Browsers mit einem Gerät.",
                "Drehe das Gerät zwischen Hoch- und Querformat.",
                "Lässt sich der Inhalt in beiden Richtungen nutzen, ohne Hinweis wie „Bitte drehen“?",
            ],
            title: "Hoch- und Querformat funktionieren",
        },
        en: {
            pass: "The page can be used in portrait and in landscape. Only where one orientation is essential may it be fixed.",
            steps: [
                "Open the page on a phone or tablet, or in the browser's developer tools with a device.",
                "Rotate the device between portrait and landscape.",
                "Can the content be used in both orientations, without a notice such as “Please rotate”?",
            ],
            title: "Portrait and landscape both work",
        },
        id: "1.3.4",
        level: "AA",
        slug: "orientation",
        topic: "display",
    },
    {
        de: {
            pass: "Text steht als echter Text da, nicht als Bild. Ausgenommen sind Logos, Bilder von Text, die sich nach Wunsch anpassen lassen, und Fälle, in denen die Darstellung wesentlich ist.",
            steps: [
                "Suche Text, der als Bild dargestellt sein könnte: Banner, Schaltflächen, Überschriften.",
                "Versuche, den Text zu markieren. Lässt er sich nicht markieren, ist es vermutlich ein Bild.",
                "Sieh im Seitenquelltext nach, ob an der Stelle ein Bild statt Text steht.",
                "Könnte derselbe Text als echter Text gesetzt werden?",
            ],
            title: "Text steckt nicht in Bildern",
        },
        en: {
            pass: "Text is real text, not an image. Logos, images of text that can be customised to the reader's needs, and cases where the exact look is essential are excluded.",
            steps: [
                "Look for text that may be shown as an image: banners, buttons, headings.",
                "Try to select the text. If it cannot be selected, it is probably an image.",
                "Check the page source: is there an image where the text should be?",
                "Could the same text be set as real text?",
            ],
            title: "Text is not locked in images",
        },
        id: "1.4.5",
        level: "AA",
        slug: "images-of-text",
        topic: "display",
    },
    {
        automated: {
            de: "Die automatische Prüfung stellt die Fensterbreite auf 320 Pixel und meldet, wenn sich eine der ersten fünf Seiten der Auswahl dann seitlich scrollen lässt. Ob dabei Inhalt oder eine Funktion verloren geht, ob ein Bereich zu Recht in zwei Richtungen scrollt, etwa eine Tabelle oder eine Karte, und wie die Seite bei 400 Prozent Zoom auf dem Bildschirm wirkt, zeigt nur der Test von Hand.",
            en: "The automatic check sets the window width to 320 pixels and reports when one of the first five pages of the selection then scrolls sideways. Whether content or a function is lost, whether an area rightly scrolls in two directions, such as a table or a map, and how the page looks at 400 percent zoom on screen only the test by hand shows.",
        },
        de: {
            pass: "Bei 400 % Zoom (320 CSS-Pixel Breite) bleibt der Inhalt vollständig und bedienbar, ohne seitwärts scrollen zu müssen. Tabellen, Karten und Diagramme dürfen seitwärts scrollen.",
            steps: [
                "Öffne die Seite in einem Browserfenster mit etwa 1280 Pixeln Breite.",
                "Stelle den Zoom des Browsers auf 400 % (Strg und Plus, am Mac Cmd und Plus).",
                "Scrolle durch die Seite: Muss man für normalen Text seitwärts scrollen?",
                "Ist der Inhalt vollständig, ist nichts abgeschnitten und lässt sich das Menü bedienen?",
            ],
            title: "Bei 400 % Zoom bleibt alles nutzbar",
        },
        en: {
            pass: "At 400% zoom (320 CSS pixels wide) the content stays complete and usable without sideways scrolling. Tables, maps and charts may scroll sideways.",
            steps: [
                "Open the page in a browser window about 1280 pixels wide.",
                "Set the browser zoom to 400% (Ctrl and Plus, on a Mac Cmd and Plus).",
                "Scroll through the page: do you need to scroll sideways for normal text?",
                "Is the content complete, is nothing cut off, and can the menu be used?",
            ],
            title: "Everything stays usable at 400% zoom",
        },
        id: "1.4.10",
        level: "AA",
        slug: "reflow",
        topic: "display",
    },
    {
        de: {
            pass: "Was nötig ist, um ein Bedienelement oder seinen Zustand zu erkennen, und die wichtigen Teile von Grafiken heben sich mit mindestens 3 zu 1 von ihrer Umgebung ab. Ein Rand zählt nur, wenn sonst nichts, etwa ein Text oder ein Symbol, zeigt, dass es ein Bedienelement ist. Ausgenommen sind deaktivierte Elemente, Elemente, die der Browser unverändert selbst zeichnet, und Grafiken, deren genaue Darstellung für das, was sie zeigen, wesentlich ist.",
            steps: [
                "Sieh dir die Bedienelemente an: Eingabefelder, Schaltflächen, Schalter, Häkchenfelder und Symbole ohne Text.",
                "Frage bei jedem, woran man erkennt, dass es ein Bedienelement ist. Zeigt das schon ein Text oder ein Symbol, braucht sein Rand keinen Kontrast. Ist der Rand oder die Fläche das Einzige, das es zeigt, ist dieser Teil zu messen.",
                "Miss mit einem Kontrastprüfer den Kontrast dieses Teils zur Nachbarfarbe. Gefordert sind mindestens 3 zu 1.",
                "Prüfe Zustände wie ausgewählt, aktiv oder fokussiert: Was den Zustand zeigt, braucht ebenfalls 3 zu 1.",
                "Bei Symbolen und Diagrammen brauchen die Teile, die man zum Verstehen braucht, 3 zu 1, außer ihre genaue Darstellung ist wesentlich, etwa bei einem Markenzeichen.",
                "Ein Element, das unverändert so aussieht, wie der Browser es zeichnet, und ein deaktiviertes Element brauchen keinen Kontrast.",
            ],
            title: "Bedienelemente und wichtige Grafikteile sind gut erkennbar",
        },
        en: {
            pass: "What is needed to recognise a control or its state, and the important parts of graphics, stand out from their surroundings with at least 3 to 1. A border counts only when nothing else, such as a text or an icon, shows that it is a control. Disabled controls, controls drawn just as the browser draws them by default, and graphics whose particular look is essential to what they show are excluded.",
            steps: [
                "Look at the controls: input fields, buttons, switches, checkboxes and icons without text.",
                "For each one, ask how a person can tell that it is a control. If a text or an icon already shows it, its border needs no contrast. If the border or the fill is the only thing that shows it, that part is what to measure.",
                "With a contrast checker, measure the contrast of that part against the neighbouring colour. At least 3 to 1 is needed.",
                "Check states such as selected, active or focused: whatever shows the state needs 3 to 1 as well.",
                "For icons and charts, the parts needed to understand them need 3 to 1, unless their particular look is essential, as with a brand mark.",
                "A control that looks just as the browser draws it, and a disabled control, need no contrast.",
            ],
            title: "Controls and important parts of graphics are easy to recognise",
        },
        id: "1.4.11",
        level: "AA",
        slug: "non-text-contrast",
        topic: "display",
    },
    {
        de: {
            pass: "Jede Funktion, die Wischen, Zwei-Finger-Gesten oder Zeichnen nutzt, geht auch mit einfachem Tippen oder Klicken.",
            steps: [
                "Suche Funktionen mit Wischen, Zwei-Finger-Gesten, Zusammenziehen oder Zeichnen: Karten, Schieberegler, Karussells.",
                "Gibt es für jede einen einfachen Weg mit einem Tipp oder Klick, etwa Schaltflächen mit Plus und Minus oder Pfeilen?",
                "Prüfe das auch am Handy.",
            ],
            title: "Wisch- und Mehrfinger-Gesten haben eine Alternative",
        },
        en: {
            pass: "Every function that uses swiping, two-finger gestures or drawing also works with a simple tap or click.",
            steps: [
                "Look for functions that use swiping, two-finger gestures, pinching or drawing: maps, sliders, carousels.",
                "Is there a simple way for each with one tap or click, such as buttons with plus and minus or arrows?",
                "Check this on a phone too.",
            ],
            title: "Swipe and multi-finger gestures have an alternative",
        },
        id: "2.5.1",
        level: "A",
        slug: "pointer-gestures",
        topic: "pointer",
    },
    {
        de: {
            pass: "Eine Aktion wird nicht schon beim Herunterdrücken ausgelöst, oder sie lässt sich vor dem Abschluss abbrechen oder danach rückgängig machen, oder das Loslassen macht ihr Ergebnis wieder rückgängig.",
            steps: [
                "Drücke bei einer Schaltfläche oder einem Link die Maustaste, ohne loszulassen.",
                "Ziehe den Zeiger vom Element weg und lasse dort los.",
                "Wird die Aktion nicht ausgelöst? Das ist richtig.",
                "Wird sie schon beim Herunterdrücken ausgelöst, gibt es dann Abbrechen oder Rückgängig?",
                "Prüfe auch am Handy, ob ein Tippen mit Wegziehen die Aktion abbricht.",
            ],
            title: "Eine Aktion lässt sich vor dem Loslassen abbrechen",
        },
        en: {
            pass: "An action does not fire on the press alone, or it can be aborted before it completes or undone afterwards, or releasing reverses its outcome.",
            steps: [
                "On a button or link, press the mouse button and hold it.",
                "Move the pointer off the element and release there.",
                "Is the action not triggered? That is correct.",
                "If it fires on press, is there a cancel or an undo?",
                "On a phone, check whether touching and dragging away cancels the action.",
            ],
            title: "An action can be cancelled before release",
        },
        id: "2.5.2",
        level: "A",
        slug: "pointer-cancellation",
        topic: "pointer",
    },
    {
        de: {
            pass: "Funktionen, die durch Schütteln oder Kippen des Geräts ausgelöst werden, gibt es auch per Schaltfläche, und die Bewegungssteuerung lässt sich abschalten. Gibt es keine, trifft das Kriterium nicht zu.",
            steps: [
                "Gibt es Funktionen, die durch Schütteln oder Kippen des Geräts ausgelöst werden, etwa Rückgängig oder Scrollen?",
                "Wenn ja: Gibt es dieselbe Funktion auch über eine Schaltfläche?",
                "Lässt sich die Bewegungssteuerung abschalten?",
            ],
            title: "Schütteln und Kippen haben eine Alternative",
        },
        en: {
            pass: "Functions triggered by shaking or tilting the device are also available through a button, and the motion control can be switched off. If there are none, the criterion does not apply.",
            steps: [
                "Are there functions triggered by shaking or tilting the device, such as undo or scrolling?",
                "If so: is the same function also available through a button?",
                "Can the motion control be switched off?",
            ],
            title: "Shaking and tilting have an alternative",
        },
        id: "2.5.4",
        level: "A",
        slug: "motion-actuation",
        topic: "pointer",
    },
    {
        de: {
            pass: "Jede Funktion mit Ziehen lässt sich auch mit einem einzelnen Zeiger ohne Ziehen bedienen, etwa über Schaltflächen, einen Tipp auf die Leiste oder ein Eingabefeld. Ausgenommen sind Fälle, in denen Ziehen wesentlich ist, und Elemente, die der Browser selbst zeichnet.",
            steps: [
                "Suche Funktionen mit Ziehen: Sortieren, Schieberegler, Karte verschieben, Datei ablegen.",
                "Geht dasselbe mit einzelnen Klicks oder Tipps, ohne zu ziehen? Zum Beispiel mit Schaltflächen für Plus und Minus, einem Tipp auf die Leiste oder das Ziel, oder einem Eingabefeld für den Wert.",
                "Bei einer Reihenfolge: Gibt es Schaltflächen zum Hoch- und Runterschieben?",
                "Pfeiltasten allein genügen hier nicht, denn verlangt ist eine Möglichkeit mit einem einzelnen Zeiger, also mit Maus oder Finger.",
                "Bei Dateien: Gibt es eine Schaltfläche zum Auswählen?",
            ],
            title: "Ziehen hat eine Alternative",
        },
        en: {
            pass: "Every function that uses dragging also works with a single pointer without dragging, for example through buttons, a tap on the track or an input field. Cases where dragging is essential, and controls the browser draws itself, are excluded.",
            steps: [
                "Look for functions that use dragging: sorting, sliders, moving a map, dropping a file.",
                "Does the same work with single clicks or taps, without dragging? For example with plus and minus buttons, a tap on the track or the target, or an input field for the value.",
                "For an order: are there buttons to move an item up and down?",
                "Arrow keys alone are not enough here, because what is asked for is a way with a single pointer, that is a mouse or a finger.",
                "For files: is there a button to choose one?",
            ],
            title: "Dragging has an alternative",
        },
        id: "2.5.7",
        level: "AA",
        slug: "dragging-movements",
        topic: "pointer",
    },
    {
        de: {
            pass: "Jede Seite lässt sich auf mindestens zwei Wegen finden. Seiten, die Schritt eines Ablaufs sind, etwa einer Bestellung, sind ausgenommen.",
            steps: [
                "Prüfe, wie man eine Unterseite findet: Menü, Suche, Sitemap, Linkliste auf der Startseite, Verweise auf verwandte Seiten.",
                "Wähle ein paar Seiten und prüfe, ob es für jede mindestens zwei verschiedene Wege gibt.",
                "Lass Schritte eines Ablaufs wie eine Bestellung außen vor.",
            ],
            title: "Seiten lassen sich auf mehreren Wegen finden",
        },
        en: {
            pass: "Every page can be reached in at least two ways. Pages that are a step in a process, such as an order, are excluded.",
            steps: [
                "Check how a subpage can be found: menu, search, sitemap, link list on the home page, links to related pages.",
                "Pick a few pages and check that each has at least two different ways in.",
                "Leave out steps of a process such as an order.",
            ],
            title: "Pages can be found in more than one way",
        },
        id: "2.4.5",
        level: "AA",
        slug: "multiple-ways",
        topic: "navigation",
    },
    {
        de: {
            pass: "Hauptmenü, Fußbereich und Suche stehen auf allen Seiten in derselben relativen Reihenfolge, zusätzliche Punkte dazwischen sind erlaubt. Was die Person selbst ändert, etwa ein eingeklapptes Menü, zählt nicht.",
            steps: [
                "Vergleiche auf drei bis fünf verschiedenen Seiten das Hauptmenü, den Fußbereich und die Suche.",
                "Stehen die gemeinsamen Menüpunkte in derselben Reihenfolge? Ein zusätzlicher Punkt dazwischen ist in Ordnung.",
                "Prüfe auch mit der Tab-Taste, ob die Reihenfolge dieselbe ist.",
            ],
            title: "Die Navigation ist auf allen Seiten gleich",
        },
        en: {
            pass: "Main menu, footer and search appear in the same relative order on all pages, and extra items in between are allowed. What the person changes themselves, such as a collapsed menu, does not count.",
            steps: [
                "On three to five different pages, compare the main menu, the footer and the search.",
                "Are the shared menu items in the same order? An extra item in between is fine.",
                "Also check with the Tab key that the order is the same.",
            ],
            title: "Navigation is the same on every page",
        },
        id: "3.2.3",
        level: "AA",
        slug: "consistent-navigation",
        topic: "navigation",
    },
    {
        de: {
            pass: "Elemente mit gleicher Funktion haben auf allen Seiten denselben Namen, dasselbe Symbol und dieselbe Beschriftung, auch für den Screenreader.",
            steps: [
                "Suche Elemente, die auf mehreren Seiten dasselbe tun: Suche, Warenkorb, Drucken, Anmelden, Kontakt.",
                "Heißen sie überall gleich und sehen sie überall gleich aus?",
                "Lass sie dir mit dem Screenreader vorlesen: Ist auch der vorgelesene Name derselbe?",
            ],
            title: "Gleiche Funktionen heißen überall gleich",
        },
        en: {
            pass: "Elements with the same function have the same name, icon and label on all pages, also for the screen reader.",
            steps: [
                "Look for elements that do the same on several pages: search, cart, print, sign in, contact.",
                "Are they called the same and do they look the same everywhere?",
                "Have the screen reader read them out: is the spoken name the same too?",
            ],
            title: "The same function has the same name everywhere",
        },
        id: "3.2.4",
        level: "AA",
        slug: "consistent-identification",
        topic: "navigation",
    },
    {
        de: {
            pass: "Kontaktdaten, Kontaktformular, Chat, Hilfelink und Ähnliches stehen auf allen Seiten an derselben Stelle im Verhältnis zum übrigen Inhalt. Gibt es kein Hilfeangebot, trifft das Kriterium nicht zu.",
            steps: [
                "Suche Hilfeangebote: Kontaktdaten, Kontaktformular, Chat, Hilfe- oder FAQ-Link.",
                "Vergleiche drei bis fünf Seiten, zum Beispiel Startseite, eine Kategorie und den Warenkorb.",
                "Steht das Hilfeangebot überall an derselben Stelle im Verhältnis zum übrigen Inhalt, also in derselben Reihenfolge?",
                "Prüfe die Reihenfolge mit der Tab-Taste.",
            ],
            title: "Hilfe steht überall an derselben Stelle",
        },
        en: {
            pass: "Contact details, contact form, chat, help link and the like are in the same place relative to the other content on all pages. If there is no help offer, the criterion does not apply.",
            steps: [
                "Look for help offers: contact details, contact form, chat, help or FAQ link.",
                "Compare three to five pages, such as the home page, a category and the cart.",
                "Is the help offer in the same place relative to the other content on every page, in the same order?",
                "Check the order with the Tab key.",
            ],
            title: "Help sits in the same place everywhere",
        },
        id: "3.2.6",
        level: "A",
        slug: "consistent-help",
        topic: "navigation",
    },
    {
        de: {
            pass: "Dass ein Element den Fokus bekommt, löst nichts Unerwartetes aus, weder Absenden noch Seitenwechsel noch ein Popup.",
            steps: [
                "Gehe mit der Tab-Taste durch alle Felder, Links und Schaltflächen.",
                "Löst allein der Fokus etwas aus: Absenden, Seitenwechsel, ein Popup, ein Sprung des Fokus?",
                "Notiere solche Stellen.",
            ],
            title: "Fokus löst nichts von allein aus",
        },
        en: {
            pass: "Moving focus to an element triggers nothing unexpected: no submit, no page change, no popup.",
            steps: [
                "Tab through all fields, links and buttons.",
                "Does focus alone trigger anything: a submit, a page change, a popup, a jump of focus?",
                "Note such places.",
            ],
            title: "Focus alone triggers nothing",
        },
        id: "3.2.1",
        level: "A",
        slug: "on-focus",
        topic: "forms",
    },
    {
        de: {
            pass: "Eine Eingabe verändert die Seite nicht unerwartet. Passiert etwas automatisch, steht das vorher da.",
            steps: [
                "Ändere in einem Formular eine Auswahl, einen Schalter, ein Häkchen und einen Text, ohne abzusenden.",
                "Passiert etwas Unerwartetes: die Seite lädt neu, das Formular wird abgeschickt, der Fokus springt?",
                "Wenn etwas automatisch passiert: Wird vorher darauf hingewiesen?",
            ],
            title: "Eingaben lösen nichts Unerwartetes aus",
        },
        en: {
            pass: "An input does not change the page unexpectedly. If something happens automatically, it says so beforehand.",
            steps: [
                "In a form, change a selection, a switch, a checkbox and a text, without submitting.",
                "Does anything unexpected happen: the page reloads, the form is sent, focus jumps?",
                "If something happens automatically: is that stated beforehand?",
            ],
            title: "Input triggers nothing unexpected",
        },
        id: "3.2.2",
        level: "A",
        slug: "on-input",
        topic: "forms",
    },
    {
        de: {
            pass: "Ein Fehler wird im Text benannt, mit dem betroffenen Feld, und ist nicht nur an einer roten Farbe zu erkennen.",
            steps: [
                "Sende ein Formular absichtlich leer oder falsch ausgefüllt ab.",
                "Wird jeder Fehler in Text benannt und nennt die Meldung das betroffene Feld, nicht nur eine rote Farbe?",
                "Prüfe mit dem Screenreader, ob der Fehlertext erreichbar ist, etwa am Feld oder in einer Meldung.",
            ],
            title: "Fehler werden im Text benannt",
        },
        en: {
            pass: "An error is named in text, with the field it concerns, and is not shown by a red colour alone.",
            steps: [
                "Submit a form on purpose empty or filled in wrongly.",
                "Is each error named in text, and does the message name the field, not just a red colour?",
                "Check with the screen reader that the error text can be reached, for example at the field or in a message.",
            ],
            title: "Errors are named in text",
        },
        id: "3.3.1",
        level: "A",
        slug: "error-identification",
        topic: "forms",
    },
    {
        de: {
            pass: "Wo bekannt, nennt die Meldung, wie es richtig geht: Format, Beispiel oder erlaubte Werte. Aus Sicherheitsgründen muss sie nicht verraten, welcher Teil einer Anmeldung falsch war.",
            steps: [
                "Gib falsche Daten ein: eine E-Mail-Adresse ohne @, ein ungültiges Datum, eine zu kurze Nummer.",
                "Sagt die Meldung, was richtig wäre, etwa das Format, ein Beispiel oder die erlaubten Werte?",
                "Bei der Anmeldung darf die Meldung aus Sicherheitsgründen allgemein bleiben.",
            ],
            title: "Fehlermeldungen nennen eine Lösung",
        },
        en: {
            pass: "Where known, the message says how to get it right: format, example or allowed values. For security it need not reveal, for instance, which part of a sign-in was wrong.",
            steps: [
                "Enter wrong data: an email address without @, an invalid date, a number that is too short.",
                "Does the message say what would be right, such as the format, an example or the allowed values?",
                "For sign-in, the message may stay general for security.",
            ],
            title: "Error messages suggest a fix",
        },
        id: "3.3.3",
        level: "AA",
        slug: "error-suggestion",
        topic: "forms",
    },
    {
        de: {
            pass: "Bei Vorgängen, die rechtlich oder finanziell binden, Daten ändern oder löschen, die die Person selbst ändern oder löschen kann, oder Testantworten abgeben, gilt mindestens eines: Man kann sie rückgängig machen, die Eingaben werden geprüft und lassen sich korrigieren, oder es gibt eine Zusammenfassung zum Prüfen, Korrigieren und Bestätigen vor dem endgültigen Absenden.",
            steps: [
                "Wähle Abläufe, die rechtlich oder finanziell binden, Daten ändern oder löschen, die die Person selbst ändern oder löschen kann, oder Testantworten abgeben: Bestellung, Buchung, Vertrag, das eigene Konto löschen, eine Prüfung abgeben.",
                "Prüfe, ob einer dieser drei Wege besteht: Man kann es rückgängig machen, zum Beispiel widerrufen oder stornieren.",
                "Oder die Eingaben werden geprüft, und man kann sie korrigieren.",
                "Oder es gibt eine Zusammenfassung zum Prüfen, Korrigieren und Bestätigen, bevor es endgültig ist.",
            ],
            title: "Verbindliche Vorgänge lassen sich prüfen und zurücknehmen",
        },
        en: {
            pass: "For actions that create a legal commitment or a payment, that change or delete data the person can change or delete themselves, or that submit test answers, at least one holds: they can be undone, the input is checked and can be corrected, or there is a summary to review, correct and confirm before it is final.",
            steps: [
                "Pick processes that bind legally or financially, change or delete data the person can change or delete themselves, or submit test answers: order, booking, contract, deleting your own account, handing in a test.",
                "Check that one of these three exists: it can be undone, for example revoked or cancelled.",
                "Or the input is checked and can be corrected.",
                "Or there is a summary to review, correct and confirm before it is final.",
            ],
            title: "Binding actions can be checked and undone",
        },
        id: "3.3.4",
        level: "AA",
        slug: "error-prevention-legal-financial-data",
        topic: "forms",
    },
    {
        de: {
            pass: "Angaben, die schon im selben Ablauf gemacht wurden, werden vorausgefüllt oder zur Auswahl angeboten. Ausnahmen sind Sicherheit, etwa die Wiederholung eines Passworts, und Fälle, in denen es wesentlich ist.",
            steps: [
                "Gehe einen mehrstufigen Ablauf durch: Bestellung, Anmeldung, Buchung.",
                "Wird eine Angabe, die du schon gemacht hast, etwa Adresse oder E-Mail, erneut verlangt?",
                "Wenn ja: Ist sie vorausgefüllt oder auswählbar, zum Beispiel „Lieferadresse wie Rechnungsadresse“?",
                "Ausgenommen ist, was aus Sicherheitsgründen oder aus einem wesentlichen Grund wiederholt werden muss.",
            ],
            title: "Bekannte Angaben werden nicht erneut verlangt",
        },
        en: {
            pass: "Details already given in the same process are filled in or offered for selection. Exceptions are security, such as repeating a password, and cases where it is essential.",
            steps: [
                "Go through a multi-step process: order, sign-up, booking.",
                "Is a detail you have already given, such as address or email, asked for again?",
                "If so: is it filled in or selectable, for example “delivery address same as billing address”?",
                "Excluded is what must be repeated for security or for an essential reason.",
            ],
            title: "Known details are not asked for again",
        },
        id: "3.3.7",
        level: "A",
        slug: "redundant-entry",
        topic: "forms",
    },
    {
        de: {
            pass: "Die Anmeldung verlangt keinen Gedächtnis- oder Rätseltest ohne Alternative: Einfügen und Passwortmanager sind erlaubt, oder es gibt einen anderen Weg. Ohne Anmeldung trifft das Kriterium nicht zu.",
            steps: [
                "Gehe den Anmeldeablauf durch, falls es einen gibt.",
                "Muss man sich etwas merken oder abtippen: Passwort, einen Code aus einem Bild, ein Rätsel?",
                "Wenn ja: Lassen sich Einfügen und ein Passwortmanager nutzen, oder gibt es einen anderen Weg wie einen Link per Mail oder einen Passkey?",
                "Bei einem Rätsel oder Captcha: Gibt es eine Alternative? Das Erkennen von Gegenständen oder eigener Inhalte ist erlaubt.",
            ],
            title: "Die Anmeldung braucht keinen Gedächtnis- oder Rätseltest",
        },
        en: {
            pass: "Signing in does not require a memory or puzzle test without an alternative: pasting and password managers work, or there is another way. Without a sign-in, the criterion does not apply.",
            steps: [
                "Go through the sign-in flow, if there is one.",
                "Do you have to remember or retype something: a password, a code from an image, a puzzle?",
                "If so: do pasting and a password manager work, or is there another way such as a link by mail or a passkey?",
                "For a puzzle or captcha: is there an alternative? Recognising objects or your own content is allowed.",
            ],
            title: "Signing in needs no memory or puzzle test",
        },
        id: "3.3.8",
        level: "AA",
        slug: "accessible-authentication-minimum",
        topic: "forms",
    },
    {
        automated: {
            de: "Die automatische Prüfung findet scrollbare Bereiche, Frames und Bildkarten, die sich nicht mit der Tastatur erreichen lassen. Auf den ersten fünf Seiten der Auswahl geht sie außerdem mit der Tab-Taste durch die Seite und nennt sichtbare Elemente, die wie Bedienelemente aussehen und nie den Fokus erhalten, etwa ein `div` mit Klick-Handler ohne `tabindex`. Das ist eine Beobachtung, die eine Person bestätigt, und sie gilt nur, wenn der Durchgang die ganze Reihenfolge erreicht hat. Alles andere zeigt nur der Test von Hand.",
            en: "The automatic check finds scrollable regions, frames and image maps that the keyboard cannot reach. On the first five pages of the selection it also tabs through the page and names visible elements that look like controls and never receive focus, such as a `div` with a click handler and no `tabindex`. That is an observation a person confirms, and it applies only when the walk reached the whole order. Everything else only the test by hand shows.",
        },
        de: {
            pass: "Alles, was sich mit der Maus bedienen lässt, geht auch allein mit der Tastatur, und nichts verlangt eine bestimmte Tippgeschwindigkeit. Ausgenommen ist, was vom Weg der Handbewegung abhängt, etwa freihändiges Zeichnen oder eine Unterschrift.",
            steps: [
                "Lege die Maus beiseite und gehe nur mit der Tastatur durch die Seite: Tab und Umschalt und Tab zum Weitergehen, Enter und Leertaste zum Auslösen.",
                "Erreichst du jeden Link, jede Schaltfläche und jedes Feld, auch in Menüs, Dialogen und eingebetteten Teilen?",
                "Lassen sich Menüs, Reiter, Schieberegler und Auswahllisten mit der Tastatur bedienen, also mit Pfeiltasten, Tab, Enter oder der Leertaste, je nachdem, wie das Element gebaut ist?",
                "Achte auf Dinge, die nur bei Mausberührung erscheinen oder nur auf einen Klick reagieren, etwa Untermenüs oder angeklickte Flächen ohne Schaltfläche.",
                "Musste eine Taste in einem bestimmten Tempo oder mehrfach schnell gedrückt werden? Dann ist das ein Fehler.",
            ],
            title: "Alles lässt sich mit der Tastatur bedienen",
        },
        en: {
            pass: "Everything that can be done with the mouse can also be done with the keyboard alone, and nothing asks for a particular typing speed. Excluded is input whose meaning lies in the route the hand takes, such as freehand drawing or a signature.",
            steps: [
                "Put the mouse aside and go through the page with the keyboard only: Tab and Shift and Tab to move on, Enter and Space to trigger.",
                "Can you reach every link, button and field, also in menus, dialogs and embedded parts?",
                "Can menus, tabs, sliders and select lists be used with the keyboard, that is with arrow keys, Tab, Enter or Space, depending on how the element is built?",
                "Watch for things that only appear on mouse hover or only react to a click, such as submenus or clickable areas without a button.",
                "Did a key have to be pressed at a certain pace or several times quickly? If so, that is a failure.",
            ],
            title: "Everything can be operated with the keyboard",
        },
        id: "2.1.1",
        level: "A",
        slug: "keyboard",
        topic: "keyboard",
    },
    {
        automated: {
            de: "Die automatische Prüfung kontrolliert Listen, Definitionslisten, Tabellenstrukturen und die Beziehungen von ARIA-Rollen. Ob Überschriften, Gruppen und Beschriftungen den Inhalt richtig abbilden, kontrolliert sie nicht.",
            en: "The automatic check looks at lists, definition lists, table structures and the relationships of ARIA roles. It does not check whether headings, groups and labels reflect the content correctly.",
        },
        de: {
            pass: "Die Struktur, die man sieht, steckt auch im Code: Überschriften, Listen, Tabellen, Beschriftungen und Gruppen werden vom Screenreader als solche vorgelesen.",
            steps: [
                "Schalte den Screenreader ein und rufe die Überschriftenliste auf. Entspricht sie dem, was auf der Seite als Überschrift aussieht?",
                "Ist etwas nur groß und fett gesetzt und taucht nicht in der Liste auf? Das ist keine Überschrift im Code.",
                "Lass dir Listen und Tabellen vorlesen: Werden sie als Liste oder Tabelle angesagt, und nennt der Screenreader beim Lesen einer Zelle die zugehörige Überschrift?",
                "Gehe durch ein Formular: Wird zu jedem Feld seine Beschriftung genannt, und zu Gruppen von Optionsfeldern die gemeinsame Frage?",
                "Vergleiche, was du siehst, mit dem, was du hörst. Dass der Screenreader eine Betonung nicht ansagt, ist kein Fehler. Ein Fehler liegt vor, wenn etwas nur durch sein Aussehen erkennbar ist, ohne Auszeichnung im Code und ohne Hinweis im Text.",
            ],
            title: "Die Struktur der Seite steckt auch im Code",
        },
        en: {
            pass: "The structure you can see is also in the code: headings, lists, tables, labels and groups are read out by the screen reader as such.",
            steps: [
                "Switch on the screen reader and open the list of headings. Does it match what looks like a heading on the page?",
                "Is something only set large and bold and missing from the list? That is not a heading in the code.",
                "Have lists and tables read out: are they announced as a list or a table, and does the screen reader name the matching header when reading a cell?",
                "Go through a form: is each field's label read, and for groups of radio buttons the question they share?",
                "Compare what you see with what you hear. A screen reader not announcing an emphasis is not a failure. It is a failure when something can only be told by its looks, with no markup in the code and no cue in the text.",
            ],
            title: "The structure of the page is also in the code",
        },
        id: "1.3.1",
        level: "A",
        slug: "info-and-relationships",
        topic: "screen-reader",
    },
    {
        automated: {
            de: "Die automatische Prüfung kontrolliert viele ARIA-Regeln: erlaubte Attribute, Namen von Schaltflächen und Feldern und die Pflichtangaben von Rollen. Selbst gebaute Bedienelemente bleiben dem Test von Hand.",
            en: "The automatic check looks at many ARIA rules: allowed attributes, names of buttons and fields, and the required properties of roles. Controls built from scratch are left to the test by hand.",
        },
        de: {
            pass: "Jedes Bedienelement hat einen Namen und eine Rolle, und Zustände wie geöffnet, ausgewählt oder angehakt werden mit angesagt und ändern sich hörbar mit.",
            steps: [
                "Suche selbst gebaute Bedienelemente: Aufklappmenüs, Reiter, Akkordeons, Schalter, eigene Auswahllisten, Schieberegler.",
                "Gehe mit dem Screenreader auf jedes: Nennt er einen sinnvollen Namen und die Art des Elements, etwa Schaltfläche, Reiter oder Schalter?",
                "Löse es aus: Wird der neue Zustand angesagt, etwa aufgeklappt, ausgewählt oder eingeschaltet?",
                "Bei einem Wert, den man einstellt, etwa einem Schieberegler: Wird der aktuelle Wert genannt und ändert er sich mit?",
                "Normale Schaltflächen, Links und Felder des Browsers sind meist in Ordnung. Genauer hinsehen muss man bei allem, was aus Teilen ohne eigene Rolle gebaut ist.",
            ],
            title: "Bedienelemente haben Name, Rolle und Zustand",
        },
        en: {
            pass: "Every control has a name and a role, and states such as open, selected or checked are announced and change audibly with use.",
            steps: [
                "Look for controls built from scratch: dropdown menus, tabs, accordions, switches, custom select lists, sliders.",
                "Move to each one with the screen reader: does it say a meaningful name and the kind of element, such as button, tab or switch?",
                "Trigger it: is the new state announced, such as expanded, selected or on?",
                "For a value you set, such as a slider: is the current value named and does it change with use?",
                "Ordinary buttons, links and fields of the browser are usually fine. Look closer at anything made of parts that have no role of their own.",
            ],
            title: "Controls have a name, a role and a state",
        },
        id: "4.1.2",
        level: "A",
        slug: "name-role-value",
        topic: "screen-reader",
    },
    {
        automated: {
            de: "Die automatische Prüfung kontrolliert nur, ob die Seite das Vergrößern im Browser zulässt (meta viewport). Ob dabei nichts verloren geht, zeigt nur der Test von Hand.",
            en: "The automatic check only looks at whether the page allows zooming in the browser (meta viewport). Whether nothing is lost when zooming only the test by hand shows.",
        },
        de: {
            pass: "Der Text lässt sich im Browser auf 200 Prozent vergrößern, ohne dass Inhalt oder Funktion verloren gehen. Untertitel und Bilder von Text sind ausgenommen.",
            steps: [
                "Vergrößere die Seite mit dem normalen Zoom des Browsers auf 200 Prozent, mit Strg und Plus, am Mac mit Cmd und Plus.",
                "Gehe durch die Seite: Ist Text abgeschnitten, verdeckt oder liegt er über anderem?",
                "Lassen sich alle Funktionen noch bedienen, etwa das Menü, Formulare und Schaltflächen?",
                "Prüfe auch Seiten mit festen Leisten und eingeblendeten Fenstern.",
            ],
            title: "Text lässt sich auf 200 Prozent vergrößern",
        },
        en: {
            pass: "The text can be enlarged to 200 percent in the browser without losing content or function. Captions and images of text are excluded.",
            steps: [
                "Zoom the page to 200 percent with the normal page zoom of the browser, with Ctrl and Plus, on a Mac with Cmd and Plus.",
                "Go through the page: is text cut off, covered or lying over other things?",
                "Can all functions still be used, such as the menu, forms and buttons?",
                "Check pages with fixed bars and pop-up windows too.",
            ],
            title: "Text can be enlarged to 200 percent",
        },
        id: "1.4.4",
        level: "AA",
        slug: "resize-text",
        topic: "display",
    },
    {
        automated: {
            de: "Die automatische Prüfung findet Abstände, die im style-Attribut mit !important gesetzt sind. Außerdem vergrößert sie auf den ersten fünf Seiten der Auswahl Zeilenhöhe, Absatzabstand, Buchstabenabstand und Wortabstand und meldet Text, der danach abgeschnitten wird. Ob dabei Inhalt fehlt und ob Beschriftungen, feste Leisten, Menüs und Karten noch bedienbar sind, zeigt nur der Test von Hand.",
            en: "The automatic check finds spacing set in the style attribute with !important. It also raises line height, paragraph spacing, letter spacing and word spacing on the first five pages of the selection, and reports text that is cut off afterwards. Whether content is missing and whether labels, fixed bars, menus and cards can still be used only the test by hand shows.",
        },
        de: {
            pass: "Wenn die Zeilenhöhe auf mindestens das 1,5-Fache der Schriftgröße, der Absatzabstand auf mindestens das Doppelte, der Buchstabenabstand auf mindestens 0,12 und der Wortabstand auf mindestens 0,16 gesetzt werden, geht kein Inhalt und keine Funktion verloren. Ausgenommen sind Sprachen und Schriften, die eine dieser Eigenschaften nicht nutzen.",
            steps: [
                "Setze mit einer Browser-Erweiterung für Textabstände oder in den Entwicklerwerkzeugen vier Werte: Zeilenhöhe 1,5, Absatzabstand das Doppelte der Schriftgröße, Buchstabenabstand 0,12 und Wortabstand 0,16 der Schriftgröße.",
                "Gehe durch die Seite: Ist Text abgeschnitten, verdeckt oder liegt er über anderem?",
                "Sind Beschriftungen von Schaltflächen und Feldern noch vollständig lesbar?",
                "Prüfe feste Leisten, Menüs und Karten, denn dort bleibt am ehesten etwas hängen.",
            ],
            title: "Größere Textabstände zerstören nichts",
        },
        en: {
            pass: "When the line spacing is raised to 1.5 of the type size, the gap after paragraphs to 2, the letter spacing to 0.12 and the word spacing to 0.16 of it, no content and no function is lost. Writing systems that have no use for one of these properties are excluded.",
            steps: [
                "With a browser extension for text spacing or in the developer tools, set four values: line height 1.5, paragraph spacing twice the font size, letter spacing 0.12 and word spacing 0.16 of the font size.",
                "Go through the page: is text cut off, covered or lying over other things?",
                "Are the labels of buttons and fields still fully readable?",
                "Check fixed bars, menus and cards, because that is where something is most likely to get stuck.",
            ],
            title: "Larger text spacing breaks nothing",
        },
        id: "1.4.12",
        level: "AA",
        slug: "text-spacing",
        topic: "display",
    },
    {
        automated: {
            de: "Die automatische Prüfung findet nur Seiten, die sich per meta refresh selbst neu laden oder weiterleiten. Zeitlimits in Sitzungen und Formularen findet sie nicht.",
            en: "The automatic check only finds pages that reload or redirect themselves with a meta refresh. It does not find time limits in sessions and forms.",
        },
        de: {
            pass: "Für jedes Zeitlimit gilt mindestens eines: Es lässt sich abschalten, auf mindestens das Zehnfache einstellen, oder die Person wird vor dem Ablauf gewarnt, hat mindestens 20 Sekunden Zeit, mit einer einfachen Handlung zu verlängern, und kann das mindestens zehnmal tun. Echtzeit-Vorgänge, wesentliche Limits und Limits über 20 Stunden sind ausgenommen.",
            steps: [
                "Suche Zeitlimits: automatisches Abmelden, ablaufende Warenkörbe oder Reservierungen, Countdowns, Formulare mit Zeitvorgabe.",
                "Warte ein Limit ab oder lies in den Einstellungen und Hinweisen nach, wie lang es ist.",
                "Kommt vor dem Ablauf eine Warnung, und bleiben danach mindestens 20 Sekunden, um mit einem Klick oder einer Taste zu verlängern?",
                "Lässt sich das Verlängern mindestens zehnmal wiederholen? Oder lässt sich das Limit abschalten oder auf mindestens das Zehnfache einstellen?",
                "Ausgenommen sind Echtzeit-Vorgänge wie eine Auktion, wesentliche Limits und Limits von mehr als 20 Stunden.",
            ],
            title: "Zeitlimits lassen sich abschalten, einstellen oder verlängern",
        },
        en: {
            pass: "For every time limit at least one holds: it can be switched off, adjusted to at least ten times its length, or the person is warned before it runs out, is given 20 seconds or more to prolong it with one simple action, and can prolong it at least ten times. Real-time events, essential limits and limits over 20 hours are excluded.",
            steps: [
                "Look for time limits: automatic sign-out, expiring carts or reservations, countdowns, forms with a time allowance.",
                "Wait out a limit, or read in the settings and notices how long it is.",
                "Does a warning come before it runs out, and is there then a window of 20 seconds or more to prolong it with a click or a key?",
                "Can the extension be repeated at least ten times? Or can the limit be switched off or adjusted to at least ten times its length?",
                "Real-time events such as an auction, essential limits and limits of more than 20 hours are excluded.",
            ],
            title: "Time limits can be switched off, adjusted or extended",
        },
        id: "2.2.1",
        level: "A",
        slug: "timing-adjustable",
        topic: "time",
    },
    {
        automated: {
            de: "Die automatische Prüfung findet nur die Elemente blink und marquee. Karussells, automatisch laufende Animationen und sich selbst aktualisierende Anzeigen findet sie nicht.",
            en: "The automatic check only finds the blink and marquee elements. It does not find carousels, animations that start by themselves or displays that update on their own.",
        },
        de: {
            pass: "Was von allein zu laufen, zu blinken oder zu scrollen beginnt, länger als fünf Sekunden dauert und neben anderem Inhalt steht, lässt sich einfrieren, beenden oder ausblenden. Anzeigen, die sich selbst aktualisieren, haben ebenfalls so eine Bedienmöglichkeit, oder die Häufigkeit lässt sich einstellen. Bewegung, ohne die eine Aktivität nicht funktioniert, ist ausgenommen.",
            steps: [
                "Suche Bewegung, die ohne dein Zutun beginnt: Karussells, laufende Texte, Animationen, Hintergrundvideos, Laufbänder.",
                "Dauert sie länger als fünf Sekunden, und steht sie neben anderem Inhalt, den man lesen will?",
                "Gibt es dann eine Schaltfläche zum Einfrieren, Beenden oder Ausblenden, die sich mit der Tastatur erreichen lässt?",
                "Suche Anzeigen, die sich selbst erneuern, wie Tickerzeilen, Kurse oder Zähler: Lassen sie sich einfrieren, oder lässt sich einstellen, wie oft sie sich erneuern?",
                "Ausgenommen ist Bewegung, ohne die eine Aktivität nicht funktionieren würde.",
            ],
            title: "Selbstlaufende Bewegung lässt sich anhalten",
        },
        en: {
            pass: "Anything that starts moving, flashing on and off or scrolling on its own, keeps going for longer than five seconds and appears beside other content has a control to freeze it, end it or hide it. Displays that refresh themselves have such a control too, or the refresh rate can be set. Movement that an activity needs in order to work is excluded.",
            steps: [
                "Look for motion that begins without any action by you: carousels, running text, animations, background videos, tickers.",
                "Does it keep going for more than five seconds, next to other content people want to read?",
                "If so, is there a button to freeze it, end it or hide it, reachable with the keyboard?",
                "Look for displays that refresh themselves, such as ticker lines, rates or counters: can they be frozen, or can the refresh rate be set?",
                "Motion that an activity cannot work without is excluded.",
            ],
            title: "Movement that starts by itself can be paused",
        },
        id: "2.2.2",
        level: "A",
        slug: "pause-stop-hide",
        topic: "time",
    },
    {
        automated: {
            de: "Die automatische Prüfung kontrolliert nur, ob Links und Bereiche von Bildkarten überhaupt einen Namen haben. Ob der Name das Ziel beschreibt, zeigt nur der Test von Hand.",
            en: "The automatic check only looks at whether links and image map areas have a name at all. Whether the name describes the target only the test by hand shows.",
        },
        de: {
            pass: "Der Zweck jedes Links geht aus dem Linktext hervor, oder aus dem Linktext zusammen mit seiner Umgebung: demselben Satz, dem Absatz, dem Listenpunkt, der Tabellenzelle mit ihrer Überschrift oder der Überschrift darüber. Ausgenommen ist, was für alle mehrdeutig wäre.",
            steps: [
                "Rufe mit dem Screenreader die Liste der Links auf oder lies die Linktexte der Seite durch.",
                "Sagt jeder Linktext, wohin er führt oder was er auslöst? Texte wie „hier“, „mehr“ oder „weiterlesen“ sagen es allein nicht.",
                "Bei solchen Texten: Wird der Zweck aus dem Satz, dem Absatz, dem Listenpunkt, der Tabellenzelle mit ihrer Überschrift oder der Überschrift darüber klar?",
                "Haben Links mit demselben Text verschiedene Ziele? Das ist nur ein Fehler, wenn ihre Umgebung sie nicht unterscheidet.",
                "Prüfe Links, die nur aus einem Symbol oder Bild bestehen: Hat das Bild einen Text, der das Ziel nennt?",
            ],
            title: "Der Zweck jedes Links ist erkennbar",
        },
        en: {
            pass: "What every link is for is clear from its text, or from its text together with its surroundings: the same sentence, the paragraph, the list item, the table cell with its header, or the heading above. What would be unclear to everyone is excluded.",
            steps: [
                "With the screen reader, open the list of links, or read the link texts of the page.",
                "Does each link text say where it leads or what it triggers? Texts such as “here”, “more” or “read on” do not say it alone.",
                "For such texts: does the purpose become clear from the sentence, the paragraph, the list item, the table cell with its header or the heading above?",
                "Do links with the same text have different targets? That is a failure only when their surroundings do not tell them apart.",
                "Check links that consist only of an icon or an image: does the image have a text that names the target?",
            ],
            title: "The purpose of every link is clear",
        },
        id: "2.4.4",
        level: "A",
        slug: "link-purpose-in-context",
        topic: "navigation",
    },
    {
        automated: {
            de: "Die automatische Prüfung meldet nur Felder mit mehreren Beschriftungen zur Prüfung von Hand. Ob jedes Feld eine Beschriftung und die nötigen Hinweise hat, zeigt nur der Test von Hand.",
            en: "The automatic check only flags fields with several labels for review by hand. Whether every field has a label and the instructions it needs only the test by hand shows.",
        },
        de: {
            pass: "Jedes Feld, in das etwas einzugeben ist, hat eine sichtbare Beschriftung oder Anweisung. Pflichtangaben und erwartete Formate stehen schon vor der Eingabe da.",
            steps: [
                "Gehe durch ein Formular: Hat jedes Feld eine sichtbare Beschriftung, die dauerhaft stehen bleibt und nicht nur als Platzhalter im Feld steht?",
                "Sind Pflichtfelder gekennzeichnet, bevor man das Formular absendet?",
                "Wird ein erwartetes Format vorher genannt, etwa bei Datum, Telefonnummer oder Passwortregeln?",
                "Gehören mehrere Felder oder Optionen zu einer Frage? Steht sie als gemeinsame Beschriftung oder Gruppenüberschrift dabei?",
                "Lies die Beschriftungen mit dem Screenreader: Gehört zu jedem Feld die richtige?",
            ],
            title: "Jedes Eingabefeld hat Beschriftung und Hinweise",
        },
        en: {
            pass: "Every field that asks for input has a visible label or instruction. Required fields and the expected format are stated before the input.",
            steps: [
                "Go through a form: does every field have a visible label that stays put and is not only a placeholder inside the field?",
                "Are required fields marked before the form is submitted?",
                "Is an expected format stated beforehand, such as for a date, a phone number or password rules?",
                "Do several fields or options belong to one question? Is it given as a shared label or group heading?",
                "Read the labels with the screen reader: does each field have the right one?",
            ],
            title: "Every input field has a label and instructions",
        },
        id: "3.3.2",
        level: "A",
        slug: "labels-or-instructions",
        topic: "forms",
    },
    {
        automated: {
            de: "Die automatische Prüfung kontrolliert nur, ob sich Links im Fließtext nicht allein durch ihre Farbe abheben. Alles andere, etwa Fehler, Diagramme und Zustände, zeigt nur der Test von Hand.",
            en: "The automatic check only looks at whether links in running text stand out by more than their colour. Everything else, such as errors, charts and states, only the test by hand shows.",
        },
        de: {
            pass: "Nichts wird allein durch Farbe vermittelt: Fehler, Pflichtfelder, ausgewählte Zustände, Diagramme und Verweise sind auch ohne Farbwahrnehmung zu erkennen.",
            steps: [
                "Schalte die Seite auf Graustufen oder nutze in den Entwicklerwerkzeugen die Simulation einer Farbsehschwäche.",
                "Sind Fehlermeldungen und Pflichtfelder noch zu erkennen, oder zeigt nur ein roter Rand, was falsch ist?",
                "Sind ausgewählte Reiter, Filter und Menüpunkte noch zu unterscheiden?",
                "Sind Diagramme und Legenden noch lesbar, oder unterscheiden sich die Linien und Flächen nur durch Farbe?",
                "Erkennt man Statusangaben und Hinweise wie „grün heißt frei“ auch ohne Farbe?",
                "Prüfe auch, ob Links im Fließtext durch etwas anderes als Farbe erkennbar sind, etwa durch Unterstreichung, und das auch bei Hover und Fokus.",
            ],
            title: "Nichts wird allein durch Farbe vermittelt",
        },
        en: {
            pass: "Nothing is conveyed by colour alone: errors, required fields, selected states, charts and references can be recognised without colour perception.",
            steps: [
                "Switch the page to greyscale or use the colour-blindness simulation in the developer tools.",
                "Can error messages and required fields still be recognised, or does only a red border show what is wrong?",
                "Can selected tabs, filters and menu items still be told apart?",
                "Are charts and legends still readable, or do the lines and areas differ only by colour?",
                "Can status indicators and hints such as “green means free” be recognised without colour?",
                "Also check that links in running text show a cue other than colour, such as an underline, on hover and focus as well.",
            ],
            title: "Nothing is conveyed by colour alone",
        },
        id: "1.4.1",
        level: "A",
        slug: "use-of-color",
        topic: "display",
    },
];

const byNumber = (a: ManualCriterion, b: ManualCriterion): number => {
    const left = a.id.split(".").map(Number);
    const right = b.id.split(".").map(Number);

    return (left[0] ?? 0) - (right[0] ?? 0) || (left[1] ?? 0) - (right[1] ?? 0) || (left[2] ?? 0) - (right[2] ?? 0);
};

/** Every guide, in the order of the criteria's numbers. */
// A copy is sorted: the root typecheck, which reads this file for the equality test, has no `toSorted` in its library.
export const MANUAL_CRITERIA: readonly ManualCriterion[] = [...GUIDES].sort(byNumber);

const UNDERSTANDING = "https://www.w3.org/WAI/WCAG22/Understanding/";

/** The W3C "Understanding" page of a criterion. */
export const understandingUrl = (criterion: Pick<ManualCriterion, "slug">): string => `${UNDERSTANDING}${criterion.slug}.html`;

export const MANUAL_IDS: ReadonlySet<string> = new Set(MANUAL_CRITERIA.map((criterion) => criterion.id));

export const manualCriterion = (id: string): ManualCriterion | undefined => MANUAL_CRITERIA.find((criterion) => criterion.id === id);
