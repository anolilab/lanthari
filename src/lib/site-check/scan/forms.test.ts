import { describe, expect, it } from "vitest";

import { formsInHtml } from "@/lib/site-check/scan/forms";

/** The reader of forms: what a form holds, what stands near it, and what it does not read. */

const forms = (html: string) => formsInHtml(html).forms;
const NOTICE = '<a href="/datenschutz">Datenschutz</a>';
const hrefs = (form: ReturnType<typeof forms>[number] | undefined): string[] => (form?.near.anchors ?? []).map((anchor) => anchor.href);
const insideHrefs = (form: ReturnType<typeof forms>[number] | undefined): string[] => (form?.anchors ?? []).map((anchor) => anchor.href);

describe("what a form holds", () => {
    it("reads the controls, the buttons, the action and the traits of a form", () => {
        const [form] = forms(
            '<main><form action="/kontakt" id="Kontakt" class="Box"><input type="email" name="Email" autocomplete="email"><input name="vorname"><textarea name="nachricht"></textarea><input type="checkbox" name="x"><input type="hidden" name="t"><input type="submit" value="Absenden"><button type="submit"><b>Senden</b> jetzt</button></form></main>',
        );

        expect(form?.action).toBe("/kontakt");
        expect(form?.traits).toBe("kontakt box /kontakt");
        expect(form?.controls.map((control) => control.type)).toStrictEqual(["email", "text", "textarea", "checkbox", "hidden"]);
        expect(form?.controls[0]).toMatchObject({ autocomplete: "email", hint: "email" });
        expect(form?.buttons).toStrictEqual(["Absenden", "Senden jetzt"]);
        expect(form?.isCut).toBe(false);
    });

    it("leaves out a control a person cannot fill in", () => {
        const [form] = forms('<form><textarea name="a" readonly>Text</textarea><input type="email" name="b" disabled><input type="email" name="c"></form>');

        expect(form?.controls.map((control) => control.hint)).toStrictEqual(["c"]);
    });

    it("reads the links and the text inside a form, with entities decoded", () => {
        const [form] = forms(`<form><p>Mit Ihrer Anfrage &amp; dem ${NOTICE}</p></form>`);

        expect(form?.anchors).toStrictEqual([{ href: "/datenschutz", text: "Datenschutz" }]);
        expect(form?.text).toBe("Mit Ihrer Anfrage & dem Datenschutz");
    });

    it("does not take the choices of a select for text, or for controls", () => {
        const options = Array.from({ length: 300 }, (_, index) => `<option>Land Nummer ${String(index)}</option>`).join("");
        const [form] = forms(`<form><input type="email" name="e"><select name="land">${options}</select><p>Hinweis: ${NOTICE}</p></form>`);

        expect(form?.text).not.toContain("Land Nummer");
        expect(form?.text).toContain("Datenschutz");
        expect(form?.controls.map((control) => control.type)).toStrictEqual(["email", "select"]);
        expect(form?.isCut).toBe(false);
    });

    it("skips a form inside noscript or template, and what a script holds as text", () => {
        expect(forms('<noscript><form><input type="email"></form></noscript><template><form></form></template>')).toStrictEqual([]);
        expect(forms('<script>document.write("<form><input type=email></form>")</script>')).toStrictEqual([]);
    });

    it("reads a form that is never closed up to the end of the page", () => {
        const [form] = forms('<main><form action="/x"><input type="email" name="e"><p>Ende</p>');

        expect(form?.controls).toHaveLength(1);
        expect(form?.text).toContain("Ende");
    });
});

describe("the footer of a form and the footer of the page", () => {
    it("takes the words footer in a class inside the form, in a dialog, a card or a form, for no page footer", () => {
        const inside = forms(
            `<form><input type="email" name="e"><div class="gform_footer"><p>Siehe ${NOTICE}</p><input type="submit" value="Senden"></div></form>`,
        )[0];
        const modal = forms(
            `<div class="modal"><div class="modal-body"><form><input type="email"></form></div><div class="modal-footer"><p>${NOTICE}</p></div></div>`,
        )[0];
        const card = forms(
            `<div class="card"><div class="card-body"><form><input type="email"></form></div><div class="card-footer"><small>${NOTICE}</small></div></div>`,
        )[0];
        const own = forms(`<form><input type="email"><div class="form-footer">${NOTICE}</div></form>`)[0];

        expect(insideHrefs(inside)).toStrictEqual(["/datenschutz"]);
        expect(inside?.text).toContain("Siehe Datenschutz");
        expect(hrefs(modal)).toStrictEqual(["/datenschutz"]);
        expect(hrefs(card)).toStrictEqual(["/datenschutz"]);
        expect(insideHrefs(own)).toStrictEqual(["/datenschutz"]);
    });

    it("keeps the label of a button inside such an element", () => {
        const [form] = forms('<form><input type="email" name="email"><div class="form-footer"><button>Newsletter abonnieren</button></div></form>');

        expect(form?.buttons).toStrictEqual(["Newsletter abonnieren"]);
    });

    it("counts the footer element of an article or a section, which is the footer of that part and no footer of the page", () => {
        const [form] = forms(`<article><form><input type="email"></form><footer><small>Hinweise in der ${NOTICE}</small></footer></article>`);

        expect(hrefs(form)).toStrictEqual(["/datenschutz"]);
    });

    it("takes a footer element of the page, a div that is the footer and an element with the role of one for the footer, and leaves it out of what is near", () => {
        const element = forms(`<body><div id="app"><div><form><input type="email"></form><p>Text</p></div><footer>${NOTICE}</footer></div></body>`)[0];
        const byClass = forms(`<div id="app"><div><form><input type="email"></form></div><div class="site-footer">${NOTICE}</div></div>`)[0];
        const byRole = forms(`<div id="app"><div><form><input type="email"></form></div><div role="contentinfo">${NOTICE}</div></div>`)[0];
        const byId = forms(`<div id="app"><div><form><input type="email"></form></div><div id="footer">${NOTICE}</div></div>`)[0];
        const wrapped = forms(`<div id="app"><div><form><input type="email"></form></div><div class="footer-wrapper">${NOTICE}</div></div>`)[0];

        for (const form of [element, byClass, byRole, byId, wrapped]) {
            expect(hrefs(form)).toStrictEqual([]);
            expect(form?.isInFooter).toBe(false);
        }
    });

    it("takes a cookie banner for a context the form is not in", () => {
        const [form] = forms(`<div id="app"><div id="cookie-notice">${NOTICE}</div><div><form><input type="email"></form></div></div>`);

        expect(hrefs(form)).toStrictEqual([]);
    });

    it("takes the whole footer, with its navigation, as what is near a form in it", () => {
        const [form] = forms(
            `<footer><div class="footer-top"><div class="col"><h4>Newsletter</h4><p>Neues per Mail</p><form action="/newsletter"><input type="email" name="e"></form></div></div><div class="footer-bottom"><nav><a href="/impressum">Impressum</a> ${NOTICE}</nav></div></footer>`,
        );

        expect(form?.isInFooter).toBe(true);
        expect(hrefs(form)).toContain("/datenschutz");
    });

    it("does not give a form in the page footer what is in the page's header or its cookie banner", () => {
        const [form] = forms(`<div id="cookie-banner">${NOTICE}</div><footer><form><input type="email"></form></footer>`);

        expect(hrefs(form)).toStrictEqual([]);
    });
});

describe("what stands near a form that is not in the footer", () => {
    it("takes the sibling after and before a form straight in main or body", () => {
        const after = forms(`<main><h2>Kontakt</h2><form><input type="email"></form><small>Mit dem Absenden stimmen Sie der ${NOTICE} zu.</small></main>`)[0];
        const before = forms(`<main><p>Hinweis zur ${NOTICE}</p><form><input type="email"></form></main>`)[0];
        const body = forms(`<body><form><input type="email"></form><p>${NOTICE}</p></body>`)[0];

        expect(hrefs(after)).toStrictEqual(["/datenschutz"]);
        expect(hrefs(before)).toStrictEqual(["/datenschutz"]);
        expect(hrefs(body)).toStrictEqual(["/datenschutz"]);
    });

    it("takes only the nearest sibling, and no sibling of a sibling", () => {
        const [form] = forms(`<main><form><input type="email"></form><p>Weitere Inhalte</p><p>${NOTICE}</p></main>`);

        expect(hrefs(form)).toStrictEqual([]);
    });

    it("takes text that stands straight beside the form in no element of its own", () => {
        const [form] = forms('<main><form><input type="email"></form>Mit dem Absenden gilt der Datenschutz.</main>');

        expect(form?.near.text).toContain("Datenschutz");
    });

    it("follows a form up through wrappers that add no text of their own, and takes the siblings of each", () => {
        const wide = forms(`<section><h2>Kontakt</h2><div class="col"><form><input type="email"></form></div></section><p>${NOTICE}</p>`)[0];
        const twoLevels = forms(`<section><div class="a"><div class="b"><form><input type="email"></form></div></div><p>${NOTICE}</p></section>`)[0];
        const widgets = forms(
            `<div class="elementor-section"><div class="elementor-column"><div class="elementor-widget"><form><input type="email"></form></div></div><div class="elementor-column"><div class="elementor-widget"><p>${NOTICE}</p></div></div></div>`,
        )[0];
        const cf7 = forms(`<main><div role="form" class="wpcf7"><form><input type="email"></form></div><p>Hinweis ${NOTICE}</p></main>`)[0];

        expect(hrefs(wide)).toStrictEqual(["/datenschutz"]);
        expect(hrefs(twoLevels)).toStrictEqual(["/datenschutz"]);
        expect(hrefs(widgets)).toStrictEqual(["/datenschutz"]);
        expect(hrefs(cf7)).toStrictEqual(["/datenschutz"]);
    });

    it("takes the parent as the container when it holds text of its own", () => {
        const [form] = forms(`<main><div><form><input type="email"></form><p>Hinweis ${NOTICE}</p></div><p>Weit weg</p></main>`);

        expect(hrefs(form)).toStrictEqual(["/datenschutz"]);
        expect(form?.near.text).toContain("Hinweis");
    });

    it("stops climbing after at most a few levels", () => {
        const [form] = forms(`<div><div><div><div><div><div><form><input type="email"></form></div></div></div></div></div><p>${NOTICE}</p></div>`);

        expect(hrefs(form)).toStrictEqual([]);
    });

    it("leaves out a sibling or a container that is broad: the page's heading, a second form, a lot of text", () => {
        const heading = forms(`<div><h1>Titel</h1><form><input type="email"></form><p>Weiter unten</p><p>${NOTICE}</p></div>`)[0];
        const second = forms(`<div><form><input type="email"></form><form><input type="email"></form><p>${NOTICE}</p></div>`);
        const long = forms(`<div><form><input type="email"></form><p>${"Wort ".repeat(300)}${NOTICE}</p></div>`)[0];

        expect(hrefs(heading)).toStrictEqual([]);
        // The note after the second form is the second form's, and the first form's neighbour is a form.
        expect(second.map((form) => hrefs(form))).toStrictEqual([[], ["/datenschutz"]]);
        expect(hrefs(long)).toStrictEqual([]);
    });

    it("skips a sibling with nothing in it, such as a script, and stops at a footer", () => {
        const skipped = forms(`<main><form><input type="email"></form><script>var a = 1;</script><div></div><p>${NOTICE}</p></main>`)[0];
        const stopped = forms(`<div id="app"><div><form><input type="email"></form></div><footer>${NOTICE}</footer></div>`)[0];

        expect(hrefs(skipped)).toStrictEqual(["/datenschutz"]);
        expect(hrefs(stopped)).toStrictEqual([]);
    });
});

describe("what a form does not read", () => {
    it("says so when a form has more tokens than are read", () => {
        const [form] = forms(`<form>${'<label>Feld <input type="text" name="feld"></label>'.repeat(5000)}<p>${NOTICE}</p></form>`);

        expect(form?.isCut).toBe(true);
    });

    it("says so when a page has more forms than are read, and does not count the forms of a cart", () => {
        const many = formsInHtml('<form><input type="email"></form>'.repeat(40));
        const shop = formsInHtml(
            `${'<form class="cart"><input type="number" name="quantity"><button>In den Warenkorb</button></form>'.repeat(60)}<footer><form action="/newsletter"><input type="email"></form></footer>`,
        );

        expect(many.forms).toHaveLength(30);
        expect(many.isCut).toBe(true);
        expect(shop.forms).toHaveLength(1);
        expect(shop.isCut).toBe(false);
    });

    it("says so when the markup is nested deeper than it is followed", () => {
        expect(formsInHtml(`${"<div>".repeat(1500)}<form><input type="email"></form>`).isCut).toBe(true);
    });

    it("reads the frames of a page, and the address a frame loads later", () => {
        const { frames } = formsInHtml('<iframe src="/a"></iframe><iframe data-src="https://form.typeform.com/to/x" src="about:blank"></iframe>');

        expect(frames).toStrictEqual(["/a", "about:blank", "https://form.typeform.com/to/x"]);
    });

    it("sees a form in a shadow root, which no reader of the markup reads", () => {
        expect(formsInHtml('<div><template shadowrootmode="open"><form><input type="email"></form></template></div>')).toMatchObject({
            forms: [],
            hasShadowForm: true,
        });
        expect(formsInHtml("<template><form></form></template>").hasShadowForm).toBe(false);
    });

    it("sees an empty mount point of a script-built page, and not one that holds something", () => {
        expect(formsInHtml('<div id="root"></div><script type="module" src="/app.js"></script>').isAppShell).toBe(true);
        expect(formsInHtml('<div id="__next"><p>Inhalt</p></div><script src="/app.js"></script>').isAppShell).toBe(false);
        expect(formsInHtml('<div id="root"></div>').isAppShell).toBe(false);
    });
});

describe("hostile markup", () => {
    const BOUND_MS = 1000;

    const timed = (html: string): number => {
        const started = performance.now();

        formsInHtml(html);

        return performance.now() - started;
    };

    it("costs a bounded time with a close tag that matches nothing, repeated", () => {
        expect(timed(`${"<div>".repeat(1000)}${"</span>".repeat(100_000)}`)).toBeLessThan(BOUND_MS);
    });

    it("costs a bounded time with many forms that never close, followed by a lot of text", () => {
        expect(timed(`${'<form><input type="email">'.repeat(30)}${"Wort ".repeat(200_000)}`)).toBeLessThan(BOUND_MS);
    });

    it("keeps a bounded amount of text and links of each form", () => {
        const [form] = forms(`<form><input type="email">${"Wort ".repeat(200_000)}${'<a href="/x">Link</a>'.repeat(500)}</form>`);

        expect(form?.text.length).toBeLessThanOrEqual(6000);
        expect(form?.isCut).toBe(true);
    });

    it("reads at most a few buttons, and a few tokens of each, so unclosed buttons cost a fixed amount", () => {
        const [form] = forms(`<form><input type="email">${"<button>Los".repeat(2000)}</form>`);

        expect(form?.buttons.length).toBeLessThanOrEqual(20);
    });

    it("stays bounded on markup that never closes and on very many forms", () => {
        expect(forms(`${"<div>".repeat(5000)}<form><input type="email"></form>`).length).toBeLessThanOrEqual(1);
        expect(forms('<form><input type="email"></form>'.repeat(500))).toHaveLength(30);
    });
});
