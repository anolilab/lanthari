import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";

/** What changed with one version of the terms, in words a customer can decide on. The full text is on `/terms`. */
export interface TermsChange {
    points: readonly MessageDescriptor[];
    version: string;
}

/**
 * One entry for each version a customer may still have to agree to, newest first. `tests/unit/terms-consent.test.tsx` fails when `TERMS_VERSION`
 * has no entry here: nobody is asked to agree to a change that is not described.
 */
export const TERMS_CHANGES: readonly TermsChange[] = [
    {
        points: [
            msg`Konto löschen (§ 11): Du kannst dein Konto jederzeit löschen, auch wenn dir eine Organisation allein gehört. Sie geht dann an die Person mit der Rolle Admin, die am längsten dabei ist, sonst an das Mitglied, das am längsten dabei ist. Ein bezahlter Plan endet zum Ende der bezahlten Zeit. Gibt es niemanden mit einer dieser Rollen, wird die Organisation mit dem Konto gelöscht.`,
        ],
        version: "2026-12-28",
    },
    {
        points: [
            msg`Prüfbedingungen, neuer Besuch: Höchstens einmal in 30 Tagen ruft die Prüfung die Startseite deiner bestätigten Websites auch unter dem Namen von zwei KI-Crawlern ab (OAI-SearchBot und PerplexityBot). So siehst du, wie deine Website auf diese Namen antwortet. Ohne deine Zustimmung findet dieser Besuch nicht statt.`,
            msg`Prüfbedingungen, neue Anfragen: Bei bestätigten Websites fragt die Prüfung bis zu 14 weitere Adressen ab, etwa die Datei llms.txt und Dateien für KI-Agenten. Findet sie darin etwas, das wie ein Schlüssel aussieht, meldet sie die Datei. Den Wert speichert und zeigt sie nicht.`,
        ],
        version: "2026-12-23",
    },
    {
        points: [
            msg`Haftung (§ 16): Die jährliche Obergrenze entfällt. Im Plan Free gilt dieselbe Haftungsregel wie in den bezahlten Plänen.`,
            msg`Änderungen der Bedingungen (§ 9): Sie gelten nur noch, wenn du ausdrücklich zustimmst. Schweigen gilt nicht mehr als Zustimmung.`,
            msg`Freistellung (§ 6): Trägst du eine Website ohne Berechtigung ein oder hinterlegst du einen Login ohne Zustimmung des Betreibers, ersetzt du uns bei Ansprüchen Dritter auch die Kosten der Rechtsverteidigung. Das gilt nicht, soweit du nichts dafür kannst.`,
            msg`Mängel (§ 15): Für Schäden durch Mängel gelten die Haftungsregeln aus § 16.`,
            msg`Rechtswidrige Inhalte (§ 20): Wir beschreiben genauer, was eine Meldung enthalten muss und wie du eine Sperrung überprüfen lassen kannst.`,
            msg`Dazu kommen Klarstellungen in § 2, § 4 und § 5: für wen die kostenlose Prüfung gilt, was der Pro-Test ist und dass der Dienst keine Rechtsberatung ist.`,
        ],
        version: "2026-12-22",
    },
];

/** The changes since the version the organisation agreed to; all of them when it never agreed to one. The dates sort as text. */
export const changesSince = (accepted: string | null): readonly TermsChange[] => TERMS_CHANGES.filter((change) => accepted === null || change.version > accepted);
