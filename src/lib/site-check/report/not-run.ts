import type { NotRunReason } from "@/lib/site-check/http-types";
import type { LegalArea } from "@/lib/site-check/legal-area";
import { AREA_NAMES, isLegalArea } from "@/lib/site-check/legal-area";
import LEGAL_NOT_RUN_REASONS from "@/lib/site-check/rules/legal/not-run";
import SHOP_REASONS from "@/lib/site-check/shop/reasons";
import type { Locale, MessageValues } from "@/lib/site-check/types";

/**
 * Why a check did not run, in words. A result with the state `not-tested` or `not-applicable` carries a reason code in
 * its values; the report shows this text for it. The rule's own observation is written for a finding and has
 * placeholders that a result which did not run cannot fill.
 */

const REASONS: Record<Exclude<NotRunReason, "unknown">, Record<Locale, string>> = {
    ...LEGAL_NOT_RUN_REASONS,
    ...SHOP_REASONS,
    "access-refused": {
        de: "Die Website hat die Anfrage abgewiesen (Status 401 oder 403). Deshalb ließ sich nicht sagen, ob die Datei abrufbar ist.",
        en: "The site turned the request away (status 401 or 403), so it could not be said whether the file can be requested.",
    },
    "address-not-public": {
        de: "Die Seite wurde geladen, kam aber von einer Adresse außerhalb des öffentlichen Netzes. Das Ergebnis haben wir deshalb verworfen und nichts davon geprüft.",
        en: "The page was loaded, but it was served from an address outside the public network. We discarded what it showed and checked nothing from it.",
    },
    "address-unverified": {
        de: "Die Seite wurde geladen, aber wir konnten nicht feststellen, von welcher Adresse sie kam. Das Ergebnis haben wir deshalb verworfen und nichts davon geprüft.",
        en: "The page was loaded, but we could not tell which address it was served from. We discarded what it showed and checked nothing from it.",
    },
    "banner-not-recognised": {
        de: "Das Cookie-Banner wurde nicht erkannt, deshalb ließ sich nicht prüfen, was es bewirkt.",
        en: "The cookie banner was not recognised, so what it does could not be checked.",
    },
    "banner-wait-skipped": {
        de: "Die Zeit für die Prüfung reichte nicht, um nach dem Neuladen so lange zu warten, bis ein Banner erscheint oder wieder verschwindet. Ob es wieder angezeigt wird, ließ sich deshalb nicht prüfen.",
        en: "The time for the check did not allow waiting after the reload until a banner appears or disappears again. Whether it is shown again could not be checked.",
    },
    blocked: {
        de: "Die Adresse zeigt auf ein nichtöffentliches Netz und wurde nicht geladen.",
        en: "The address points to a non-public network and was not loaded.",
    },
    "browser-unavailable": {
        de: "Für diese Prüfung stand kein Browser zur Verfügung.",
        en: "No browser was available for this check.",
    },
    "budget-exhausted": {
        de: "Die Prüfung wurde übersprungen, weil die Browser-Prüfungen vorerst aufgebraucht sind. Ein späterer Durchlauf kann sie einbeziehen.",
        en: "The check was skipped because the browser checks are used up for now. A later run can include it.",
    },
    busy: {
        de: "Die Prüfung wurde übersprungen, weil gerade mehrere Prüfungen liefen. Ein neuer Durchlauf in einer Minute kann sie einbeziehen.",
        en: "The check was skipped because several checks were running. A new run in a minute can include it.",
    },
    "button-missing": {
        de: "Das Banner wurde erkannt, aber die nötige Schaltfläche ließ sich nicht bedienen.",
        en: "The banner was recognised, but the button that was needed could not be used.",
    },
    "challenge-page": {
        de: "Die Seite zeigte eine Prüfseite gegen automatische Abrufe, daher ließ sich nichts über die Website selbst sagen. Bei einer bestätigten Website kann der Betreiber die Prüfung an der Bot-Abwehr vorbeilassen, sofern diese solche Regeln erlaubt (der Bot Fight Mode in der kostenlosen Stufe von Cloudflare lässt sich nicht überspringen). In den Einstellungen der Website steht ein Wert für den Header X-Lanthari-Check, und eine Regel „Header ist gleich diesem Wert: Bot-Prüfungen überspringen“ lässt die Prüfung durch. Der Header geht nur über https an die bestätigte Adresse. Die Seitenabrufe melden sich als LanthariSiteCheck, die Besuche im Browser, etwa für Cookie-Banner, Barrierefreiheit und Ladezeit, nicht. Diese Besuche kommen von wechselnden IP-Adressen, deshalb lässt sich dafür weder ein Name noch eine Adresse freigeben. Die kostenlose Prüfung lässt sich nicht freigeben. Mehr dazu unter https://lanthari.de/scanning-terms.",
        en: "The site showed a page that checks for automated visits, so nothing could be said about the site itself. For a verified website the operator can let the check past the bot protection, if it allows such rules (Cloudflare's Bot Fight Mode on the free plan cannot be skipped). The website's settings hold a value for the header X-Lanthari-Check, and a rule “header equals this value: skip the bot checks” lets the check through. The header is sent only over https to the verified address. Page requests identify themselves as LanthariSiteCheck, while the browser visits, for example for the cookie banner, accessibility and load time, do not. These visits come from changing IP addresses, so there is no name or address to allow for them. The free check cannot be allowed through. More at https://lanthari.de/scanning-terms.",
    },
    deadline: {
        de: "Die Zeit für die Prüfung war zu Ende, bevor diese Seiten geladen waren.",
        en: "The time for the check ran out before these pages had loaded.",
    },
    "dialog-open": {
        de: "Ein Dialog oder Banner hielt den Tastaturfokus fest, deshalb wurde die Seite dahinter nicht mit der Tab-Taste durchgegangen.",
        en: "A dialog or banner held keyboard focus, so the page behind it was not tabbed through.",
    },
    error: {
        de: "Die Seite konnte nicht geladen werden.",
        en: "The page could not be loaded.",
    },
    "law-elsewhere": {
        de: "Diese Prüfung beruht auf Recht, das für den Rechtsraum dieser Website nicht gilt oder dort anders geregelt ist. Deshalb wurde die Prüfung nicht ausgeführt.",
        en: "This check rests on law that does not apply in the legal area of this website or is regulated differently there, so the check was not run.",
    },
    "login-captcha": {
        de: "Captcha: Die Anmeldeseite verlangt ein Captcha, das wir nicht lösen. Ein Testkonto ohne Captcha macht den Bereich hinter dem Login prüfbar.",
        en: "Captcha: the login page asks for a captcha, which we do not solve. A test account without one makes the area behind the login checkable.",
    },
    "login-failed": {
        de: "Anmeldung fehlgeschlagen: Benutzername oder Passwort des Testkontos wurden nicht angenommen. Der Bereich hinter dem Login wurde nicht gelesen.",
        en: "Login failed: the test account's username or password was not accepted. The area behind the login was not read.",
    },
    "login-form-not-found": {
        de: "Anmeldeformular nicht gefunden: Auf der Anmeldeseite ließ sich kein Formular mit Benutzername und Passwort bedienen. Die Felder lassen sich in den Einstellungen per CSS-Selektor angeben.",
        en: "Login form not found: no form with a username and a password could be used on the login page. The fields can be named by CSS selector in the settings.",
    },
    "login-paused": {
        de: "Die Anmeldung ist pausiert, weil die Anmeldung zweimal hintereinander fehlgeschlagen ist. Erst wenn die Zugangsdaten geändert sind, läuft sie wieder.",
        en: "The login is paused because it failed twice in a row. It runs again once the login details are changed.",
    },
    "login-success-check": {
        de: "Anmeldung nicht bestätigt: Nach dem Absenden traf die Erfolgsprüfung aus den Einstellungen nicht zu. Der Bereich hinter dem Login wurde nicht gelesen.",
        en: "Login not confirmed: after submitting, the success check from the settings did not hold. The area behind the login was not read.",
    },
    "login-two-factor": {
        de: "Zweiter Faktor: Nach der Anmeldung wird ein Code verlangt, den wir nicht eingeben. Ein Testkonto ohne zweiten Faktor macht den Bereich prüfbar.",
        en: "Second factor: after the login a code is asked for, which we do not enter. A test account without a second factor makes the area checkable.",
    },
    "login-unavailable": {
        de: "Die Anmeldung konnte nicht ausgeführt werden: Es stand kein Browser zur Verfügung oder die Zeit reichte nicht. Ein späterer Durchlauf kann sie einbeziehen.",
        en: "The login could not be made: no browser was available or the time ran out. A later run can include it.",
    },
    "login-unreadable": {
        de: "Die gespeicherten Zugangsdaten ließen sich nicht lesen. Bitte in den Einstellungen neu eintragen.",
        en: "The stored login details could not be read. Please enter them again in the settings.",
    },
    "login-unsafe-form": {
        de: "Anmeldung nicht ausgeführt: Das Formular sendet nicht per POST an diese Website, oder die Anmeldeseite oder eine Seite liegt nicht auf dieser Website. Ein Passwort schicken wir nur so.",
        en: "Login not made: the form does not send by POST to this website, or the login page or a page is not on this website. A password is only ever sent that way.",
    },
    "login-unsafe-link": {
        de: "Die Anmeldung wurde nicht ausgeführt, weil die Verbindung zur Prüfung nicht verschlüsselt ist. Ein Passwort schicken wir nur über eine gesicherte Verbindung.",
        en: "The login was not made because the link to the check is not encrypted. A password is only ever sent over a secure link.",
    },
    "group-unknown": {
        de: "Der Server hat für den Schlüsselaustausch eine Gruppe gewählt, die sich hier nicht benennen lässt. Deshalb ließ sich nicht sagen, ob eine hybride Gruppe ausgehandelt wurde.",
        en: "The server chose a key exchange group that cannot be named here, so it could not be said whether a hybrid group was negotiated.",
    },
    "hybrid-not-offered": {
        de: "Die Prüfung hat die hybride Gruppe X25519MLKEM768 bei diesem Abruf nicht angeboten, weil die TLS-Bibliothek des Prüfers sie nicht kennt oder sich ihr Angebot nicht lesen ließ. Deshalb ließ sich nicht sagen, ob der Server sie unterstützt.",
        en: "The check did not offer the hybrid group X25519MLKEM768 in this request, because the checker's TLS library does not know it or its offer could not be read. It could therefore not be said whether the server supports it.",
    },
    "lookup-failed": {
        de: "Die Abfrage lieferte keine Antwort, die sich lesen ließ, oder die Antwort kam nicht rechtzeitig.",
        en: "The lookup gave no answer that could be read, or the answer did not arrive in time.",
    },
    malformed: {
        de: "Die Datei ist nicht so aufgebaut, dass sie sich lesen lässt.",
        en: "The file is not built in a way that can be read.",
    },
    "method-note": {
        de: "Das ist eine Angabe dazu, was die Prüfung nicht ansieht. Eine Prüfung ist hier nicht fehlgeschlagen.",
        en: "This states what the check does not look at. No check failed here.",
    },
    "no-checkout": {
        de: "Es wurde kein Bestellvorgang gefunden, der sich ohne Kauf erreichen lässt.",
        en: "No checkout was found that can be reached without buying.",
    },
    "no-checkout-capture": {
        de: "Die Prüfung braucht Zugang zu einem Bestellvorgang. Dieser Zugang ist bisher nicht Teil der Prüfung, deshalb wurde sie nicht ausgeführt.",
        en: "The check needs access to an order process. That access is not part of the check yet, so the check was not run.",
    },
    "no-legal-page": {
        de: "Die Seite, die dafür gelesen werden müsste, wurde nicht gefunden.",
        en: "The page that would have to be read for this was not found.",
    },
    "no-shop": {
        de: "Die Seite sieht nicht nach einem Online-Shop aus, daher gilt die Prüfung hier nicht.",
        en: "The site does not look like an online shop, so this check does not apply.",
    },
    "shop-files-not-asked": {
        de: "Die Dateien der Protokolle UCP und ACP für Einkäufe durch Agenten werden nur bei einem Shop abgefragt. Diese Website sieht nicht nach einem Shop aus, deshalb wurden sie nicht abgefragt. Das ist keine Lücke.",
        en: "The files of the protocols UCP and ACP for purchases by agents are asked for only on a shop. This site does not look like a shop, so they were not asked for. That is no gap.",
    },
    "no-sitemap": {
        de: "Es wurde keine Sitemap gefunden, also gibt es nichts zu vergleichen.",
        en: "No sitemap was found, so there is nothing to compare.",
    },
    "no-wordpress": {
        de: "Nach dem Quelltext läuft die Seite nicht mit WordPress.",
        en: "According to its source, the site does not run on WordPress.",
    },
    "not-a-page": {
        de: "Die Adresse liefert keine Webseite, sondern eine Datei.",
        en: "The address does not serve a web page but a file.",
    },
    "other-host": {
        de: "Die Startseite führt auf eine andere Adresse als die, deren Domain bestätigt wurde. Bestätigt ist nur diese Adresse, mit und ohne www, deshalb fragt die Prüfung dort keine festen Adressen ab.",
        en: "The start page leads to another address than the one whose domain was verified. Only that address is verified, with or without www, so the check asks it for no fixed addresses.",
    },
    "other-site": {
        de: "Die Adresse führt auf eine andere Website, zum Beispiel auf eine Anmeldeseite oder eine neue Domain. Deren Seiten gehören nicht zur geprüften Website, deshalb wurde nichts beurteilt und es gibt keine Befunde. Geprüft werden kann nur, was unter der Adresse selbst ohne Anmeldung erreichbar ist.",
        en: "The address leads to another website, for example a sign-in page or a new domain. Its pages are not part of the website that was asked for, so nothing was judged and there are no findings. Only what can be reached under the address itself without signing in can be checked.",
    },
    "not-verified": {
        de: "Diese Prüfung fragt feste Adressen der Website ab. Das tut Lanthari nur bei den Prüfungen einer bestätigten Domain, nicht bei der kostenlosen Prüfung.",
        en: "This check asks for fixed addresses of the site. Lanthari does that only in the checks of a verified domain, not in the free check.",
    },
    "redirect-not-followed": {
        de: "Die Adresse leitet weiter. Die Prüfung folgt dieser Weiterleitung nicht, deshalb ließ sich nicht sagen, ob die Datei vorhanden ist.",
        en: "The address redirects. The check does not follow this redirect, so it could not be said whether the file is there.",
    },
    "not-a-statement": {
        de: "Die Seite hat zu wenig Text oder handelt nicht von Barrierefreiheit, oder sie wird erst durch ein Skript aufgebaut. Deshalb ließ sie sich nicht als Erklärung zur Barrierefreiheit lesen. Was die Wortsuche dort nicht findet, ist kein Beweis, dass es nicht vorhanden ist.",
        en: "The page has too little text or is not about accessibility, or it is built by a script. It could therefore not be read as an accessibility statement. What the word search does not find there is no proof that it is absent.",
    },
    "not-in-free-check": {
        de: "Diese Prüfung braucht eine Abfrage bei einem öffentlichen DNS-Dienst. Das tut Lanthari nur bei den Prüfungen im Dienst, nicht bei der kostenlosen Prüfung.",
        en: "This check needs a query to a public DNS service. Lanthari does that only in the checks of the service, not in the free check.",
    },
    "not-throttled": {
        de: "Der Browser ließ sich nicht auf die Bedingungen eines Handys mit langsamem Netz einstellen, deshalb wurde die Ladezeit nicht gemessen.",
        en: "The browser could not be set to the conditions of a phone on a slow network, so the load time was not measured.",
    },
    "page-not-read": {
        de: "Die Seite wurde nicht gelesen, deshalb ließ sich dazu nichts prüfen.",
        en: "The page was not read, so nothing could be checked on it.",
    },
    "rate-limited": {
        de: "Die Website hat die Prüfung wegen zu vieler Anfragen abgewiesen (Status 429, oder 503 mit Retry-After) und darum gebeten, später wiederzukommen. Deshalb fragt die Prüfung sie nicht weiter ab. Ein späterer Durchlauf kann sie einbeziehen. Bei einer bestätigten Website kann der Betreiber die Prüfung von der Begrenzung ausnehmen, sofern diese solche Regeln erlaubt, mit einer Regel für den Header X-Lanthari-Check, dessen Wert in den Einstellungen der Website steht. Der Header geht nur über https an die bestätigte Adresse. Die kostenlose Prüfung lässt sich nicht freigeben. Mehr dazu unter https://lanthari.de/scanning-terms.",
        en: "The site turned the check away because of too many requests (status 429, or 503 with Retry-After) and asked to come back later, so the check asks it nothing more. A later run can include it. For a verified website the operator can exempt the check from the limit, if it allows such rules, with a rule for the header X-Lanthari-Check, whose value is in the website's settings. The header is sent only over https to the verified address. The free check cannot be allowed through. More at https://lanthari.de/scanning-terms.",
    },
    redirects: {
        de: "Die Adresse leitet zu oft weiter.",
        en: "The address redirects too many times.",
    },
    "served-as-page": {
        de: "Die Datei wurde als Webseite statt als Text ausgeliefert, deshalb ließ sich nicht sagen, was in ihr steht.",
        en: "The file was served as a web page and not as text, so it could not be said what is in it.",
    },
    "site-differs": {
        de: "Der Browser und der Seitenabruf sind bei verschiedenen Websites gelandet, daher wurden die Ergebnisse des Browsers nicht verwendet.",
        en: "The browser and the page loader ended up at different sites, so the results of the browser were not used.",
    },
    "sitemap-cap": {
        de: "Die Sitemap ist so groß, dass nur ein Teil davon gelesen wurde.",
        en: "The sitemap is so large that only a part of it was read.",
    },
    "statement-as-document": {
        de: "Die Seite verweist auf ein Dokument zur Barrierefreiheit (eine PDF- oder Word-Datei), das die Prüfung nicht liest. Was die Wortsuche auf der Seite nicht findet, kann dort stehen.",
        en: "The page links to a document about accessibility (a PDF or Word file) that the check does not read. What the word search does not find on the page may be in it.",
    },
    "start-page": {
        de: "Die Startseite konnte nicht geladen werden oder hat nicht mit Status 200 geantwortet.",
        en: "The start page could not be loaded or did not answer with status 200.",
    },
    timeout: {
        de: "Die Seite hat nicht rechtzeitig geantwortet.",
        en: "The page did not answer in time.",
    },
    "too-large": {
        de: "Das Ergebnis des Browsers war zu groß, um es weiterzugeben, deshalb wurde es nicht verwendet.",
        en: "The result of the browser was too large to pass on, so it was not used.",
    },
    truncated: {
        de: "Die Seite ist sehr groß und wurde nur zum Teil gelesen. Was darin fehlt, ist kein Beweis, dass es nicht vorhanden ist.",
        en: "The page is very large and was read only in part. What is missing from it is no proof that it is absent.",
    },
};

const UNKNOWN: Record<Locale, string> = {
    de: "Die Prüfung konnte nicht abgeschlossen werden.",
    en: "The check could not be completed.",
};

/**
 * The text of `law-elsewhere` for a site's legal area, in the report's language. The area is the operator's statement, and the
 * text says so: the check names the area it was left out for and makes no claim about the site's law.
 */
const lawElsewhereReason = (area: LegalArea, locale: Locale): string =>
    locale === "de"
        ? `Diese Prüfung beruht auf Recht, das für den Rechtsraum ${AREA_NAMES[area].de} nicht gilt oder dort anders geregelt ist. Deshalb wurde die Prüfung nicht ausgeführt. Der Rechtsraum ist die Angabe des Betreibers für diese Website.`
        : `This check rests on law that does not apply in the legal area ${AREA_NAMES[area].en} or is regulated differently there, so the check was not run. The legal area is the operator's statement for this website.`;

/**
 * Texts for a rule that is left out of an area because only one country's statute gives the duty its form on a website, and the check did not read what the
 * other areas have. Keyed by `RuleDefinition.elsewhereNote`; the text names the area as the operator stated it.
 */
const LAW_ELSEWHERE_NOTES: Record<string, (area: LegalArea, locale: Locale) => string> = {
    "battery-information": (area, locale) => {
        const isAustria = area === "at";

        if (locale === "de") {
            const scope = isAustria
                ? "Die Verordnung (EU) 2023/1542 gilt in Österreich unmittelbar, aber das österreichische Gesetz, das ihren Art. 74 für die Internetseite eines Händlers ausformt, wurde nicht gelesen."
                : `Ob die Verordnung (EU) 2023/1542 für diese Website gilt und wie der Rechtsraum ${AREA_NAMES[area].de} diese Pflicht für die Internetseite eines Händlers regelt, wurde nicht gelesen.`;

            return `Die Pflicht, Informationen über Altbatterien auf der eigenen Internetseite zu geben, steht in § 24 Abs. 3 BattDG, einem deutschen Gesetz. ${scope} Deshalb wurde die Prüfung nicht ausgeführt. Das sagt nicht, dass dort keine Pflicht besteht. Der Rechtsraum ist die Angabe des Betreibers für diese Website.`;
        }

        const scope = isAustria
            ? "Regulation (EU) 2023/1542 applies directly in Austria, but the Austrian law that gives its Art. 74 the form of a duty for a dealer's website was not read."
            : `Whether Regulation (EU) 2023/1542 applies to this website and how the legal area ${AREA_NAMES[area].en} regulates this duty for a dealer's website was not read.`;

        return `The duty to give information on waste batteries on a dealer's own website is in § 24(3) BattDG, a German statute. ${scope} The check was therefore not run. That does not say that no duty exists there. The legal area is the operator's statement for this website.`;
    },
};

/** The text of `other-site` that names the host the address leads to. The host is a name, never an address: the address of a sign-in page carries a token. */
const otherSiteReason = (host: string, locale: Locale): string =>
    locale === "de"
        ? `Die Adresse führt auf eine andere Website (${host}), zum Beispiel auf eine Anmeldeseite oder eine neue Domain. Deren Seiten gehören nicht zur geprüften Website, deshalb wurde nichts beurteilt und es gibt keine Befunde. Geprüft werden kann nur, was unter der Adresse selbst ohne Anmeldung erreichbar ist.`
        : `The address leads to another website (${host}), for example a sign-in page or a new domain. Its pages are not part of the website that was asked for, so nothing was judged and there are no findings. Only what can be reached under the address itself without signing in can be checked.`;

/**
 * The text for a reason code, or a general one for a code that is not known. `law-elsewhere` is worded with the area in the
 * result's values, when it has one.
 */
const notRunReason = (code: string, locale: Locale, values?: MessageValues): string => {
    if (code === "law-elsewhere" && isLegalArea(values?.area)) {
        const note = typeof values.note === "string" ? LAW_ELSEWHERE_NOTES[values.note] : undefined;

        return note === undefined ? lawElsewhereReason(values.area, locale) : note(values.area, locale);
    }

    if (code === "other-site" && typeof values?.host === "string" && values.host !== "") {
        return otherSiteReason(values.host, locale);
    }

    return (Object.entries(REASONS).find(([key]) => key === code)?.[1] ?? UNKNOWN)[locale];
};

export { lawElsewhereReason, notRunReason, REASONS, UNKNOWN };
