import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SystemStatusLink } from "../../src/components/landing/system-status-link";
import { readSystemState } from "../../src/lib/system-status";
import { messages as english } from "../../src/locales/en/messages.po";

const answering =
    (body: string): typeof fetch =>
    async () =>
        new Response(body);

describe("the state of the service, as the status page has it", () => {
    it.each(["down", "planned", "slow", "unknown", "works"])("passes %s on", async (state) => {
        await expect(readSystemState(answering(JSON.stringify({ state })))).resolves.toBe(state);
    });

    it.each(["{}", "null", '{"state":"great"}', '{"state":1}', "<html>", ""])("does not know what %s means, and says so", async (body) => {
        await expect(readSystemState(answering(body))).resolves.toBe("unknown");
    });

    it("is unknown when the checker cannot be reached", async () => {
        await expect(readSystemState(async () => await Promise.reject(new Error("no network")))).resolves.toBe("unknown");
    });
});

describe("the link to the status page", () => {
    it.each([
        ["de", "Systemstatus"],
        ["en", "System status"],
    ])("is there before any answer and claims nothing, in %s", (locale, words) => {
        const i18n = setupI18n({ locale, messages: locale === "en" ? { en: english } : { de: {} } });
        const html = renderToString(createElement(I18nProvider, { i18n }, createElement(SystemStatusLink)));

        expect(html).toContain('href="https://status.lanthari.de/"');
        expect(html).toContain('data-state="unknown"');
        expect(html.replaceAll(/<[^>]*>/gu, "")).toBe(words);
    });
});
