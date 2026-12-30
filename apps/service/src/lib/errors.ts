import type { I18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";

/**
 * What a failed call says to a person. The server's messages are for developers (English, exact) and are never shown;
 * the screens map each error code to a sentence in the active language, and the address problem the form can act on.
 */
export const addressProblem = (code: string | undefined, i18n: I18n): string | undefined => {
    switch (code) {
        case "credentials": {
            return i18n._(msg`Die Adresse darf keinen Benutzernamen oder kein Passwort enthalten.`);
        }
        case "empty": {
            return i18n._(msg`Gib die Adresse der Website ein.`);
        }
        case "internal": {
            return i18n._(msg`Das ist keine öffentliche Adresse. Prüfen können wir nur Websites, die im Internet erreichbar sind.`);
        }
        case "invalid": {
            return i18n._(msg`Das ist keine gültige Adresse.`);
        }
        case "ip": {
            return i18n._(msg`Bitte den Domainnamen angeben, nicht eine IP-Adresse.`);
        }
        case "port": {
            return i18n._(msg`Adressen mit Port werden nicht geprüft.`);
        }
        case "scheme": {
            return i18n._(msg`Es gehen nur Adressen mit http oder https.`);
        }
        default: {
            return undefined;
        }
    }
};

/** Why a channel's address was refused, in the active language. */
export const channelProblem = (code: string | undefined, i18n: I18n): string | undefined => {
    switch (code) {
        case "chat": {
            return i18n._(msg`Das ist keine gültige Chat-ID.`);
        }
        case "credentials": {
            return i18n._(msg`Die Adresse darf keinen Benutzernamen oder kein Passwort enthalten.`);
        }
        case "dns": {
            return i18n._(msg`Den Namen dieser Adresse konnten wir nicht auflösen. Prüfe die Adresse.`);
        }
        case "host": {
            return i18n._(msg`Diese Adresse gehört nicht zu dem gewählten Dienst.`);
        }
        case "invalid": {
            return i18n._(msg`Das ist keine gültige Adresse.`);
        }
        case "ip": {
            return i18n._(msg`Die Adresse führt zu einem Ziel, an das wir nicht senden. Es braucht einen öffentlichen Namen, keine IP-Adresse.`);
        }
        case "path": {
            return i18n._(msg`Der Pfad dieser Adresse passt nicht zum gewählten Dienst.`);
        }
        case "port": {
            return i18n._(msg`Adressen mit Port werden nicht angenommen.`);
        }
        case "scheme": {
            return i18n._(msg`Es gehen nur Adressen mit https.`);
        }
        case "token": {
            return i18n._(msg`Das ist kein gültiger Bot-Token.`);
        }
        default: {
            return undefined;
        }
    }
};

/** Why a site's login details were refused, in the active language. The server names the field, never what was typed. */
export const loginProblem = (code: string | undefined, i18n: I18n): string | undefined => {
    switch (code) {
        case "assurance": {
            return i18n._(msg`Bestätige, dass der Betreiber dem Login zugestimmt hat und das Konto ein Testkonto ist.`);
        }
        case "credentials": {
            return i18n._(msg`Benutzername und Passwort dürfen nicht leer sein.`);
        }
        case "login-url": {
            return i18n._(msg`Die Anmeldeseite muss eine https-Adresse auf dieser Website sein.`);
        }
        case "password-selector":
        case "submit-selector":
        case "username-selector": {
            return i18n._(msg`Der CSS-Selektor ist nicht zulässig.`);
        }
        case "paths": {
            return i18n._(msg`Gib mindestens eine und höchstens zehn Seiten an, jeweils auf dieser Website.`);
        }
        case "success-check": {
            return i18n._(msg`Die Erfolgsprüfung passt nicht: ein Pfad auf dieser Website oder ein CSS-Selektor.`);
        }
        default: {
            return undefined;
        }
    }
};

/** Why the check header of a site could not be shown or replaced, in the active language. The server names the case, never the value. */
export const checkHeaderProblem = (code: string | undefined, i18n: I18n): string | undefined => {
    switch (code) {
        case "not-verified": {
            return i18n._(msg`Den Wert gibt es erst, wenn du die Website bestätigt hast.`);
        }
        case "unreadable": {
            return i18n._(msg`Der gespeicherte Wert lässt sich nicht lesen. Erzeuge einen neuen.`);
        }
        default: {
            return undefined;
        }
    }
};

/** Why a contact was refused at a cap, in the active language. The server names the cap (`contacts: client` or `contacts: organization`), not the numbers. */
export const contactsProblem = (cap: string | undefined, i18n: I18n): string | undefined => {
    switch (cap) {
        case "client": {
            return i18n._(msg`Dieser Kunde hat die Höchstzahl an Ansprechpartnern erreicht. Beende zuerst einen Zugang oder frage nach einer höheren Grenze.`);
        }
        case "organization": {
            return i18n._(msg`Deine Organisation hat die Höchstzahl an Ansprechpartnern erreicht. Für eine weitere Person beende zuerst einen Zugang oder frage nach einer höheren Grenze.`);
        }
        default: {
            return undefined;
        }
    }
};

const messageForCode = (code: string | undefined, i18n: I18n): string => {
    switch (code) {
        case "CONFLICT": {
            return i18n._(msg`Das gibt es schon.`);
        }
        case "FORBIDDEN": {
            return i18n._(msg`Dafür fehlt dir die Berechtigung in dieser Organisation.`);
        }
        case "FORBIDDEN_SHARD": {
            return i18n._(msg`Du bist in dieser Organisation nicht angemeldet.`);
        }
        case "NOT_FOUND": {
            return i18n._(msg`Das gibt es nicht mehr.`);
        }
        case "PLAN_LIMIT": {
            return i18n._(msg`Das erlaubt dein Plan nicht.`);
        }
        case "RATE_LIMITED":
        case "TOO_MANY_REQUESTS": {
            return i18n._(msg`Zu viele Anfragen. Versuche es in einer Minute noch einmal.`);
        }
        case "UNAUTHORIZED": {
            return i18n._(msg`Bitte melde dich an.`);
        }
        case "UNPROCESSABLE": {
            return i18n._(msg`Das ist im Moment nicht möglich.`);
        }
        default: {
            return i18n._(msg`Das hat nicht geklappt. Versuche es noch einmal.`);
        }
    }
};

export const errorMessage = (error: unknown, i18n: I18n): string => {
    const code = typeof error === "object" && error !== null && "code" in error ? String((error as { code: unknown }).code) : undefined;
    const message = error instanceof Error ? error.message : "";

    if (code === "VALIDATION_ERROR") {
        const problem = /^address: (\w+)$/.exec(message)?.[1];

        const channel = /^channel: (\w+)$/.exec(message)?.[1];
        const login = /^login: ([\w-]+)$/.exec(message)?.[1];

        if (login !== undefined) {
            return loginProblem(login, i18n) ?? i18n._(msg`Die Eingabe passt nicht.`);
        }

        return (channel === undefined ? addressProblem(problem, i18n) : channelProblem(channel, i18n)) ?? i18n._(msg`Die Eingabe passt nicht.`);
    }

    if (code === "UNPROCESSABLE") {
        const contacts = /^contacts: (\w+)$/.exec(message)?.[1];
        const checkHeader = /^check-header: ([\w-]+)$/.exec(message)?.[1];

        return checkHeaderProblem(checkHeader, i18n) ?? contactsProblem(contacts, i18n) ?? messageForCode(code, i18n);
    }

    return messageForCode(code, i18n);
};
