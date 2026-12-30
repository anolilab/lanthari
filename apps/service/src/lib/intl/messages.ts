import type { I18n } from "@lingui/core";
import { msg, plural } from "@lingui/core/macro";

import { SERVICE_NAME } from "~/brand";
import { DOWNGRADE_HISTORY_GRACE_DAYS } from "../../../lunora/lib/billing";
import { LAW_PHRASE } from "~/lib/law-names";
import type { Law } from "~/lib/rule-counts";

/*
 * Messages with values, written as plain functions outside any component. The React Compiler cannot compile a tagged
 * template with interpolations, and a component containing one would lose its automatic memoization.
 */

export const brandLabel = (i18n: I18n): string => i18n._(msg`${SERVICE_NAME}, zur Übersicht`);

export const accountLabel = (i18n: I18n, userName: string): string => i18n._(msg`Konto von ${userName}`);

export const reportLabel = (i18n: I18n, siteName: string): string => i18n._(msg`Bericht ${siteName}`);

export const madeWith = (i18n: I18n): string => i18n._(msg`Erstellt mit ${SERVICE_NAME}`);

export const sitesInPlan = (i18n: I18n, used: number, limit: number): string => i18n._(msg`${used} von ${limit} Seiten im Plan`);

export const cadenceHint = (i18n: I18n, planName: string, cadence: string): string => i18n._(msg`Dein Plan ${planName}: höchstens ${cadence}.`);

export const checkedAt = (i18n: I18n, when: string): string => i18n._(msg`Prüfung vom ${when}`);

export const brandHomeLabel = (i18n: I18n): string => i18n._(msg`${SERVICE_NAME}, zur Startseite`);

export const invitationToService = (i18n: I18n): string => i18n._(msg`Einladung zu ${SERVICE_NAME}`);

export const invitationToOrganization = (i18n: I18n, organization: string): string => i18n._(msg`Einladung zu ${organization}`);

export const roleOfLabel = (i18n: I18n, name: string): string => i18n._(msg`Rolle von ${name}`);

export const transferTitle = (i18n: I18n, name: string): string => i18n._(msg`Inhaberschaft an ${name} übertragen?`);

export const removeTitle = (i18n: I18n, name: string): string => i18n._(msg`${name} entfernen?`);

export const leaveTitle = (i18n: I18n, organization: string): string => i18n._(msg`${organization} verlassen?`);

export const sitesOverLimit = (i18n: I18n, used: number, planName: string, limit: number): string =>
    i18n._(msg`Du hast ${used} Websites, ${planName} erlaubt ${limit}.`);

export const seatsOverLimit = (i18n: I18n, used: number, planName: string, limit: number): string =>
    i18n._(msg`Du hast ${used} Plätze belegt, ${planName} erlaubt ${limit}.`);

export const switchTo = (i18n: I18n, planName: string): string => i18n._(msg`Zu ${planName} wechseln`);

/** An amount in euros in the active language's number format: a whole one without cents, any other with both digits (9,60 €). */
export const euro = (i18n: I18n, minor: number): string =>
    i18n.number(minor / 100, { currency: "EUR", style: "currency", trailingZeroDisplay: "stripIfInteger" });

export const perMonth = (i18n: I18n, amount: string): string => i18n._(msg`${amount} / Monat`);

export const activityLabel = (i18n: I18n, unseen: number): string => (unseen > 0 ? i18n._(msg`Aktivität, ${unseen} neu`) : i18n._(msg`Aktivität`));

export const reportTitle = (i18n: I18n, siteName: string | undefined): string => (siteName ? i18n._(msg`Bericht für ${siteName}`) : i18n._(msg`Bericht`));

export const statusOfLabel = (i18n: I18n, title: string): string => i18n._(msg`Status von „${title}“`);

export const assigneeOfLabel = (i18n: I18n, title: string): string => i18n._(msg`Zuweisung von „${title}“`);

export const issueMenuLabel = (i18n: I18n, title: string): string => i18n._(msg`Als Aufgabe: „${title}“`);

/** The text for the picture of an element: what it shows and for which finding. The page is the address the check read. */
export const shotAlt = (i18n: I18n, page: string, title: string): string => i18n._(msg`Ausschnitt von ${page} mit dem betroffenen Element zum Befund „${title}“`);

export const copyLabel = (i18n: I18n, label: string, copied: boolean): string => (copied ? i18n._(msg`${label} kopiert`) : i18n._(msg`${label} kopieren`));

export const impersonateTitle = (i18n: I18n, name: string): string => i18n._(msg`Als ${name} anmelden?`);

export const banTitle = (i18n: I18n, name: string): string => i18n._(msg`${name} sperren?`);

export const unbanTitle = (i18n: I18n, name: string): string => i18n._(msg`${name} entsperren?`);

export const suspendedUntil = (i18n: I18n, when: string): string => i18n._(msg`gesperrt bis ${when}`);

export const usersRange = (i18n: I18n, from: number, to: number, total: number): string => i18n._(msg`${from}–${to} von ${total}`);

export const renewsOn = (i18n: I18n, day: string): string => i18n._(msg`verlängert sich am ${day}`);

export const endsOn = (i18n: I18n, day: string): string => i18n._(msg`endet am ${day}`);

export const searchLimit = (i18n: I18n): string => i18n._(msg`Es werden nicht alle Treffer geladen. Schränke die Suche weiter ein.`);

export const trialUntil = (i18n: I18n, day: string): string => i18n._(msg`Pro-Test bis ${day}`);

export const trialBillingNotice = (i18n: I18n, day: string): string => {
    const graceDays = DOWNGRADE_HISTORY_GRACE_DAYS;

    return i18n._(msg`Der Pro-Test läuft bis zum ${day}, ohne Zahlungsdaten. Danach wechselt die Organisation auf Free. Websites über dem Limit werden pausiert, nicht gelöscht. Berichte, die älter sind als die Aufbewahrungszeit von Free, werden ${graceDays} Tage nach dem Wechsel gelöscht; lade sie vorher herunter.`);
};

export const trialFreeUntil = (i18n: I18n, day: string): string => i18n._(msg`Pro, kostenlos bis zum ${day}`);

export const trialEndedAt = (i18n: I18n, day: string): string => i18n._(msg`Test beendet am ${day}`);

export const trialRunsUntil = (i18n: I18n, day: string): string => i18n._(msg`Test bis ${day}`);

export const trialExtendBy = (i18n: I18n, days: number): string => i18n._(msg`Um ${days} Tage verlängern`);

export const partnerMonthLabel = (i18n: I18n, month: string): string => {
    const [year, number] = month.split("-").map(Number);

    return i18n.date(new Date(Date.UTC(year ?? 1970, (number ?? 1) - 1, 1)), { month: "long", timeZone: "UTC", year: "numeric" });
};

export const partnerPayTitle = (i18n: I18n, amount: string): string => i18n._(msg`${amount} als ausgezahlt markieren`);

export const manualProgress = (i18n: I18n, tested: number, total: number): string => i18n._(msg`${tested} von ${total} Kriterien von Hand geprüft`);

export const manualLastTested = (i18n: I18n, when: string): string => i18n._(msg`zuletzt am ${when}`);

export const manualLevel = (i18n: I18n, level: string): string => i18n._(msg`Stufe ${level}`);

export const manualRecordedOn = (i18n: I18n, result: string, when: string): string => i18n._(msg`${result} am ${when}`);

export const manualDueSince = (i18n: I18n, when: string): string => i18n._(msg`fällig seit ${when}`);

export const manualFailedLine = (i18n: I18n, id: string, title: string, level: string): string => i18n._(msg`${id} ${title} (${level})`);

/** "60 von 380 bekannten Seiten gelesen": how much of the site a check read. */
export const pagesRead = (i18n: I18n, read: number, known: number): string => i18n._(msg`${read} von ${known} bekannten Seiten gelesen`);

/** A finding carried over from an earlier check, because its page was not read in the latest one. */
export const lastSeenOn = (i18n: I18n, when: string): string => i18n._(msg`zuletzt gesehen am ${when}`);

/** "312 von 380 in den letzten 30 Tagen geprüft": coverage of the website's pages. */
export const pagesCovered = (i18n: I18n, checked: number, known: number): string => i18n._(msg`${checked} von ${known} in den letzten 30 Tagen geprüft`);

export const pagesOfSite = (i18n: I18n, known: number): string => i18n._(msg`${known} Seiten bekannt`);

export const sectionPages = (i18n: I18n, section: string, count: number): string => i18n._(msg`${section}: ${count}`);

export const lastReadOn = (i18n: I18n, when: string): string => i18n._(msg`zuletzt gelesen am ${when}`);

export const listMadeOn = (i18n: I18n, when: string): string => i18n._(msg`Liste vom ${when}`);

export const loginPathsHint = (i18n: I18n, max: number): string => i18n._(msg`Ein Pfad je Zeile, höchstens ${max}. Wir rufen sie nur auf.`);

export const loggedInPagesRead = (i18n: I18n, pages: string): string => i18n._(msg`Hinter dem Login gelesen: ${pages}`);

/** When a change was found, on a change of the "Änderungen" tab. */
export const changedOn = (i18n: I18n, when: string): string => i18n._(msg`gefunden am ${when}`);

/** What a change of a text came to: how many lines were added and removed. */
export const textChangeCounts = (i18n: I18n, added: number, removed: number): string => i18n._(msg`${added} Zeilen neu, ${removed} Zeilen entfernt`);

/** A run of lines the text diff leaves out because they are the same in both versions. */
export const unchangedLines = (i18n: I18n, count: number): string => i18n._(msg`… ${count} unveränderte Zeilen`);

/** What the field of ignore patterns takes: how many, how long, and what a pattern is. */
export const ignoreHint = (i18n: I18n, patterns: number, length: number): string =>
    i18n._(
        msg`Eine Zeile je Muster, bis zu ${patterns}, je bis zu ${length} Zeichen. Ein Muster nimmt jede Zeile des Textes aus dem Vergleich, die es enthält. Mit ^ am Anfang gilt es nur für Zeilen, die damit beginnen. Es sind einfache Zeichenfolgen, keine regulären Ausdrücke. Daten wie „Stand: …“ und „zuletzt aktualisiert“ werden immer ausgenommen.`,
    );

/** What the checks compare of a site: how many pages' facts are kept and how many of the two legal texts. */
export const watchedPages = (i18n: I18n, pages: number, texts: number): string => i18n._(msg`Verglichen werden ${pages} Seiten und ${texts} Texte (Datenschutzerklärung, Impressum).`);

export const ruleCount = (i18n: I18n, total: number): string => i18n._(msg`${plural(total, { one: "# Regel", other: "# Regeln" })}`);

export const ruleCountOfLaw = (i18n: I18n, total: number, count: number, law: string): string =>
    i18n._(msg`${plural(total, { one: "# Regel", other: "# Regeln" })}, davon ${count} ${law}`);

/** "17 Regeln, davon 15 zum TDDDG": the two numbers come from the generated counts of a card or a topic (`~/lib/rule-counts`). */
export const countLine = (i18n: I18n, { lead, total }: { lead?: { count: number; law: Law }; total: number }): string =>
    lead === undefined ? ruleCount(i18n, total) : ruleCountOfLaw(i18n, total, lead.count, i18n._(LAW_PHRASE[lead.law]));

export const rulesCountedNote = (i18n: I18n, total: number): string =>
    i18n._(
        msg`Gezählt werden die Regeln, die eine Beobachtung oder eine Frage melden können, insgesamt ${total}. Eine Regel kann auf mehreren Gesetzen beruhen und steht dann bei jedem; die Zahlen ergeben deshalb zusammen mehr als die Gesamtzahl. Regeln, die nur »in Ordnung« melden, zählen nicht mit.`,
    );

export const wcagCoverageText = (i18n: I18n, coverage: { automated: number; baselineAutomated: number; baselineTotal: number; total: number }): string =>
    i18n._(
        msg`Die WCAG 2.2 hat auf den Stufen A und AA ${coverage.total} Erfolgskriterien. Bei ${coverage.automated} davon prüft Lanthari mindestens einen Teil automatisch. Bei der WCAG 2.1, auf der die EN 301 549 in der Fassung 3.2.1 beruht, sind es ${coverage.baselineAutomated} von ${coverage.baselineTotal}. Für die übrigen nennt der Bericht, was ein Mensch prüfen muss.`,
    );

export const wcagCoverageNote = (i18n: I18n): string =>
    i18n._(
        msg`»Automatisch geprüft« heißt: Eine Regel oder Messung deckt einen Teil des Kriteriums ab, nicht das ganze Kriterium. Ein automatischer Lauf allein zeigt deshalb keine Konformität.`,
    );

/** How long a plan keeps its runs: whole years read as months ("12 Monate"), anything else as days. */
export const historyLabel = (i18n: I18n, days: number): string =>
    days % 365 === 0 ? i18n._(msg`${plural((days / 365) * 12, { one: "# Monat", other: "# Monate" })}`) : i18n._(msg`${plural(days, { one: "# Tag", other: "# Tage" })}`);

/** Names joined the way the active language does it: "Pro und Agency", "Pro and Agency". */
export const joinNames = (i18n: I18n, names: ReadonlyArray<string>): string => new Intl.ListFormat(i18n.locale, { style: "long", type: "conjunction" }).format(names);

/** Alternatives joined the way the active language does it: "30, 90 oder 365", "30, 90, or 365". */
export const joinChoices = (i18n: I18n, names: ReadonlyArray<string>): string => new Intl.ListFormat(i18n.locale, { style: "long", type: "disjunction" }).format(names);

/** A day without the year, in the active language ("8. Dez."). */
export const shortDay = (i18n: I18n, isoDate: string): string => i18n.date(new Date(isoDate), { day: "numeric", month: "short", timeZone: "UTC" });
