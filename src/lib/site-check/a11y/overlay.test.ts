import { describe, expect, it } from "vitest";

import { OVERLAY_VENDORS, overlaysOf } from "@/lib/site-check/a11y/overlay";
import { pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";

/** Pages are invented, the widget addresses are the ones the vendors' own pages name (read on 2026-12-21, see `overlay.ts`). */

const withScript = (script: string, path = "/") => pageAt(path, `<html><body><main><h1>Willkommen</h1></main>${script}</body></html>`);

/** The snippet of the vendors builds the address in a script, the way UserWay's and accessiBe's install code does. */
const BUILT =
    '<script>(function(d){var s=d.createElement("script");s.setAttribute("data-account","X");s.setAttribute("src","https://cdn.userway.org/widget.js");(d.body||d.head).appendChild(s)})(document)</script>';

describe("overlaysOf", () => {
    it.each([
        ["accessiBe", '<script src="https://acsbapp.com/apps/app/dist/js/app.js" async></script>'],
        ["UserWay", '<script src="https://cdn.userway.org/widget.js" data-account="X"></script>'],
        ["AudioEye", '<script src="https://wsv3cdn.audioeye-services.com/aem.js"></script>'],
        ["EqualWeb", '<script src="https://cdn.equalweb.com/core/5.2.8/accessibility.js" integrity="sha512-x" crossorigin="anonymous"></script>'],
        ["Recite Me", '<script src="https://cdn.reciteme.com/reciteme_toolbar_launcher.min.js"></script>'],
    ])("finds %s by the address of its script", (vendor, script) => {
        expect(overlaysOf(scan([withScript(script)]), [])).toStrictEqual({ overlays: [{ url: "https://example.test/", vendor }] });
    });

    it("finds a widget whose install snippet builds the address in an inline script", () => {
        expect(overlaysOf(scan([withScript(BUILT)]), undefined)).toStrictEqual({ overlays: [{ url: "https://example.test/", vendor: "UserWay" }] });
    });

    it("finds a widget in a frame, and on a page other than the start page, naming that page", () => {
        const frame = '<iframe src="https://cdn.equalweb.com/widget"></iframe>';

        expect(overlaysOf(scan([withScript(""), withScript(frame, "/hilfe")]), [])).toStrictEqual({
            overlays: [{ url: "https://example.test/hilfe", vendor: "EqualWeb" }],
        });
    });

    it("finds a widget the browser saw before any click, when the page source does not show it, naming the start page", () => {
        expect(overlaysOf(scan([withScript("")]), ["cdn.userway.org", "www.googletagmanager.com"])).toStrictEqual({
            overlays: [{ url: "https://example.test/", vendor: "UserWay" }],
        });
    });

    it("lists a vendor once, with the first page that shows it, and a second vendor beside it", () => {
        const pages = [
            withScript('<script src="https://acsbapp.com/apps/app/dist/js/app.js"></script>'),
            withScript(BUILT, "/b"),
            withScript('<script src="https://acsbapp.com/x.js"></script>', "/c"),
        ];

        expect(overlaysOf(scan(pages), ["acsbapp.com"]).overlays).toStrictEqual([
            { url: "https://example.test/", vendor: "accessiBe" },
            { url: "https://example.test/b", vendor: "UserWay" },
        ]);
    });

    it("does not count a mention in the text, a link to the vendor, or a look-alike host", () => {
        const text = '<p>Wir haben cdn.userway.org und acsbapp.com ausprobiert.</p><a href="https://cdn.userway.org/docs">Docs</a>';
        const lookAlike = '<script src="https://evil-cdn.userway.org.example.test/widget.js"></script><script src="https://notacsbapp.com/app.js"></script>';

        expect(overlaysOf(scan([withScript(text)]), [])).toStrictEqual({ overlays: [] });
        expect(overlaysOf(scan([withScript(lookAlike)]), ["evil-cdn.userway.org.example.test", "acsbapp.com.example.test"])).toStrictEqual({ overlays: [] });
    });

    it("does not count a page that did not answer with 200, and says nothing for a site without a widget", () => {
        const gone = pageAt("/gone", '<script src="https://cdn.userway.org/widget.js"></script>', { status: 404 });

        expect(overlaysOf(scan([withScript(""), gone]), [])).toStrictEqual({ overlays: [] });
    });

    it("counts a script that a consent tool holds back and marks, because the site uses the widget, and not one that is only moved behind text/plain or a template", () => {
        const marked = [
            '<script type="text/plain" data-cookieconsent="marketing" src="https://cdn.userway.org/widget.js"></script>',
            '<script type="text/template" data-borlabs-cookie-script-blocker-id="a" src="https://acsbapp.com/apps/app/dist/js/app.js"></script>',
            '<script type="text/plain" data-usercentrics="X">var s=document.createElement("script");s.src="https://cdn.equalweb.com/core.js";document.body.appendChild(s)</script>',
        ];
        const unmarked = [
            '<script type="text/plain" src="https://cdn.userway.org/widget.js"></script>',
            "<script type='text/template' data-src=\"https://acsbapp.com/apps/app/dist/js/app.js\">x</script>",
            '<script type="text/plain">var s=document.createElement("script");s.src="https://cdn.equalweb.com/core.js";document.body.appendChild(s)</script>',
        ];

        expect(marked.map((script) => overlaysOf(scan([withScript(script)]), []).overlays.map((entry) => entry.vendor))).toStrictEqual([
            ["UserWay"],
            ["accessiBe"],
            ["EqualWeb"],
        ]);
        expect(unmarked.map((script) => overlaysOf(scan([withScript(script)]), []).overlays)).toStrictEqual([[], [], []]);
        expect(overlaysOf(scan([withScript(`${unmarked[0]}<script src="https://cdn.userway.org/widget.js"></script>`)]), []).overlays).toStrictEqual([
            { url: "https://example.test/", vendor: "UserWay" },
        ]);
        expect(overlaysOf(scan([withScript('<script type="text/javascript" src="https://cdn.userway.org/widget.js"></script>')]), []).overlays).toHaveLength(1);
    });

    it("counts a widget that a speed plugin loads later, and does not count a configuration object that holds the address under src", () => {
        const later = '<script type="rocketlazyloadscript" data-rocket-src="https://cdn.userway.org/widget.js"></script>';
        const config = '<script>window.dataLayer.push({src:"https://cdn.userway.org/widget.js"});var c={src:"https://acsbapp.com/app.js"};</script>';

        expect(overlaysOf(scan([withScript(later)]), []).overlays.map((entry) => entry.vendor)).toStrictEqual(["UserWay"]);
        expect(overlaysOf(scan([withScript(config)]), []).overlays).toStrictEqual([]);
    });

    it("does not count an address that a data block, a framework payload, a configuration or a template only names", () => {
        const named = [
            '<script id="__NEXT_DATA__" type="application/json">{"article":"Wir haben https://cdn.userway.org/widget.js getestet"}</script>',
            '<script>self.__next_f.push([1,"Wir haben https://cdn.userway.org/widget.js getestet"])</script>',
            '<script>self.__next_f.push([1,"{\\"src\\":\\"https://acsbapp.com/apps/app/dist/js/app.js\\"}"])</script>',
            '<script type="application/ld+json">{"@type":"Article","articleBody":"acsbapp.com und https://cdn.userway.org/widget.js"}</script>',
            '<script>var consent={services:[{hosts:["cdn.userway.org","acsbapp.com"]}]};</script>',
            '<script>var consent={src:"cdn.userway.org"};</script>',
            '<script type="text/x-template"><script src="https://cdn.userway.org/widget.js"></script></script>',
            '<script type="text/x-template" src="https://cdn.userway.org/widget.js"></script>',
            '<script type="application/json" src="https://cdn.userway.org/widget.js"></script>',
        ].join("");

        expect(overlaysOf(scan([withScript(named)]), [])).toStrictEqual({ overlays: [] });
    });

    it("counts an inline loader whatever the quotes or the scheme, and a script type that is JavaScript", () => {
        const loaders = [
            "<script>var s=document.createElement('script');s.src='//cdn.userway.org/widget.js';document.head.appendChild(s)</script>",
            '<script type="module">import("https://acsbapp.com/apps/app/dist/js/app.js")</script>',
            '<script type="text/javascript">var s=document.createElement(`script`);s.src=`https://cdn.equalweb.com/core.js`;document.body.appendChild(s)</script>',
        ];

        expect(
            overlaysOf(scan(loaders.map((loader, index) => withScript(loader, `/${String(index)}`))), []).overlays.map((entry) => entry.vendor),
        ).toStrictEqual(["UserWay", "accessiBe", "EqualWeb"]);
    });

    it("does not know the legacy AudioEye host, whose source does not say whose it is", () => {
        expect(overlaysOf(scan([withScript('<script src="https://wsmcdn.audioeye.com/aem.js"></script>')]), ["wsmcdn.audioeye.com"]).overlays).toStrictEqual(
            [],
        );
    });

    it("says nothing can be said when no widget was found and the browser did not capture the start page, with its reason, and not when it did or a widget was found", () => {
        const page = scan([withScript("")]);

        expect(overlaysOf(page, undefined)).toStrictEqual({ gap: { reason: "browser-unavailable", url: "https://example.test/" }, overlays: [] });
        expect(overlaysOf(page, undefined, "busy")).toStrictEqual({ gap: { reason: "busy", url: "https://example.test/" }, overlays: [] });
        expect(overlaysOf(page, [])).toStrictEqual({ overlays: [] });
        expect(overlaysOf(scan([withScript(BUILT)]), undefined).gap).toBeUndefined();
    });

    it("reads a page of many unclosed script tags in one pass", () => {
        const started = performance.now();
        const hostile = withScript('<script type="text/plain" '.repeat(20_000));

        expect(overlaysOf(scan([hostile]), []).overlays).toStrictEqual([]);
        expect(performance.now() - started).toBeLessThan(2000);
    });

    it("says why nothing can be said when no widget was found and the start page was not read, and says nothing when it was read", () => {
        const unread = scan([], { incomplete: [{ reason: "timeout", role: "start", url: "https://example.test/" }] });

        expect(overlaysOf(unread, [])).toStrictEqual({ gap: { reason: "timeout", url: "https://example.test/" }, overlays: [] });
        expect(overlaysOf(scan([withScript("")]), []).gap).toBeUndefined();
        expect(overlaysOf(unread, ["cdn.userway.org"]).gap).toBeUndefined();
    });
});

describe("the vendor list", () => {
    it("gives each vendor a host, a confirmed source and a date, and no host twice", () => {
        const hosts = OVERLAY_VENDORS.flatMap((entry) => entry.hosts);

        for (const entry of OVERLAY_VENDORS) {
            expect(entry.confidence, entry.vendor).toBe("confirmed");
            expect(entry.source.url, entry.vendor).toMatch(/^https:\/\//);
            expect(entry.source.readOn, entry.vendor).toBe("2026-12-21");
            expect(entry.hosts.length, entry.vendor).toBeGreaterThan(0);
        }

        expect(new Set(hosts).size).toBe(hosts.length);
    });

    it("holds exactly the vendors that were chosen, so adding one is a decision", () => {
        expect(OVERLAY_VENDORS.map((entry) => entry.vendor)).toStrictEqual(["accessiBe", "UserWay", "AudioEye", "EqualWeb", "Recite Me"]);
    });
});
