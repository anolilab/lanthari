import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { StatusSelect } from "../../src/components/app/observations";
import { NotFoundAgain } from "../../src/components/app/not-found-again";
import { NOT_FOUND_AGAIN_EXPLANATION, NOT_FOUND_AGAIN_LABEL } from "../../src/lib/finding-status";
import { messages as english } from "../../src/locales/en/messages.po";
import { ConsentManagerProvider } from "../../src/providers/consent-provider";
import { findingsCsv } from "../../lunora/lib/csv-findings";
import { NOT_FOUND_AGAIN, notFoundAgainAt, notFoundAgainDay } from "../../lunora/lib/finding-status";
import { MCP_READ, MCP_WRITE } from "../../lunora/mcp/catalog";
import { buildTools } from "../../lunora/mcp/tools";
import { workItem } from "../../lunora/mcp/views";
import { report } from "../support/report";

vi.mock("@lunora/react", () => ({ useAction: () => ({ call: vi.fn(), pending: false }), useMutation: () => ({ mutate: vi.fn(), pending: false }), useQuery: () => undefined }));

/**
 * A status "erledigt" that a later check wrote says so, modestly: the check did not see the finding again on the pages it read.
 * A status a person set stays the bare word. Nothing here may read as a guarantee that a defect is gone (terms § 5).
 */

const AT = Date.UTC(2026, 11, 3, 12);
const i18nOf = { de: setupI18n({ locale: "de", messages: { de: {} } }), en: setupI18n({ locale: "en", messages: { en: english } }) };

const render = (locale: "de" | "en", element: ReturnType<typeof createElement>): string =>
    renderToStaticMarkup(createElement(I18nProvider, { i18n: i18nOf[locale] }, createElement(ConsentManagerProvider, undefined, element)));

describe("the label under a status that a later check set", () => {
    it.each(["de", "en"] as const)("shows the label, the date of the check and the explanation in %s", (locale) => {
        const markup = render(locale, createElement(NotFoundAgain, { status: "fixed", verifiedAt: AT }));

        expect(markup).toContain(NOT_FOUND_AGAIN[locale].label);
        expect(markup).toContain(NOT_FOUND_AGAIN[locale].explanation);
        expect(markup).toContain(i18nOf[locale].date(new Date(AT), { dateStyle: "medium" }));
    });

    it.each([
        ["a person set it", { status: "fixed", verifiedAt: undefined }],
        ["a finding that came back (cleared)", { status: "fixed", verifiedAt: null }],
        ["open", { status: "open", verifiedAt: AT }],
        ["ignored", { status: "ignored", verifiedAt: AT }],
        ["a false positive", { status: "false-positive", verifiedAt: AT }],
    ] as const)("shows nothing when %s", (_name, props) => {
        expect(render("de", createElement(NotFoundAgain, props))).toBe("");
    });

    it("sits under the status in the list, for those who may triage and for those who may not", () => {
        const props = { anchor: "a", shard: { shardKey: "org" }, siteId: "s", title: "Titel" };

        for (const canTriage of [true, false]) {
            const later = render("de", createElement(StatusSelect, { ...props, canTriage, status: "fixed", verifiedAt: AT }));
            const person = render("de", createElement(StatusSelect, { ...props, canTriage, status: "fixed", verifiedAt: null }));

            expect(later).toContain(NOT_FOUND_AGAIN.de.label);
            expect(later).toContain("erledigt");
            expect(person).toContain("erledigt");
            expect(person).not.toContain(NOT_FOUND_AGAIN.de.label);
        }
    });
});

describe("the same words in the file and for agents", () => {
    const finding = (report({ findings: [{ observation: "Kein Titel auf `https://kunde.example.de/b`", ruleId: "seo-title", severity: "low" }] }) as unknown as { findings: never[] }).findings[0];
    const csv = (locale: "de" | "en", status: "fixed" | "open", verifiedAt: number | null | undefined): string =>
        findingsCsv(locale, "https://app.example", [{ clientName: null, finding: finding as never, runId: "r", siteId: "s", siteName: "Site", status, verifiedAt }]);

    it.each(["de", "en"] as const)("puts the label and the day of the check in the status cell of the CSV in %s, and leaves a person's status bare", (locale) => {
        const bare = locale === "de" ? "erledigt" : "fixed";

        expect(csv(locale, "fixed", AT)).toContain(`${bare} (${NOT_FOUND_AGAIN[locale].label}, ${notFoundAgainDay(AT)})`);
        expect(csv(locale, "fixed", undefined)).not.toContain(NOT_FOUND_AGAIN[locale].label);
        expect(csv(locale, "fixed", null)).not.toContain(NOT_FOUND_AGAIN[locale].label);
        expect(csv(locale, "open", AT)).not.toContain(NOT_FOUND_AGAIN[locale].label);
    });

    it("marks a work item only when a later check set the status", () => {
        expect(workItem(finding as never, "fixed", AT).notFoundAgainAt).toBe(AT);
        expect(workItem(finding as never, "fixed", null)).not.toHaveProperty("notFoundAgainAt");
        expect(workItem(finding as never, "fixed")).not.toHaveProperty("notFoundAgainAt");
        expect(workItem(finding as never, "open", AT)).not.toHaveProperty("notFoundAgainAt");
    });

    it("is a state only for fixed with a time", () => {
        expect(notFoundAgainAt({ status: "fixed", verifiedAt: AT })).toBe(AT);
        expect(notFoundAgainAt({ status: "fixed", verifiedAt: null })).toBeUndefined();
        expect(notFoundAgainAt({ status: "open", verifiedAt: AT })).toBeUndefined();
    });

    it("words the tool that sets a status without a claim that a later check verifies or confirms", () => {
        const description = buildTools({ forShard: () => ({}) } as never, { organizationId: "org", scopes: new Set([MCP_READ, MCP_WRITE]) } as never).find((tool) => tool.definition.name === "set_finding_status")?.definition.description ?? "";

        expect(description).toContain("not found in a later check");
        expect(description).not.toMatch(/verif|confirm/i);
    });
});

describe("the wording", () => {
    // A compiled message without placeholders is a string, or a list of one.
    const inEnglish = (id: string): string => [(english as Record<string, unknown>)[id]].flat().join("");
    const texts = (locale: "de" | "en"): { explanation: string; label: string } => NOT_FOUND_AGAIN[locale];

    it("is the same in the server constants and in the catalogue, in both languages", () => {
        expect(NOT_FOUND_AGAIN_LABEL.message).toBe(NOT_FOUND_AGAIN.de.label);
        expect(NOT_FOUND_AGAIN_EXPLANATION.message).toBe(NOT_FOUND_AGAIN.de.explanation);
        expect(inEnglish(NOT_FOUND_AGAIN_LABEL.id)).toBe(NOT_FOUND_AGAIN.en.label);
        expect(inEnglish(NOT_FOUND_AGAIN_EXPLANATION.id)).toBe(NOT_FOUND_AGAIN.en.explanation);
    });

    it("uses no word of a guarantee, neither in the label nor in the explanation", () => {
        const forbidden = /bestätig|verif|confirm|garanti|guarantee|nachgewiesen|proven|zertifiziert|certified/i;

        for (const locale of ["de", "en"] as const) {
            expect(texts(locale).label, locale).not.toMatch(forbidden);
            expect(texts(locale).explanation, locale).not.toMatch(forbidden);
        }

        // The date names the check that did not find it, and a later one may have run since, so the label must not say "the latest" or "the last".
        expect(texts("de").label).not.toMatch(/letzt/i);
        expect(texts("en").label).not.toMatch(/latest|last/i);
        expect(texts("de").label).toContain("späteren");
        expect(texts("en").label).toContain("later");

        // The label never says fixed or resolved either: that is the status the person or the check set, not what the label claims.
        expect(texts("de").label).not.toMatch(/behoben|erledigt|geschlossen/i);
        expect(texts("en").label).not.toMatch(/fixed|resolved|closed|solved/i);
    });

    it("says what it does not mean, and keeps to the style: no semicolon", () => {
        expect(texts("de").explanation).toContain("kein Beweis");
        expect(texts("de").explanation).toContain("nicht gelesen");
        expect(texts("en").explanation).toContain("no proof");
        expect(texts("en").explanation).toContain("not covered");

        for (const locale of ["de", "en"] as const) {
            expect(texts(locale).label + texts(locale).explanation).not.toContain(";");
        }
    });
});
