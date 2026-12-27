import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { Organization, TeamInvitation } from "../../src/components/app/team";
import { InvitationsPanel } from "../../src/components/app/team";
import { messages as english } from "../../src/locales/en/messages.po";

vi.mock("../../src/auth-client", () => ({ authClient: { organization: {} } }));

/** The open invitations are a list of cards on a narrow screen and a table on a wide one; both must hold the end date and both actions. */

const i18nOf = { de: setupI18n({ locale: "de", messages: { de: {} } }), en: setupI18n({ locale: "en", messages: { en: english } }) };

const invitation = { email: "anna.beispiel@example.com", expiresAt: new Date("2026-12-25T09:40:00Z"), id: "i1", role: "member", status: "pending" } as unknown as TeamInvitation;

const html = (locale: "de" | "en"): string =>
    renderToStaticMarkup(
        createElement(I18nProvider, { i18n: i18nOf[locale] }, createElement(InvitationsPanel, { invitations: [invitation], org: { id: "org" } as Organization, refetch: () => {} })),
    );

const parts = (markup: string): { cards: string; table: string } => ({ cards: /<ul[\s\S]*?<\/ul>/.exec(markup)?.[0] ?? "", table: /<table[\s\S]*?<\/table>/.exec(markup)?.[0] ?? "" });

describe("the open invitations", () => {
    it("say when an invitation ends and offer both actions, as cards and as a table", () => {
        const { cards, table } = parts(html("de"));

        for (const part of [cards, table]) {
            expect(part).toContain("anna.beispiel@example.com");
            expect(part).toContain("25.12.26");
            expect(part).toContain("Erneut senden");
            expect(part).toContain("Zurückziehen");
        }
    });

    it("word the end date in English", () => {
        expect(parts(html("en")).cards).toContain("expires on");
    });
});
