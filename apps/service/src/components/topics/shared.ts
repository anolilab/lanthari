import type { I18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";

import { LIMITS } from "../../../lunora/lib/public-check-limits";

/**
 * A sentence the pages and the index say in the same words, written once so the catalogs hold one copy. Topic data does not share sentences: no page is
 * another one with a keyword swapped (`tests/unit/topics.test.ts`).
 */

/** What the free check does not reach without an account, as the sentence that follows a count of rules ("davon" is that count). */
export const REACH = msg`Was die kostenlose Prüfung davon meldet, hängt von deiner Website ab und davon, was sie ohne Konto erreicht: Sie öffnet keinen Bestellvorgang, kennt keine Antworten des Betreibers, fragt nicht ab, wann die Domain ausläuft, und prüft keine Links.`;

/** What the free check allows, from the constants the server enforces (`LIMITS`), so the page cannot drift from the limit. */
export const freeCheckLimits = (i18n: I18n): string => {
    const hour = i18n.number(LIMITS.hourPerVisitor);
    const day = i18n.number(LIMITS.dayPerVisitor);
    const month = i18n.number(LIMITS.globalPerMonth);

    return i18n._(
        msg`Die Prüfung ist kostenlos und braucht kein Konto. Sie ist begrenzt: ${hour} Prüfungen pro Stunde und ${day} pro Tag für jeden Besucher, dazu ${month} im Monat für alle zusammen. Ist eine Grenze erreicht, nimmt die Seite keine weitere Prüfung an.`,
    );
};

/** The same limits as one short line for the form of the check itself, so a refusal for reaching one is no surprise. */
export const freeCheckLimitNote = (i18n: I18n): string => {
    const hour = i18n.number(LIMITS.hourPerVisitor);
    const day = i18n.number(LIMITS.dayPerVisitor);
    const month = i18n.number(LIMITS.globalPerMonth);

    return i18n._(msg`Die kostenlose Prüfung ist begrenzt: ${hour} pro Stunde und ${day} pro Tag für dich, ${month} im Monat für alle zusammen.`);
};
