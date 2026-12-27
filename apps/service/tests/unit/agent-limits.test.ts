import { readFileSync } from "node:fs";

import { setupI18n } from "@lingui/core";
import { describe, expect, it } from "vitest";

import { agentPage } from "../../src/components/agents/agent-content";
import type { PageContent } from "../../src/components/agents/agent-content";
import { apiPage } from "../../src/components/agents/api-content";
import { messages as english } from "../../src/locales/en/messages.po";
import { PAYMENT_REASONS } from "../../lunora/api/catalog";
import { KEY_LIMIT } from "../../lunora/api/routes";
import { AGENT_LIMITS } from "../../lunora/lib/agent-limits";
import { MCP_TOOLS } from "../../lunora/mcp/catalog";
import { personalTokenConfig } from "../../lunora/mcp/auth";
import { PAGE_SIZE } from "../../lunora/mcp/views";

/** The pages for agents and for the API state numbers the server enforces: both read them from `AGENT_LIMITS`, so they cannot drift. */

const i18nOf = { de: setupI18n({ locale: "de", messages: { de: {} } }), en: setupI18n({ locale: "en", messages: { en: english } }) };
const pageText = (page: typeof agentPage, locale: "de" | "en"): string =>
    JSON.stringify(page({ i18n: i18nOf[locale], locale, origin: "https://app.example", paidPlansOnSale: true }) satisfies PageContent);
const source = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

describe("what the server enforces", () => {
    it("is what AGENT_LIMITS says", () => {
        expect(PAGE_SIZE).toBe(AGENT_LIMITS.pageSize);
        expect(KEY_LIMIT).toBe(AGENT_LIMITS.keyRequestsPerMinute);
        expect(personalTokenConfig.rateLimit.enabled).toBe(false);
        expect(source("lunora/tokens.ts")).toContain("AGENT_LIMITS.tokenLifetimesDays");
        expect(source("lunora/mcp/tools.ts")).not.toMatch(/\b500\b/);
        expect(source("lunora/api-keys.ts")).toContain(AGENT_LIMITS.apiKeyLifetimesDays.map((days) => `v.literal(${String(days)})`).join(", "));
    });

    it("is what the tool summary says", () => {
        const summary = MCP_TOOLS.find((tool) => tool.name === "set_finding_status")?.summary;

        expect(summary?.de).toContain(`${String(AGENT_LIMITS.noteLength)} Zeichen`);
        expect(summary?.en).toContain(`${String(AGENT_LIMITS.noteLength)} characters`);
    });
});

describe("what the pages say", () => {
    it("names the limits of the agent page, in both languages", () => {
        const de = pageText(agentPage, "de");
        const en = pageText(agentPage, "en");

        expect(de).toContain(`mit ${AGENT_LIMITS.tokenLifetimesDays.join(", ").replace(/, (\d+)$/, " oder $1")} Tagen Laufzeit`);
        expect(de).toContain(`höchstens ${String(AGENT_LIMITS.pageSize)} Beobachtungen je Seite`);
        expect(de).toContain(`je Person auf ${String(AGENT_LIMITS.tokenRequestsPerMinute)} in der Minute`);
        expect(de).toContain(`Notiz bis ${String(AGENT_LIMITS.noteLength)} Zeichen`);
        expect(en).toContain(`at most ${String(AGENT_LIMITS.pageSize)} findings a page`);
        expect(en).toContain(`valid for ${AGENT_LIMITS.tokenLifetimesDays.join(", ").replace(/, (\d+)$/, ", or $1")} days`);
        expect(en).toContain(`${String(AGENT_LIMITS.noteLength)} characters`);
        expect(en).toContain(`${String(AGENT_LIMITS.tokenRequestsPerMinute)} a minute for a person`);
    });

    it("names the limits of the API page, in both languages", () => {
        const de = pageText(apiPage, "de");
        const en = pageText(apiPage, "en");

        expect(de).toContain(`(${AGENT_LIMITS.apiKeyLifetimesDays.join(" oder ")} Tage, sonst keins)`);
        expect(de).toContain(`höchstens ${String(AGENT_LIMITS.pageSize)} je Seite`);
        expect(de).toContain(`Mehr als ${String(AGENT_LIMITS.keyRequestsPerMinute)} Anfragen je Minute`);
        expect(en).toContain(`at most ${String(AGENT_LIMITS.pageSize)} to a page`);
        expect(en).toContain(`(${AGENT_LIMITS.apiKeyLifetimesDays.join(" or ")} days, none otherwise)`);
        expect(en).toContain(`More than ${String(AGENT_LIMITS.keyRequestsPerMinute)} requests a minute`);
    });

    it("names every `reason` of a 402 on the API page, in both languages", () => {
        for (const text of [pageText(apiPage, "de"), pageText(apiPage, "en")]) {
            expect(text).toContain("error.reason");

            for (const reason of PAYMENT_REASONS) {
                expect(text).toContain(reason);
            }
        }
    });
});
