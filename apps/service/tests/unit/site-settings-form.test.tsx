import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { MeProvider } from "../../src/components/app/me-context";
import { ReadOnlySettings, SiteSettingsForm } from "../../src/components/app/site-settings-form";
import { messages as english } from "../../src/locales/en/messages.po";

const clients = vi.hoisted(() => ({ listed: undefined as { clients: { contacts: number; id: string; name: string }[] } | undefined }));

// The form saves and reads the clients through Lunora; rendered alone there is no connection, so the test says what they would answer.
vi.mock("@lunora/react", () => ({ useMutation: () => ({ mutate: vi.fn(), pending: false }), useQuery: () => clients.listed }));

/**
 * The settings of a website as markup, in both languages, for every legal-area and country-flag combination: which accessibility law
 * the scope question names (BFSG, BaFG, or none for a Swiss site with its own rules), the statement about the EU, and the notes about
 * a country without rules of its own.
 */

const i18nOf = { de: setupI18n({ locale: "de", messages: { de: {} } }), en: setupI18n({ locale: "en", messages: { en: english } }) };
type Locale = keyof typeof i18nOf;
type Area = "at" | "ch" | "de";
interface Rules {
    at: boolean;
    ch: boolean;
}

const OFF: Rules = { at: false, ch: false };
const AT_ON: Rules = { at: true, ch: false };
const CH_ON: Rules = { at: false, ch: true };
const limits = { a11yPages: 10, alerts: true, cadence: "weekly", whiteLabel: true } as never;
const shard = { shardKey: "org" };

const site = (host: string, legalArea: Area | undefined, extra: Record<string, unknown> = {}) =>
    ({
        _id: "site1",
        bfsgScope: "applies",
        cadence: "weekly",
        clientId: undefined,
        clientName: undefined,
        host,
        language: "de",
        minAlertSeverity: "high",
        name: "Kunde",
        recipients: [],
        ...(legalArea === undefined ? {} : { legalArea }),
        ...extra,
    }) as never;

/** The form for a person with this role, inside a router (its link to a client goes through it) and the app's own context. */
const form = async (locale: Locale, props: { host?: string; legalArea?: Area; legalAreaEnabled: boolean; legalAreaRules: Rules; limits?: Record<string, unknown>; role?: string; site?: Record<string, unknown> }): Promise<string> => {
    const root = createRootRoute({
        component: () =>
            createElement(
                MeProvider,
                { value: { name: undefined, orgRole: props.role ?? "owner", organizationId: "org", userId: "user" } },
                createElement(SiteSettingsForm, {
                    legalAreaEnabled: props.legalAreaEnabled,
                    legalAreaRules: props.legalAreaRules,
                    limits: { ...(limits as object), ...props.limits } as never,
                    shard,
                    site: site(props.host ?? "kunde.example.de", props.legalArea, props.site),
                }),
            ),
    });
    const router = createRouter({ history: createMemoryHistory({ initialEntries: ["/"] }), routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: "/" })]) });

    await router.load();

    return renderToStaticMarkup(createElement(I18nProvider, { i18n: i18nOf[locale] }, createElement(RouterProvider, { router })));
};

/** One part of the form, from its own tag to the next part's. */
const part = (markup: string, id: string, next: string): string => {
    const from = markup.indexOf(`<section aria-labelledby="${id}-h"`);
    const to = markup.indexOf(`<section aria-labelledby="${next}-h"`);

    expect(from).toBeGreaterThan(-1);
    expect(to).toBeGreaterThan(from);

    return markup.slice(from, to);
};

const COMBINATIONS = [
    ["the legal area switched off", { legalAreaEnabled: false, legalAreaRules: AT_ON }],
    ["a German site", { legalArea: "de", legalAreaEnabled: true, legalAreaRules: OFF }],
    ["a German site on an Austrian address", { host: "kunde.example.at", legalArea: "de", legalAreaEnabled: true, legalAreaRules: OFF }],
    ["a site with no area", { legalAreaEnabled: true, legalAreaRules: CH_ON }],
    ["an Austrian site without its own rules", { legalArea: "at", legalAreaEnabled: true, legalAreaRules: OFF }],
    ["an Austrian site with its own rules", { legalArea: "at", legalAreaEnabled: true, legalAreaRules: AT_ON }],
    ["a Swiss site without its own rules", { legalArea: "ch", legalAreaEnabled: true, legalAreaRules: OFF }],
    ["a Swiss site with its own rules", { legalArea: "ch", legalAreaEnabled: true, legalAreaRules: CH_ON }],
    ["a Swiss site with its own rules and the EU statement", { legalArea: "ch", legalAreaEnabled: true, legalAreaRules: CH_ON, site: { euTarget: true } }],
] as const;

describe("the check part of the settings form", () => {
    it.each(COMBINATIONS)("is the same markup in German for %s", async (_name, props) => {
        expect(part(await form("de", props), "set-check", "set-alerts")).toMatchSnapshot();
    });

    it.each(COMBINATIONS)("is the same markup in English for %s", async (_name, props) => {
        expect(part(await form("en", props), "set-check", "set-alerts")).toMatchSnapshot();
    });

    it("names one law in the question, its help and its summary", async () => {
        const named = async (props: Parameters<typeof form>[1]): Promise<string[]> => {
            const markup = part(await form("de", props), "set-check", "set-alerts");

            return ["Gilt das BFSG für diese Website?", "Gilt das BaFG für diese Website?", "Was das BFSG sagt", "Was das BaFG sagt", "fragen wir nicht nach dem BFSG"].filter((words) => markup.includes(words));
        };

        expect(await named({ legalArea: "at", legalAreaEnabled: true, legalAreaRules: OFF })).toEqual(["Gilt das BaFG für diese Website?", "Was das BaFG sagt"]);
        expect(await named({ legalArea: "de", legalAreaEnabled: true, legalAreaRules: OFF })).toEqual(["Gilt das BFSG für diese Website?", "Was das BFSG sagt"]);
        expect(await named({ legalArea: "at", legalAreaEnabled: false, legalAreaRules: AT_ON })).toEqual(["Gilt das BFSG für diese Website?", "Was das BFSG sagt"]);
        expect(await named({ legalArea: "ch", legalAreaEnabled: true, legalAreaRules: OFF })).toEqual(["Gilt das BFSG für diese Website?", "Was das BFSG sagt"]);
        expect(await named({ legalArea: "ch", legalAreaEnabled: true, legalAreaRules: CH_ON })).toEqual(["fragen wir nicht nach dem BFSG"]);
    });

    it("asks the EU statement of a Swiss site only", async () => {
        for (const legalArea of ["at", "ch", "de"] as const) {
            const markup = part(await form("de", { legalArea, legalAreaEnabled: true, legalAreaRules: { at: true, ch: true } }), "set-check", "set-alerts");

            expect(markup.includes('id="s-eu-target"')).toBe(legalArea === "ch");
        }
    });
});

describe("the whole settings form", () => {
    it.each(["de", "en"] as const)("is the same markup in %s", async (locale) => {
        expect(await form(locale, { legalArea: "ch", legalAreaEnabled: true, legalAreaRules: CH_ON, site: { euTarget: true } })).toMatchSnapshot();
    });
});

describe("the client of a website in the settings form", () => {
    it("is the markup of the part with the name and the report line for a person who may choose clients", async () => {
        clients.listed = { clients: [{ contacts: 2, id: "client1", name: "Muster GmbH" }] };

        try {
            const markup = await form("de", { legalAreaEnabled: false, legalAreaRules: OFF, site: { clientId: "client1", clientName: "Muster GmbH" } });

            expect(part(markup, "set-site", "set-check")).toMatchSnapshot();
            expect(part(markup, "set-alerts", "set-issues")).toMatchSnapshot();
        } finally {
            clients.listed = undefined;
        }
    });

    it("says there are no contacts when the chosen client has none", async () => {
        clients.listed = { clients: [{ contacts: 0, id: "client1", name: "Muster GmbH" }] };

        try {
            expect(part(await form("de", { legalAreaEnabled: false, legalAreaRules: OFF, site: { clientId: "client1", clientName: "Muster GmbH" } }), "set-alerts", "set-issues")).toContain("Der Kunde hat noch keine Ansprechpartner.");
        } finally {
            clients.listed = undefined;
        }
    });

    it("shows the name only, and no count, to a person who may not choose clients", async () => {
        const markup = await form("de", { legalAreaEnabled: false, legalAreaRules: OFF, role: "member", site: { clientId: "client1", clientName: "Muster GmbH" } });

        expect(part(markup, "set-site", "set-check")).toMatch(/<input id="s-client"[^>]* readOnly=""[^>]* value="Muster GmbH"\/>/);
        expect(part(markup, "set-alerts", "set-issues")).toContain("Ohne eigene Adressen geht der Bericht an die Ansprechpartner von Muster GmbH");
    });
});

describe("the read-only settings", () => {
    const readOnly = (locale: Locale, legalArea: Area | undefined, enabled: boolean, rules: Rules, extra: Record<string, unknown> = {}): string =>
        renderToStaticMarkup(createElement(I18nProvider, { i18n: i18nOf[locale] }, createElement(ReadOnlySettings, { legalAreaEnabled: enabled, legalAreaRules: rules, site: site("kunde.example.de", legalArea, { clientName: "Kunde", ...extra }) })));

    it.each(COMBINATIONS)("is the same markup in both languages for %s", (_name, props) => {
        const rules = props.legalAreaRules;
        const area = "legalArea" in props ? props.legalArea : undefined;
        const extra = "site" in props ? props.site : {};

        expect(readOnly("de", area, props.legalAreaEnabled, rules, extra)).toMatchSnapshot();
        expect(readOnly("en", area, props.legalAreaEnabled, rules, extra)).toMatchSnapshot();
    });
});

describe("the mail after a scheduled check", () => {
    const props = { legalAreaEnabled: false, legalAreaRules: OFF };
    const box = (markup: string): string | undefined => /<input[^>]*id="s-result-mail"[^>]*>/u.exec(markup)?.[0];

    it("is offered on a plan without alerts, on unless the site says otherwise", async () => {
        expect(box(await form("de", { ...props, limits: { alerts: false } }))).toContain('checked=""');

        const off = box(await form("de", { ...props, limits: { alerts: false }, site: { resultMail: false } }));

        expect(off).toBeDefined();
        expect(off).not.toContain("checked");
    });

    it("is not offered on a plan with alerts, which gets those", async () => {
        expect(box(await form("de", props))).toBeUndefined();
    });
});
