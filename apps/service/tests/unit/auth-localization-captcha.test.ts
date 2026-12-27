import { describe, expect, it } from "vitest";

import { AuthActionError, mapAuthError } from "../../lunora/auth-ui/core/map-error";
import authLocalization from "../../src/lib/intl/auth-localization";

/**
 * The refusals of the server's CAPTCHA plugin reach the visitor as a sentence in the language of the page: better-auth sends them in English, with a code, and the kit
 * shows the English message unless the localization names the code.
 */

const shown = (locale: string, code: string, status: number, message: string): string =>
    mapAuthError(new AuthActionError({ code, message, status }), authLocalization(locale) as Parameters<typeof mapAuthError>[1], "");

describe("the CAPTCHA refusals of the server", () => {
    it.each([
        ["MISSING_RESPONSE", 400, "Missing CAPTCHA response", "Die Sicherheitsabfrage ist noch nicht gelöst. Warte einen Moment und versuche es noch einmal; wird sie nicht angezeigt, blockiert dein Browser vielleicht das Skript von Cloudflare.", "The security check is not solved yet. Wait a moment and try again; if it does not show up, your browser may be blocking the script from Cloudflare."],
        ["VERIFICATION_FAILED", 403, "Captcha verification failed", "Die Sicherheitsabfrage hat nicht geklappt. Löse sie noch einmal und versuche es dann erneut.", "The security check did not work. Solve it again, then try once more."],
        ["UNKNOWN_ERROR", 500, "Something went wrong", "Die Sicherheitsabfrage ist gerade nicht erreichbar. Versuche es in einem Moment noch einmal.", "The security check cannot be reached right now. Try again in a moment."],
    ])("%s is shown in German and in English, not as the server's English message", (code, status, message, german, english) => {
        expect(shown("de", code, status, message)).toBe(german);
        expect(shown("en", code, status, message)).toBe(english);
    });
});
