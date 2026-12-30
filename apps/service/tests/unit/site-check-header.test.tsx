import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { SiteCheckHeader } from "../../src/components/app/site-check-header";

// Rendered alone there is no connection, and an action is only called by a click: none is made here, so the value must not be in the markup.
const reveal = vi.fn();

vi.mock("@lunora/react", () => ({
    useAction: () => ({ call: reveal, pending: false }),
}));

const VALUE = "VALUE-CANARY-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

const render = (props: { canManage: boolean; verified: boolean }): string =>
    renderToStaticMarkup(createElement(I18nProvider, { i18n: setupI18n({ locale: "de", messages: { de: {} } }) }, createElement(SiteCheckHeader, { ...props, shard: { shardKey: "org" }, siteId: "site1" })));

describe("the settings section for the secret header", () => {
    it("is shown to an owner or admin of a site with a confirmed domain, with the heading, the header name and how to use it", () => {
        const html = render({ canManage: true, verified: true });

        expect(html).toContain("Prüfung in der Bot-Abwehr zulassen");
        expect(html).toContain("X-Lanthari-Check");
        expect(html).toContain("Cloudflare");
        expect(html).toContain("Andere Firewalls");
        expect(html).toContain("Wer den Wert kennt, kann die Bot-Abwehr dieser Website umgehen");
        expect(html).toContain("Die kostenlose Prüfung");
        expect(html).toContain("Neu erzeugen");
    });

    it("hides the value until it is asked for, and has no copy button until there is a value", () => {
        const html = render({ canManage: true, verified: true });

        expect(html).toContain("Wert anzeigen");
        expect(html).not.toContain("Kopieren");
        expect(html).not.toContain("Wert verbergen");
        expect(html).not.toContain(VALUE);
        expect(html).toContain("••••");
        // The placeholder is hidden from a screen reader, which is told "verborgen" instead of dots.
        expect(html).toMatch(/aria-hidden="true">•+<\/span><span class="sr-only">verborgen<\/span>/);
        // Rendering asked the server for nothing.
        expect(reveal).not.toHaveBeenCalled();
    });

    it("is not shown to a role that may not manage it", () => {
        expect(render({ canManage: false, verified: true })).toBe("");
    });

    it("is not shown for a site whose domain is not confirmed", () => {
        expect(render({ canManage: true, verified: false })).toBe("");
        expect(render({ canManage: false, verified: false })).toBe("");
    });
});

describe("the route", () => {
    it("asks for the section only for owners and admins of a verified site, and the action it asks is the one the server guards", async () => {
        const { readFileSync } = await import("node:fs");
        const route = readFileSync(new URL("../../src/routes/_app.sites.$siteId.index.tsx", import.meta.url), "utf8");
        const { can } = await import("../../lunora/lib/permissions");

        expect(route).toMatch(/verified && can\(orgRole, "checkHeader\.manage"\)[\s\S]*?<SiteCheckHeader/);
        // Keyed by the site, so a revealed value never carries over to the next site on client navigation.
        expect(route).toContain("<SiteCheckHeader canManage key={siteId}");
        expect(can("owner", "checkHeader.manage") && can("admin", "checkHeader.manage")).toBe(true);
        expect(can("member", "checkHeader.manage") || can("viewer", "checkHeader.manage") || can("client", "checkHeader.manage")).toBe(false);
    });
});
