import { describe, expect, it } from "vitest";

import { vendorOnPage } from "@/lib/site-check/rules/legal/page-hosts";
import { pageAt } from "@/lib/site-check/rules/seo/fixtures";
import type { VendorEntry } from "@/lib/site-check/vendors/registry";

/** The vendor is invented. The pages are the shapes that the chat, review and overlay rules read. */

const VENDORS: VendorEntry[] = [
    {
        confidence: "confirmed",
        hosts: ["cdn.vendor.example.test"],
        role: "other",
        source: { readOn: "2026-12-21", url: "https://vendor.example.test/docs" },
        vendor: "Vendor",
    },
];
const ADDRESS = "https://cdn.vendor.example.test/w.js";
const on = (scripts: string, options?: { strictInline?: boolean }) =>
    vendorOnPage(pageAt("/", `<html><body><main>x</main>${scripts}</body></html>`), VENDORS, options)?.vendor;
const both = (scripts: string) => [on(scripts), on(scripts, { strictInline: true })];

describe("vendorOnPage", () => {
    const loader = `<script>var s=document.createElement("script");s.src="${ADDRESS}";document.head.appendChild(s)</script>`;

    it("finds a script address, a frame and an inline loader, strictly or not", () => {
        expect(both(`<script src="${ADDRESS}"></script>`)).toStrictEqual(["Vendor", "Vendor"]);
        expect(both(`<iframe src="${ADDRESS}"></iframe>`)).toStrictEqual(["Vendor", "Vendor"]);
        expect(both(loader)).toStrictEqual(["Vendor", "Vendor"]);
    });

    it("never counts a data block or a template, whatever it names, also when it carries the address as its src", () => {
        const inert = [
            `<script type="application/json">{"a":"${ADDRESS}"}</script>`,
            `<script type="application/ld+json">{"articleBody":"${ADDRESS}"}</script>`,
            `<script type="importmap">{"imports":{"w":"${ADDRESS}"}}</script>`,
            `<script type="text/x-template"><script src="${ADDRESS}"></script></script>`,
            `<script type="text/template">${ADDRESS}</script>`,
            `<script type="application/json" src="${ADDRESS}"></script>`,
        ].join("");

        expect(both(inert)).toStrictEqual([undefined, undefined]);
        expect(both(`${inert}<script src="${ADDRESS}"></script>`)).toStrictEqual(["Vendor", "Vendor"]);
    });

    it.each([
        ["Cloudflare Rocket Loader", `<script type="0a1b2c3d4e-text/javascript" src="${ADDRESS}"></script>`],
        ["WP Rocket", `<script type="rocketlazyloadscript" data-rocket-src="${ADDRESS}"></script>`],
        ["LiteSpeed", `<script type="litespeed/javascript" data-src="${ADDRESS}"></script>`],
        ["Partytown", `<script type="text/partytown" src="${ADDRESS}"></script>`],
        ["a held-back script with a consent mark", `<script type="text/plain" data-cookieconsent="marketing" src="${ADDRESS}"></script>`],
        ["a held-back script of Usercentrics", `<script type="text/plain" data-usercentrics="Vendor" src="${ADDRESS}"></script>`],
        ["a held-back script of Borlabs", `<script type="text/template" data-borlabs-cookie-script-blocker-id="x" src="${ADDRESS}"></script>`],
        ["a held-back script with a category", `<script type="text/plain" data-categories="marketing" src="${ADDRESS}"></script>`],
        ["a held-back script of a consent platform", `<script type="text/plain" data-cmp-vendor="1" src="${ADDRESS}"></script>`],
        [
            "a held-back inline loader",
            `<script type="text/plain" data-cookieconsent="marketing">var s=document.createElement("script");s.src="${ADDRESS}";document.head.appendChild(s)</script>`,
        ],
    ])("counts %s, in both modes: the site uses it", (_name, scripts) => {
        expect(both(scripts)).toStrictEqual(["Vendor", "Vendor"]);
    });

    it("counts a script of another type in the plain mode, as it always did, and not strictly", () => {
        expect(both(`<script type="text/plain" src="${ADDRESS}"></script>`)).toStrictEqual(["Vendor", undefined]);
        expect(both(`<script type="text/plain">var s="${ADDRESS}";s.src=s</script>`)).toStrictEqual(["Vendor", undefined]);
    });

    it("reads the type from the attribute and not from a query string that says type", () => {
        expect(both(`<script src="${ADDRESS}?type=application/json"></script>`)).toStrictEqual(["Vendor", "Vendor"]);
        expect(both(`<script data-type="application/json" src="${ADDRESS}"></script>`)).toStrictEqual(["Vendor", "Vendor"]);
    });

    it("counts an address in a string next to a loading construct only strictly, and keeps the plain mode as it was", () => {
        const payload = `<script>self.__next_f.push([1,"see ${ADDRESS}"])</script>`;
        const config = '<script>var c={hosts:["cdn.vendor.example.test"]};</script>';
        const dataLayer = `<script>window.dataLayer.push({src:"${ADDRESS}"});var s=document.createElement("script");</script>`;
        const configObject = `<script>var widget={src:"${ADDRESS}"};</script>`;
        const escapedJson = String.raw`<script>self.__next_f.push([1,"{\"src\":\"${ADDRESS}\"}"]);s.src=1</script>`;

        for (const script of [payload, config, dataLayer, configObject, escapedJson]) {
            expect(on(script, { strictInline: true }), script).toBeUndefined();
            expect(on(script), script).toBe("Vendor");
        }
    });

    it.each([
        `s.src = '${ADDRESS}'`,
        `s.setAttribute("src", "${ADDRESS}")`,
        `import("${ADDRESS}")`,
        `importScripts("${ADDRESS}")`,
        `jQuery.getScript("${ADDRESS}")`,
        `s.src=\`//cdn.vendor.example.test/w.js\``,
    ])("counts the loading construct %s strictly", (statement) => {
        expect(on(`<script>${statement}</script>`, { strictInline: true })).toBe("Vendor");
    });
});
