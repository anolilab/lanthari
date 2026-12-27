import { describe, expect, it } from "vitest";

import { scrubScan, scrubString } from "@/lib/site-check/login/scrub";

const USERNAME = "tester.canary@kunde.example.de";
const PASSWORD = "Pw&<x>-7d2e91c4-secret!";
const SECRETS = [PASSWORD, USERNAME];

describe("scrubbing a credential out of what the logged-in step returns", () => {
    it("masks a string that carries a secret, whole", () => {
        // The whole string goes: a snippet is cut around nothing, so no part of a secret is left in what remains.
        expect(scrubString(`Angemeldet als ${USERNAME}.`, SECRETS)).toBe("[…]");
        expect(scrubString(USERNAME, SECRETS)).toBe("[…]");
        expect(scrubString("Kein Geheimnis hier.", SECRETS)).toBe("Kein Geheimnis hier.");
    });

    it("masks a secret in another case, as HTML entities, and URL-encoded", () => {
        for (const text of [
            `<p>${USERNAME.toUpperCase()}</p>`,
            `<p>${PASSWORD.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</p>`,
            `<a href="/x?u=${encodeURIComponent(USERNAME)}">`,
            `<a href="/x?p=${encodeURIComponent(PASSWORD)}">`,
            `<input value="${USERNAME.replaceAll("@", "&#64;")}">`,
        ]) {
            expect(scrubString(text, SECRETS), text).toBe("[…]");
        }
    });

    it("is not fooled by a malformed escape next to a good one, an unknown entity, a missing semicolon, a script escape or a plus for a space", () => {
        for (const text of [
            `<a href="/x?bad=%zz&u=${encodeURIComponent(USERNAME)}">`,
            `<span>${USERNAME.replace("@", "&commat;")}</span>`,
            `<span>${USERNAME.replace("@", "&#64")}</span>`,
            `<span>${USERNAME.replace("@", "&#x00040;")}</span>`,
            `{"user":"${USERNAME.replace("@", "\\u0040")}"}`,
            `<span>${USERNAME.replace(".", "&period;").replace("@", "&unknownsymbol;")}</span>`,
            `<a href="/x?u=${encodeURIComponent(USERNAME.replace("@", "&#64;"))}">`,
            `<input value="${[...PASSWORD].map((character) => `&#${String(character.codePointAt(0))};`).join("")}">`,
        ]) {
            expect(scrubString(text, SECRETS), text).toBe("[…]");
        }
    });

    it("masks a snippet that was cut in the middle of a secret", () => {
        const cut = `<span class="user">${USERNAME.slice(0, 11)}`;
        const tail = `${USERNAME.slice(-9)}</span>`;

        expect(scrubString(cut, SECRETS)).toBe("[…]");
        expect(scrubString(tail, SECRETS)).toBe("[…]");
        // Three characters of it are not a secret: ordinary text is left alone.
        expect(scrubString("<span>tes", SECRETS)).toBe("<span>tes");
    });

    it("walks a whole scan and fails, naming nothing, when a secret would survive", () => {
        const scan = { pages: [{ controls: [`Hallo ${USERNAME}`], page: { snippet: `<b>${encodeURIComponent(PASSWORD)}</b>` } }] };

        expect(JSON.stringify(scrubScan(scan, SECRETS))).not.toMatch(/tester|7d2e91c4/);
        expect(JSON.stringify(scrubScan(scan, SECRETS))).toContain("[…]");
    });
});
