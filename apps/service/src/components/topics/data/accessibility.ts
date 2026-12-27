import { msg } from "@lingui/core/macro";

import { A11Y_SAMPLE_PAGES } from "../../../../lunora/plans";
import { CARD_GROUPS } from "~/lib/rule-counts";

import type { Topic } from "../types";

/** Pages the accessibility scan selects in the free check: the sample every check starts with. */
const pages = A11Y_SAMPLE_PAGES;

export const accessibility: Topic = {
    dim: msg`Automatisch, soweit es geht.`,
    faq: ({ coverage }) => {
        const { automated, baselineAutomated, baselineTotal, total } = coverage;

        return [
            {
                answer: [
                    msg`Für ${automated} von ${total} Erfolgskriterien der WCAG 2.2 auf den Stufen A und AA hat das Regelwerk eine automatische Regel, und auch diese prüft ein Kriterium oft nur zum Teil. Ein automatischer Test sieht zum Beispiel, ob ein Bild eine Textalternative hat, aber nicht, ob sie sinnvoll ist.`,
                    msg`Bei der WCAG 2.1 sind es ${baselineAutomated} von ${baselineTotal}. Für die übrigen Kriterien nennt der Bericht, was ein Mensch prüfen muss.`,
                ],
                question: msg`Wie viel der WCAG prüft Lanthari automatisch?`,
            },
            {
                answer: [
                    msg`Manches kann ein automatischer Test nicht entscheiden, etwa ob ein Text lesbar ist, der auf einem Bild liegt. Solche Punkte meldet der Bericht getrennt von den Verstößen, damit du sie dir ansiehst und selbst entscheidest.`,
                ],
                question: msg`Warum steht im Bericht, dass etwas von Hand zu prüfen ist?`,
            },
            {
                answer: [
                    msg`Die Regeln fragen, ob deine Website eine Seite hat, die über die Barrierefreiheit informiert, ob sie von jeder gelesenen Seite aus verlinkt ist und ob sie selbst die automatischen Tests besteht. Der Bericht stützt sich dabei auf BFSG § 14 Abs. 1 Nr. 2 und Anlage 3 Nr. 1 d).`,
                    msg`Was die Vorschrift im Einzelnen verlangt, liest du am besten im Gesetzestext. Die Prüfung stellt nur fest, was sie auf den gelesenen Seiten findet.`,
                ],
                question: msg`Was ist mit der Seite zur Barrierefreiheit gemeint?`,
            },
            {
                answer: [
                    msg`Das heißt nur, dass die automatischen Tests auf den gelesenen Seiten nichts gefunden haben. Sie decken nur einen Teil der Kriterien ab und lesen nicht jede Seite. Ob deine ganze Website barrierefrei ist, sagt ein solcher Bericht nicht.`,
                ],
                question: msg`Was heißt es, wenn der Bericht nichts zur Barrierefreiheit meldet?`,
            },
            {
                answer: [
                    msg`Das beantwortet die Prüfung nicht. Ob das Gesetz für dein Angebot gilt, hängt vom Einzelfall ab und ist eine Frage für eine Fachperson.`,
                ],
                question: msg`Gilt das BFSG für meine Website?`,
            },
        ];
    },
    facts: ({ coverage }) => {
        const { automated, baselineAutomated, baselineTotal, total } = coverage;

        return [
            msg`Für ${automated} von ${total} Erfolgskriterien der WCAG 2.2 (Stufen A und AA) hat das Regelwerk eine automatische Regel, die das Kriterium zumindest teilweise prüft. Bei der WCAG 2.1 sind es ${baselineAutomated} von ${baselineTotal}. Bei den übrigen muss ein Mensch hinsehen.`,
        ];
    },
    formLabel: msg`Barrierefreiheit prüfen`,
    groups: CARD_GROUPS.access,
    headDescription: msg`Prüfe die Barrierefreiheit deiner Website kostenlos und ohne Konto: Beobachtungen zu Textalternativen, Tastaturfokus, Textabständen und zu den Informationen zur Barrierefreiheit.`,
    headTitle: msg`Barrierefreiheit der Website testen, kostenlos`,
    id: "accessibility",
    intro: msg`Hier siehst du, was sich an der Barrierefreiheit deiner Website automatisch beobachten lässt und was danach ein Mensch nachprüfen muss.`,
    linkTitle: msg`Barrierefreiheit prüfen`,
    looksAt: [
        msg`Ein Browser lädt ausgewählte Seiten und lässt automatische Tests laufen, unter anderem zu Textalternativen von Bildern, Kontrasten und Beschriftungen.`,
        msg`Der Scan wählt bis zu ${pages} Seiten aus: die Startseite, die rechtlichen Seiten samt der Seite zur Barrierefreiheit, eine Kontaktseite, eine Seite mit anderem Aufbau und ein verlinktes Dokument wie ein PDF, das der Bericht als „nicht geprüft“ aufführt.`,
        msg`Zusätzliche Browsertests prüfen auf bis zu fünf dieser Seiten, soweit die Zeit reicht, ob die Seite bei 320 Pixeln Breite seitlich scrollt, ob Text bei größeren Textabständen abgeschnitten wird und wie sich der Tastaturfokus verhält.`,
        msg`Eigene Regeln lesen die Informationen zur Barrierefreiheit: ob es eine solche Seite gibt, ob sie von jeder gelesenen Seite aus verlinkt ist und ob sie selbst die automatischen Tests besteht.`,
    ],
    namesPaidPlan: true,
    navText: msg`Was sich an Textalternativen, Tastaturbedienung und Informationen zur Barrierefreiheit automatisch beobachten lässt.`,
    navTitle: msg`Barrierefreiheit`,
    notDone: [
        msg`Sie ersetzt keine Prüfung von Hand. Die Bedienung mit einem Screenreader und alles, was eine Entscheidung braucht, bleiben außen vor.`,
        msg`Sie liest nur die ausgewählten Seiten, nicht jede Unterseite. Seiten hinter einer Anmeldung liest Lanthari nur mit einem hinterlegten Testkonto. Das gibt es im Agency-Tarif, nicht in der kostenlosen Prüfung.`,
    ],
    posts: ["was-ein-website-check-von-aussen-sieht"],
    related: ["legal-pages", "search"],
    reportShows: [
        msg`Zu jedem Verstoß gegen eine automatische Regel die Zahl der betroffenen Seiten und Elemente, die Seite und Stelle, auf der er zuerst auftrat, und das WCAG-Kriterium.`,
        msg`Treffer, bei denen ein Mensch entscheiden muss, stehen als „von Hand zu prüfen“ getrennt von den Verstößen.`,
        msg`Was nicht geprüft werden konnte, zum Beispiel geschlossene Menüs und Dialoge oder ein verlinktes PDF, führt der Bericht als „nicht geprüft“ auf.`,
    ],
    rules: [
        { basis: ["BFSG § 3 Abs. 1 mit BFSGV § 12 Nr. 3"], basisEn: ["BFSG § 3 para. 1 with BFSGV § 12 no. 3 (Ordinance to the Accessibility Strengthening Act; Accessibility Strengthening Act)"], de: "Der Tastaturfokus bleibt hängen", en: "Keyboard focus gets stuck", id: "a11y-focus-trap" },
        {
            basis: ["BFSG § 3 Abs. 1 mit BFSGV § 12 Nr. 3"],
            basisEn: ["BFSG § 3 para. 1 with BFSGV § 12 no. 3 (Ordinance to the Accessibility Strengthening Act; Accessibility Strengthening Act)"],
            de: "Die Seite lässt sich bei 320 Pixeln Breite seitlich scrollen",
            en: "The page scrolls sideways at a width of 320 pixels",
            id: "a11y-reflow-horizontal-scroll",
        },
        {
            basis: ["WCAG 2.1, Erfolgskriterien der Stufen A und AA, die EN 301 549 V3.2.1 in Abschnitt 9 übernimmt"],
            basisEn: ["WCAG 2.1 Success Criteria at level A and AA, which EN 301 549 V3.2.1 clause 9 takes over"],
            de: "Text wird bei größeren Textabständen abgeschnitten",
            en: "Text is cut off at larger text spacing",
            id: "a11y-text-spacing-clipped",
        },
        {
            basis: ["BFSG § 14 Abs. 1 Nr. 2, Anlage 3 Nr. 1 d)"],
            basisEn: ["BFSG § 14 para. 1 no. 2, Annex 3 no. 1 d) (Accessibility Strengthening Act)"],
            de: "Keine Seite mit Informationen zur Barrierefreiheit gefunden",
            en: "No page with accessibility information was found",
            id: "a11y-info-page-missing",
        },
        {
            basis: ["axe-core, API-Dokumentation zu Ergebnistypen und Tags"],
            basisEn: ["axe-core API documentation, result types and tags"],
            de: "Geschlossene Menüs und Dialoge wurden nicht geprüft",
            en: "Closed menus and dialogs were not tested",
            id: "a11y-closed-regions",
        },
    ],
    title: msg`Barrierefreiheit deiner Website prüfen.`,
};
