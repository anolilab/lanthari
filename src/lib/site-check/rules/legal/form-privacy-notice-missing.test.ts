/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import { describe, expect, it } from "vitest";

import { areaContext } from "@/lib/site-check/legal-area";
import { toJsonReport } from "@/lib/site-check/report/json";
import { buildReport } from "@/lib/site-check/report/model";
import catalogProblems from "@/lib/site-check/rules/catalog";
import formPrivacyNoticeMissingRule from "@/lib/site-check/rules/legal/form-privacy-notice-missing";
import { FILLER, FOOTER, site } from "@/lib/site-check/rules/legal/fixtures";
import newsletterDoubleOptInQuestionRule from "@/lib/site-check/rules/legal/newsletter-double-opt-in-question";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { pageAt } from "@/lib/site-check/rules/seo/fixtures";

/** Pages are invented. A form is judged on the page source only, so every case is a piece of markup. */

const page = (body: string, footer = FOOTER): string =>
    `<html><body><header><nav><a href="/ueber">Über uns</a></nav></header><main><h1>Willkommen</h1><p>${FILLER}</p>${body}</main>${footer}</body></html>`;

const CONTACT_FIELDS =
    '<label>Name <input type="text" name="name"></label><label>E-Mail <input type="email" name="email"></label><label>Nachricht <textarea name="message"></textarea></label>';
const NEWSLETTER_FIELDS = '<label>E-Mail <input type="email" name="email" placeholder="Ihre E-Mail"></label>';

const contactForm = (inner = ""): string => `<form action="/kontakt" method="post">${CONTACT_FIELDS}${inner}<button type="submit">Senden</button></form>`;
const newsletterForm = (inner = "", button = "Zum Newsletter anmelden"): string =>
    `<form action="/newsletter" method="post">${NEWSLETTER_FIELDS}${inner}<button type="submit">${button}</button></form>`;

const NOTICE_LINK = '<a href="/datenschutz">Datenschutzerklärung</a>';

const run = (start: string, extra: Parameters<typeof site>[0] = {}) => runRules([formPrivacyNoticeMissingRule], site({ start, ...extra }));
const ask = (start: string, extra: Parameters<typeof site>[0] = {}) => runRules([newsletterDoubleOptInQuestionRule], site({ start, ...extra }));

const states = (findings: ReturnType<typeof run>): string[] => findings.map((finding) => finding.state);

describe("legal-form-privacy-notice-missing", () => {
    describe("a form with a note", () => {
        it("is not reported when the privacy policy is linked in the form", () => {
            expect(run(page(contactForm(`<p>Mehr dazu in der ${NOTICE_LINK}.</p>`)))).toStrictEqual([]);
        });

        it("is not reported when the form says the word in its own text", () => {
            expect(run(page(contactForm('<label><input type="checkbox" name="dsgvo"> Ich habe den Datenschutz gelesen</label>')))).toStrictEqual([]);
        });

        it("is not reported when the note stands beside the form, in the form's container", () => {
            const body = `<div class="kontakt">${contactForm()}<p class="klein">Angaben nach der ${NOTICE_LINK}.</p></div>`;

            expect(run(page(body))).toStrictEqual([]);
        });

        it("is not reported when the note stands one level further up, the form's parent holding nothing else", () => {
            const body = `<section><div class="wrap">${contactForm()}</div><p>${NOTICE_LINK}</p></section>`;

            expect(run(page(body))).toStrictEqual([]);
        });

        it("is not reported when the link goes to the site's privacy page whatever its text says", () => {
            expect(run(page(contactForm('<a href="/datenschutz">Mehr erfahren</a>')))).toStrictEqual([]);
        });

        it("is not reported when the form is in the footer and the footer links the privacy policy", () => {
            const footer = `<footer><form action="/newsletter">${NEWSLETTER_FIELDS}<button>Zum Newsletter anmelden</button></form><a href="/impressum">Impressum</a> ${NOTICE_LINK}</footer>`;

            expect(run(page("", footer))).toStrictEqual([]);
        });
    });

    describe("a form without a note", () => {
        it("is reported with its fields, its action and the page", () => {
            const findings = run(page(contactForm()));

            expect(findings).toMatchObject([
                {
                    kind: "heuristic",
                    needsLegalReview: true,
                    page: "https://example.test/",
                    severity: "medium",
                    state: "not-found-by-text-search",
                    values: {
                        count: 1,
                        fieldsDe: "E-Mail-Feld, Namensfeld und Textfeld",
                        form: "/kontakt",
                        kindDe: "Formular",
                        signature: "email, name, textarea",
                    },
                },
            ]);
        });

        it("is reported when the only privacy link is in the footer of the page, which is not beside the form", () => {
            // The shared footer links the privacy policy; the form stands in the main area.
            expect(FOOTER).toContain("/datenschutz");
            expect(states(run(page(contactForm())))).toStrictEqual(["not-found-by-text-search"]);
        });

        it("is reported when the form sits in a container of the page whose footer holds the link", () => {
            const wrapped = `<div id="app"><main><h1>Willkommen</h1><div class="box">${contactForm()}</div></main>${FOOTER}</div>`;

            expect(states(run(`<html><body>${wrapped}</body></html>`))).toStrictEqual(["not-found-by-text-search"]);
        });

        it("is reported when the privacy link sits in a footer that is a div and no footer element", () => {
            const html = `<html><body><div id="page"><p>${FILLER}</p>${contactForm()}<div class="site-footer"><a href="/datenschutz">Datenschutz</a></div></div></body></html>`;
            const contentinfo = `<html><body><div id="page"><p>${FILLER}</p>${contactForm()}<div role="contentinfo"><a href="/datenschutz">Datenschutz</a></div></div></body></html>`;

            expect(states(run(html))).toStrictEqual(["not-found-by-text-search"]);
            expect(states(run(contentinfo))).toStrictEqual(["not-found-by-text-search"]);
        });

        it("is reported when the only note is in the page's wrapper, beyond the form's neighbour: the wrapper holds the page's heading", () => {
            const html = `<html><body><div id="page"><h1>Willkommen</h1><p>${FILLER}</p>${contactForm()}<p>Weitere Inhalte</p><div class="seitenende"><a href="/datenschutz">Datenschutz</a></div></div></body></html>`;

            expect(states(run(html))).toStrictEqual(["not-found-by-text-search"]);
        });

        it("is reported when the wrapper holds more text than a note", () => {
            const long = `<div id="wrap">${contactForm()}<p>${"Text über unser Angebot. ".repeat(60)}</p><p><a href="/datenschutz">Datenschutz</a></p></div>`;

            expect(states(run(page(long)))).toStrictEqual(["not-found-by-text-search"]);
        });

        it("takes the note after the second of two forms as the second form's, and reports the first", () => {
            const second = `<div id="wrap">${contactForm()}${newsletterForm()}<p><a href="/datenschutz">Datenschutz</a></p></div>`;

            expect(run(page(second))).toMatchObject([{ values: { form: "/kontakt", signature: "email, name, textarea" } }]);
        });

        it("does not take the text of a cookie banner in the wrapper as a note at the form", () => {
            const html = page(
                `<div id="wrap"><div class="cookie-banner"><p>Wir setzen Cookies ein, siehe <a href="/datenschutz">Datenschutz</a></p></div>${contactForm()}</div>`,
            );

            expect(states(run(html))).toStrictEqual(["not-found-by-text-search"]);
        });

        it("still finds a note in a box that has its own heading", () => {
            const box = `<div class="newsletter-box"><h3>Newsletter</h3>${newsletterForm()}<p class="consent-text">Hinweise in der ${NOTICE_LINK}.</p></div>`;

            expect(run(page(box))).toStrictEqual([]);
        });

        it("is reported when the form is in the footer and the privacy link is in a header or a navigation it is not in", () => {
            const footer = `<footer><form action="/newsletter">${NEWSLETTER_FIELDS}<button>Zum Newsletter anmelden</button></form></footer>`;
            const html = `<html><body><header><nav>${NOTICE_LINK}</nav></header><main><p>${FILLER}</p></main>${footer}</body></html>`;

            expect(states(run(html))).toStrictEqual(["not-found-by-text-search"]);
        });

        it("is reported for a newsletter form and says so", () => {
            expect(run(page(newsletterForm()))).toMatchObject([
                { values: { fieldsDe: "E-Mail-Feld", form: "/newsletter", kindDe: "Newsletter-Formular", signature: "newsletter: email" } },
            ]);
        });

        it("is reported once for the same form on several pages, with the pages named", () => {
            const input = site({
                extraPages: [pageAt("/a", page(contactForm())), pageAt("/b", page(contactForm()))],
                start: page(contactForm()),
            });
            const findings = runRules([formPrivacyNoticeMissingRule], input);

            expect(findings).toHaveLength(1);
            expect(findings[0]).toMatchObject({ page: "https://example.test/", values: { count: 3 } });
            expect(String(findings[0]?.values.listedDe)).toBe("/, /a, /b");
        });

        it("names only the pages that lack the note when the same form has it on another page", () => {
            const input = site({ extraPages: [pageAt("/a", page(contactForm(NOTICE_LINK)))], start: page(contactForm()) });

            expect(runRules([formPrivacyNoticeMissingRule], input)).toMatchObject([{ values: { count: 1, listedDe: "/" } }]);
        });

        it("is reported once for each different form", () => {
            expect(states(run(page(`${contactForm()}${newsletterForm()}`)))).toStrictEqual(["not-found-by-text-search", "not-found-by-text-search"]);
        });

        it("is reported for a form that has a name field and nothing else", () => {
            expect(run(page('<form action="/x"><input type="text" name="vorname"><button>Los</button></form>'))).toMatchObject([
                { values: { fieldsDe: "Namensfeld" } },
            ]);
        });
    });

    describe("a form that is none of this rule's business", () => {
        it("leaves out a search form", () => {
            expect(run(page('<form role="search" action="/suche"><input type="text" name="q"><button>Suchen</button></form>'))).toStrictEqual([]);
            expect(run(page('<form action="/s"><input type="search" name="email"><button>Los</button></form>'))).toStrictEqual([]);
        });

        it("leaves out a login form and a registration with a password", () => {
            expect(
                run(page('<form action="/login"><input type="email" name="email"><input type="password" name="pw"><button>Anmelden</button></form>')),
            ).toStrictEqual([]);
            expect(
                run(
                    page(
                        '<form action="/konto"><input type="text" name="name"><input type="email" name="email"><input type="password" name="pw"><button>Registrieren</button></form>',
                    ),
                ),
            ).toStrictEqual([]);
        });

        it("leaves out a sign-in with an e-mail address only, when it never mentions a newsletter", () => {
            expect(run(page('<form action="/magic"><input type="email" name="email"><button>Anmelden</button></form>'))).toStrictEqual([]);
        });

        it("does not leave out a sign-up that names a newsletter, whatever the button says", () => {
            expect(states(run(page(newsletterForm("", "Anmelden"))))).toStrictEqual(["not-found-by-text-search"]);
        });

        it("reports an event sign-up with a name, an e-mail address and a message, whatever its action or class says", () => {
            const signup =
                '<form action="/anmeldung" class="konto-form"><input name="name"><input type="email" name="email"><textarea name="m"></textarea><button>Anmelden</button></form>';

            expect(run(page(signup))).toMatchObject([
                { state: "not-found-by-text-search", values: { form: "/anmeldung", signature: "email, name, textarea" } },
            ]);
        });

        it("leaves out a checkout, a payment and a coupon form", () => {
            expect(
                run(
                    page(
                        '<form action="/checkout" class="checkout"><input type="text" name="vorname"><input type="email" name="email"><button>Weiter</button></form>',
                    ),
                ),
            ).toStrictEqual([]);
            expect(run(page('<form action="/pay"><input type="text" name="name" autocomplete="cc-name"><button>Zahlen</button></form>'))).toStrictEqual([]);
            expect(run(page('<form action="/gutschein"><input type="email" name="email"><button>Einlösen</button></form>'))).toStrictEqual([]);
        });

        it("leaves out a password reset that asks only for an e-mail address", () => {
            expect(run(page('<form action="/passwort-vergessen"><input type="email" name="email"><button>Zurücksetzen</button></form>'))).toStrictEqual([]);
        });

        it("leaves out a form without a field for an e-mail address, a name or free text", () => {
            expect(run(page('<form action="/x"><input type="text" name="plz"><select name="land"></select><button>Los</button></form>'))).toStrictEqual([]);
            expect(run(page('<form action="/x"><input type="checkbox" name="agb"><button>Los</button></form>'))).toStrictEqual([]);
        });

        it("leaves out a form inside a noscript element", () => {
            expect(run(page(`<noscript>${contactForm()}</noscript>`))).toStrictEqual([]);
        });
    });

    describe("a form that is not in the page source", () => {
        it("is not tested, never clean, when a form service's script is on the page", () => {
            const html = page('<div id="hubspot-form"></div><script src="https://js.hsforms.net/forms/embed/v2.js"></script>');

            expect(run(html)).toMatchObject([{ state: "not-tested", values: { count: 1, reason: "form-not-in-source", url: "https://example.test/" } }]);
        });

        it("is not tested when an inline script builds the address of a form service", () => {
            const loader =
                '<script>var s=document.createElement("script");s.src="https://js.hsforms.net/forms/embed/v2.js";document.head.appendChild(s)</script>';

            expect(run(page(loader))).toMatchObject([{ state: "not-tested", values: { reason: "form-not-in-source" } }]);
        });

        it("does not take a mention of a form service in the text for one", () => {
            expect(run(page("<p>Wir haben typeform.com und list-manage.com ausprobiert.</p>"))).toStrictEqual([]);
        });

        it("is not tested, never clean, for a page a script builds: almost no text and no form in its source", () => {
            const input = site({
                extraPages: [pageAt("/app", '<html><body><div id="root"></div><script type="module" src="/app.js"></script></body></html>')],
            });
            const findings = runRules([formPrivacyNoticeMissingRule], input);

            expect(findings).toMatchObject([{ state: "not-tested", values: { count: 1, reason: "page-built-by-script", url: "https://example.test/app" } }]);
        });

        it("is not tested when a form service's frame is on the page", () => {
            expect(run(page('<iframe src="https://form.typeform.com/to/abc123"></iframe>'))).toMatchObject([
                { state: "not-tested", values: { reason: "form-not-in-source" } },
            ]);
        });

        it("is not tested when a frame shows a page of a form on the site itself", () => {
            expect(run(page('<iframe src="/newsletter-formular"></iframe>'))).toMatchObject([
                { state: "not-tested", values: { reason: "form-not-in-source" } },
            ]);
        });

        it("is not tested when the browser met a form service's host on the start page, and the source shows nothing", () => {
            const input = site({ hosts: ["static.list-manage.com"] });

            expect(runRules([formPrivacyNoticeMissingRule], input)).toMatchObject([{ state: "not-tested", values: { reason: "form-not-in-source" } }]);
        });

        it("still reports a form that is in the source on the same page", () => {
            const html = page(`${contactForm()}<iframe src="https://form.typeform.com/to/abc123"></iframe>`);

            expect(states(run(html))).toStrictEqual(["not-found-by-text-search", "not-tested"]);
        });

        it("is not reported, and not tested, for an ordinary frame such as a map or a video", () => {
            expect(run(page('<iframe src="https://www.openstreetmap.org/export/embed.html"></iframe>'))).toStrictEqual([]);
        });

        it("is not tested when the page was cut at the size limit, not read as having no form", () => {
            const input = site({ extraPages: [pageAt("/lang", page(contactForm()), { truncated: true })] });
            const findings = runRules([formPrivacyNoticeMissingRule], input);

            expect(findings.filter((finding) => finding.state === "not-tested")).toMatchObject([
                { values: { reason: "truncated", url: "https://example.test/lang" } },
            ]);
        });
    });

    it("says nothing about a site with no form at all", () => {
        expect(run(page(""))).toStrictEqual([]);
    });

    it("runs for Germany and Austria and is not applicable for Switzerland, whose DSG Art. 19 has no counterpart rule yet", () => {
        const input = site({ start: page(contactForm()) });
        const inArea = (area: "at" | "ch" | "de", euTarget = false) =>
            runRules([formPrivacyNoticeMissingRule], input, areaContext({ area, areaRules: area === "ch" ? ["ch"] : [], euTarget }));

        expect(states(inArea("de"))).toStrictEqual(["not-found-by-text-search"]);
        expect(states(inArea("at"))).toStrictEqual(["not-found-by-text-search"]);
        expect(inArea("ch")).toMatchObject([{ state: "not-applicable", values: { reason: "law-elsewhere" } }]);
        expect(states(inArea("ch", true))).toStrictEqual(["not-found-by-text-search"]);
    });

    it("has a complete catalog for its values, in both languages", () => {
        const samples = run(page(contactForm()), { extraPages: [pageAt("/a", page(contactForm()))] }).map((finding) => finding.values);

        expect(catalogProblems(formPrivacyNoticeMissingRule, samples)).toStrictEqual([]);
        expect(
            catalogProblems(
                formPrivacyNoticeMissingRule,
                run(page(newsletterForm())).map((finding) => finding.values),
            ),
        ).toStrictEqual([]);
    });

    it("words the finding as an observation for a person to judge, and says what it did not read", () => {
        const { de, en } = formPrivacyNoticeMissingRule.messages;

        expect(formPrivacyNoticeMissingRule.fix?.requiresHumanReview).toBe(true);
        expect(de.observation).toContain("Quelltext");
        expect(de.observation).toContain("Footer");
        expect(de.recommendation).toContain("fachkundigen Prüfung");
        expect(en.observation).toContain("page source");
        expect(en.recommendation).toContain("qualified review");
    });
});

describe("legal-newsletter-double-opt-in-question", () => {
    it("asks once for the site about a newsletter form, with the pages named", () => {
        const input = site({ extraPages: [pageAt("/a", page(newsletterForm()))], start: page(newsletterForm()) });
        const findings = runRules([newsletterDoubleOptInQuestionRule], input);

        expect(findings).toMatchObject([
            {
                kind: "owner-question",
                needsLegalReview: true,
                severity: "low",
                state: "owner-question",
                values: { count: 2, listedDe: "/, /a", url: "https://example.test" },
            },
        ]);
    });

    it("asks when the form has a note about the privacy policy too: the question is about the confirmation", () => {
        expect(ask(page(newsletterForm(`<p>${NOTICE_LINK}</p>`))).map((finding) => finding.state)).toStrictEqual(["owner-question"]);
    });

    it("does not ask about a contact form, a search form, a login or a form with a free-text area", () => {
        expect(ask(page(contactForm())).length).toBe(0);
        expect(ask(page('<form role="search"><input type="text" name="q"></form>')).length).toBe(0);
        expect(ask(page('<form action="/magic"><input type="email" name="email"><button>Anmelden</button></form>')).length).toBe(0);
        expect(
            ask(
                page(
                    '<form action="/k"><input type="email" name="email"><textarea name="m"></textarea><label>Newsletter erhalten <input type="checkbox"></label></form>',
                ),
            ).length,
        ).toBe(0);
    });

    it("does not ask about a form that is not in the page source", () => {
        expect(ask(page('<iframe src="https://form.typeform.com/to/abc123"></iframe>'))).toStrictEqual([]);
        expect(ask(page('<script src="https://js.hsforms.net/forms/embed/v2.js"></script>'))).toStrictEqual([]);
    });

    it("rests on what was read and on a convention, and cites no source it did not read", () => {
        expect(newsletterDoubleOptInQuestionRule.basis.map((entry) => entry.reference)).toStrictEqual([
            "DSGVO Art. 7 Abs. 1",
            "Das Double-Opt-in-Verfahren ist üblich, die Verordnung nennt es nicht",
        ]);
        expect(newsletterDoubleOptInQuestionRule.messages.de.observation).not.toMatch(/muss .* Double-Opt-in/);
    });

    it("has a complete catalog for its values, in both languages", () => {
        const samples = ask(page(newsletterForm())).map((finding) => finding.values);

        expect(catalogProblems(newsletterDoubleOptInQuestionRule, samples)).toStrictEqual([]);
    });
});

describe("markup as sites write it: a note that is there", () => {
    const quiet = (html: string): void => {
        expect(run(html), html).toStrictEqual([]);
    };

    it("finds a note in an element whose class has the word footer in it, inside the form or around it", () => {
        quiet(
            page(
                `<form action="/k"><input type="email" name="e"><textarea name="m"></textarea><div class="gform_footer"><p>Siehe ${NOTICE_LINK}</p><input type="submit" value="Senden"></div></form>`,
            ),
        );
        quiet(page(`<form action="/k"><input type="email" name="e"><textarea name="m"></textarea><div class="form-footer">${NOTICE_LINK}</div></form>`));
        quiet(page(`<div class="modal"><div class="modal-body">${contactForm()}</div><div class="modal-footer"><p>${NOTICE_LINK}</p></div></div>`));
        quiet(page(`<div class="card"><div class="card-body">${contactForm()}</div><div class="card-footer"><small>${NOTICE_LINK}</small></div></div>`));
        quiet(page(`<article>${contactForm()}<footer><small>Hinweise in der ${NOTICE_LINK}</small></footer></article>`));
    });

    it("reads the button of a form from a div with the word footer, so the form is a newsletter form", () => {
        const html = page('<form action="/n"><input type="email" name="email"><div class="form-footer"><button>Newsletter abonnieren</button></div></form>');

        expect(run(html)).toMatchObject([{ values: { kindDe: "Newsletter-Formular" } }]);
    });

    it("finds a note beside a form straight in the main area, before or after it, and after the wrapper of the form", () => {
        quiet(page(`${contactForm()}<small>Mit dem Absenden stimmen Sie der ${NOTICE_LINK} zu.</small>`));
        quiet(page(`<p>Hinweise zur ${NOTICE_LINK}</p>${contactForm()}`));
        quiet(page(`<section><h2>Kontakt</h2><div class="col">${contactForm()}</div></section><p>${NOTICE_LINK}</p>`));
        quiet(page(`<section><div class="a"><div class="b">${contactForm()}</div></div><p>${NOTICE_LINK}</p></section>`));
        quiet(page(`<div role="form" class="wpcf7">${contactForm()}</div><p>Hinweis ${NOTICE_LINK}</p>`));
        quiet(
            page(
                `<div class="elementor-column"><div class="elementor-widget">${contactForm()}</div></div><div class="elementor-column"><div class="elementor-widget"><p>${NOTICE_LINK}</p></div></div>`,
            ),
        );
    });

    it("finds a note beside a newsletter form in the footer column, and the page footer's link for a form that is in the footer", () => {
        const column = `<footer><div class="footer-top"><div class="col"><h4>Newsletter</h4><p>Neues per Mail</p>${newsletterForm()}</div></div><div class="footer-bottom"><a href="/impressum">Impressum</a> ${NOTICE_LINK}</div></footer>`;

        expect(run(page("", column))).toStrictEqual([]);
        expect(ask(page("", column)).map((finding) => finding.state)).toStrictEqual(["owner-question"]);
    });

    it("does not read a note in a select's list of choices as a note", () => {
        const options = Array.from({ length: 300 }, (_, index) => `<option>Option ${String(index)}</option>`).join("");
        const quietWithChoices = `<form action="/k"><input type="email" name="e"><select name="s">${options}</select><p>${NOTICE_LINK}</p><button>Senden</button></form>`;
        const loudChoices = `<form action="/k"><input type="email" name="e"><select name="s"><option>Datenschutz</option></select><button>Senden</button></form>`;

        quiet(page(quietWithChoices));
        expect(states(run(page(loudChoices)))).toStrictEqual(["not-found-by-text-search"]);
    });
});

describe("markup as sites write it: a note that is not there", () => {
    it("reports the form of a page that is not in the footer, when the page footer links the policy", () => {
        const footerWithNotice = `<footer><div class="footer-bottom">${NOTICE_LINK}</div></footer>`;

        expect(states(run(page(contactForm(), footerWithNotice)))).toStrictEqual(["not-found-by-text-search"]);
    });

    it("reports a form beside a banner or a footer element, in a shared wrapper", () => {
        const html = `<html><body><div class="shell"><div class="cookie-notice"><p>${NOTICE_LINK}</p></div>${contactForm()}<p>Weitere Inhalte</p><footer><a href="/datenschutz">Datenschutz</a></footer></div></body></html>`;

        expect(states(run(html))).toStrictEqual(["not-found-by-text-search"]);
    });

    it("reports a form whose second sibling is the note, not the nearest", () => {
        expect(states(run(page(`${contactForm()}<p>Weitere Inhalte</p><p>${NOTICE_LINK}</p>`)))).toStrictEqual(["not-found-by-text-search"]);
    });
});

describe("a read that reached a limit", () => {
    it("is not tested, never a finding, for a form larger than what is read", () => {
        const big = `<form action="/k"><input type="email" name="e">${'<label>Feld <input type="text" name="feld"></label>'.repeat(5000)}<button>Senden</button></form>`;
        const findings = run(page(big));

        expect(states(findings)).toStrictEqual(["not-tested"]);
        expect(findings[0]?.values.reason).toBe("form-read-limit");
    });

    it("is not tested when a page has more forms than are read, and still reports the forms that were read", () => {
        const forms = Array.from({ length: 40 }, (_, index) => `<form action="/f${String(index)}"><input type="email" name="e"></form>`).join("");
        const findings = run(page(forms));

        expect(findings.filter((finding) => finding.state === "not-tested")).toMatchObject([{ values: { reason: "form-read-limit" } }]);
        expect(findings.filter((finding) => finding.state === "not-found-by-text-search").length).toBe(30);
    });

    it("reaches the newsletter form of the footer on a page of products with a form for each of them", () => {
        const products = Array.from(
            { length: 60 },
            () => '<form class="cart" action="/warenkorb"><input type="number" name="quantity"><button>In den Warenkorb</button></form>',
        ).join("");
        const footer = `<footer><form action="/newsletter"><input type="email" name="email"><button>Zum Newsletter anmelden</button></form></footer>`;
        const findings = run(page(products, footer));

        expect(findings).toMatchObject([
            { state: "not-found-by-text-search", values: { form: "/newsletter", kindDe: "Newsletter-Formular", signature: "newsletter: email" } },
        ]);
    });
});

describe("which forms are judged", () => {
    it("does not take a word of its own for a search: a class or an action that only contains the letters", () => {
        const visitors =
            '<form class="besucherformular" action="/kontakt"><input type="email" name="e"><textarea name="m"></textarea><button>Senden</button></form>';
        const jobs = '<form action="/jobsuche/bewerben"><input type="email" name="e"><textarea name="m"></textarea><button>Senden</button></form>';

        expect(states(run(page(visitors)))).toStrictEqual(["not-found-by-text-search"]);
        expect(states(run(page(jobs)))).toStrictEqual(["not-found-by-text-search"]);
        expect(run(page('<form class="search-form" action="/"><input type="text" name="name"><button>Los</button></form>'))).toStrictEqual([]);
    });

    it("reports a sign-up for an event with only an e-mail field, when the button does not say sign-in", () => {
        expect(states(run(page('<form action="/veranstaltung/anmeldung"><input type="email" name="e"><button>Senden</button></form>')))).toStrictEqual([
            "not-found-by-text-search",
        ]);
    });

    it("treats a form with an e-mail field and another field as no sign-in, whatever its button says", () => {
        const html = page('<form action="/login-ish"><input type="email" name="e"><input type="text" name="firma"><button>Anmelden</button></form>');

        expect(states(run(html))).toStrictEqual(["not-found-by-text-search"]);
    });

    it("reports a request for an offer with one address field, and leaves out a checkout with a billing address", () => {
        const offer =
            '<form action="/angebot"><input name="name"><input type="email" name="e"><input name="plz" autocomplete="postal-code"><textarea name="m"></textarea><button>Senden</button></form>';
        const billing =
            '<form action="/x"><input name="name"><input type="email" name="e"><input name="plz" autocomplete="billing postal-code"><button>Weiter</button></form>';

        expect(states(run(page(offer)))).toStrictEqual(["not-found-by-text-search"]);
        expect(run(page(billing))).toStrictEqual([]);
    });

    it("takes a field for a person's name, and not the name of a company, a product or a file", () => {
        const person = '<form action="/x"><input name="your-name"><button>Los</button></form>';
        const company = '<form action="/x"><input name="company_name"><input name="product_name"><input name="user_name"><button>Los</button></form>';

        expect(states(run(page(person)))).toStrictEqual(["not-found-by-text-search"]);
        expect(run(page(company))).toStrictEqual([]);
    });

    it("does not count a free-text area that nobody can fill in", () => {
        expect(run(page('<form action="/x"><textarea name="agb" readonly>Text</textarea><button>Los</button></form>'))).toStrictEqual([]);
    });

    it("reports a widget with no address, or one that is only a fragment or a query, once for all the pages it is on", () => {
        const widget = (action: string) =>
            `<form${action} method="post"><input type="email" name="email"><textarea name="m"></textarea><button>Senden</button></form>`;
        const input = site({
            extraPages: [pageAt("/a", page(widget(' action="#form"'))), pageAt("/b", page(widget(' action="?sent=1"')))],
            start: page(widget("")),
        });
        const findings = runRules([formPrivacyNoticeMissingRule], input);

        expect(findings).toHaveLength(1);
        expect(findings[0]?.values).toMatchObject({ count: 3, form: "<form>", signature: "email, textarea" });
    });

    it("names a form by its address, the same on the page it posts to and on another", () => {
        const input = site({ extraPages: [pageAt("/kontakt", page(contactForm()))], start: page(contactForm()) });
        const findings = runRules([formPrivacyNoticeMissingRule], input);

        expect(findings).toHaveLength(1);
        expect(findings[0]?.values).toMatchObject({ count: 2, form: "/kontakt" });
    });
});

describe("a form that is not in the page source", () => {
    it("is not tested for a Google form in a frame, a form in a frame that loads late and a form in a shadow root", () => {
        const google = page('<iframe src="https://docs.google.com/forms/d/e/abc/viewform?embedded=true"></iframe>');
        const late = page('<iframe src="about:blank" data-src="https://form.typeform.com/to/abc"></iframe>');
        const shadow = page('<div><template shadowrootmode="open"><form><input type="email" name="e"></form></template></div>');

        for (const html of [google, late, shadow]) {
            expect(run(html), html).toMatchObject([{ state: "not-tested", values: { reason: "form-not-in-source" } }]);
        }
    });

    it("does not take a map or a video frame of Google for a form", () => {
        expect(
            run(page('<iframe src="https://www.google.com/maps/embed?pb=x"></iframe><iframe src="https://docs.google.com/document/d/e/abc/pub"></iframe>')),
        ).toStrictEqual([]);
    });

    it("finds a form service's host in an inline script by the host, not by letters inside another name", () => {
        const ld = page('<script type="application/ld+json">{"url":"https://digitally.social/","name":"tally.so"}</script>');
        const lookalike = page('<script>var s = "https://digitally.social/a.js";</script>');
        const real = page('<script>load("https://tally.so/widgets/embed.js")</script>');

        expect(run(ld)).toStrictEqual([]);
        expect(run(lookalike)).toStrictEqual([]);
        expect(run(real)).toMatchObject([{ state: "not-tested", values: { reason: "form-not-in-source" } }]);
    });

    it("says only not tested for a page with a read form with a note and a service's frame, and nothing about a note", () => {
        const html = page(`${contactForm(NOTICE_LINK)}<iframe src="https://form.typeform.com/to/abc123"></iframe>`);

        expect(states(run(html))).toStrictEqual(["not-tested"]);
    });

    it("says nothing about a page of an app shell when the site has a form in its source, and not tested when it has none", () => {
        const shell = pageAt("/app", '<html><body><div id="root"></div><script type="module" src="/app.js"></script></body></html>');

        expect(run(page(contactForm(NOTICE_LINK)), { extraPages: [shell] })).toStrictEqual([]);
        expect(runRules([formPrivacyNoticeMissingRule], site({ extraPages: [shell] }))).toMatchObject([
            { state: "not-tested", values: { reason: "page-built-by-script" } },
        ]);
    });

    it("says nothing about a short page that is no app shell", () => {
        expect(runRules([formPrivacyNoticeMissingRule], site({ extraPages: [pageAt("/kurz", "<html><body><p>Kurz.</p></body></html>")] }))).toStrictEqual([]);
    });
});

describe("legal-newsletter-double-opt-in-question and the legal area", () => {
    const input = site({ start: page(newsletterForm()) });
    const inArea = (area: "at" | "ch" | "de", euTarget = false) =>
        runRules([newsletterDoubleOptInQuestionRule], input, areaContext({ area, areaRules: area === "ch" ? ["ch"] : [], euTarget }));

    it("is asked for Germany and Austria, is not applicable for Switzerland, and is asked for a Swiss site that offers to people in the EU", () => {
        expect(states(inArea("de"))).toStrictEqual(["owner-question"]);
        expect(states(inArea("at"))).toStrictEqual(["owner-question"]);
        expect(inArea("ch")).toMatchObject([{ state: "not-applicable", values: { reason: "law-elsewhere" } }]);
        expect(states(inArea("ch", true))).toStrictEqual(["owner-question"]);
    });
});

describe("the name of a finding and the forms that are read", () => {
    const anchorsOf = (html: string, extra: Parameters<typeof site>[0] = {}): string[][] => {
        const findings = run(html, extra).filter((finding) => finding.state === "not-found-by-text-search");

        return (["de", "en"] as const).map((locale) =>
            toJsonReport(buildReport(findings, { locale, rules: [formPrivacyNoticeMissingRule], scannedOn: "2026-12-21", site: "example.test" })).findings.map(
                (finding) => finding.anchor,
            ),
        );
    };

    it("is the same in both languages, and differs for two forms that post to one address", () => {
        const twins = page(
            '<form action="/ajax"><input type="email" name="e"><button>Senden</button></form><p>Weiter unten</p><form action="/ajax"><input name="name"><input type="email" name="e"><textarea name="m"></textarea><button>Senden</button></form>',
        );
        const [de, en] = anchorsOf(twins);

        expect(de).toStrictEqual(en);
        expect(de).toHaveLength(2);
        expect(new Set(de).size).toBe(2);
    });

    it("is the same for one form on the page it posts to and on another page", () => {
        const input = { extraPages: [pageAt("/kontakt", page(contactForm()))] };
        const both = anchorsOf(page(contactForm()), input);
        const alone = anchorsOf(page(contactForm()));

        expect(both[0]).toStrictEqual(alone[0]);
    });

    it("is not tested when a form that a limit cut has no field that would make it one of these", () => {
        const big = `<form action="/k">${'<label>Feld <input type="checkbox" name="feld"></label>'.repeat(5000)}</form>`;

        expect(run(page(big))).toMatchObject([{ state: "not-tested", values: { reason: "form-read-limit" } }]);
    });

    it("reads a form of a page whose class only contains the letters of a cart", () => {
        const html = page(
            '<form class="cartographer-kontakt" action="/kontakt"><input type="email" name="e"><textarea name="m"></textarea><button>Senden</button></form>',
        );

        expect(states(run(html))).toStrictEqual(["not-found-by-text-search"]);
    });
});

describe("a footer that is long, a footer that is not the page's, and white space", () => {
    const newsletterInFooter = (after: string): string =>
        `<footer><div class="nl"><form action="/newsletter"><input type="email" name="email"><button>Newsletter abonnieren</button></form></div><ul>${after}</ul>${NOTICE_LINK}</footer>`;
    const links = (count: number): string => '<li><a href="/seite">Seite</a></li>'.repeat(count);

    it("reads the whole footer of a form in it, and says so when the footer is more than is read", () => {
        expect(run(page("", newsletterInFooter(links(400))))).toStrictEqual([]);
        expect(run(page("", newsletterInFooter(links(1500))))).toMatchObject([{ state: "not-tested", values: { reason: "form-read-limit" } }]);
    });

    it("finds the privacy link at the end of a long list of links, whatever its text says", () => {
        const bare = (count: number): string =>
            `<footer><form action="/newsletter"><input type="email" name="email"><button>Newsletter abonnieren</button></form><ul>${links(count)}</ul><a href="/datenschutz">Datenschutz</a></footer>`;

        expect(run(page("", bare(400)))).toStrictEqual([]);
        expect(run(page("", bare(1500)))).toMatchObject([{ state: "not-tested", values: { reason: "form-read-limit" } }]);
    });

    it("takes a footer straight after the form for the footer of the box the form is in, and not one after a wrapper of the form", () => {
        const note = `<small>Mit dem Absenden stimmen Sie der ${NOTICE_LINK} zu.</small>`;
        const box = `<html><body><div class="contact-box">${contactForm()}<footer>${note}</footer></div></body></html>`;
        const page_ = `<html><body><div id="app"><div>${contactForm()}</div><footer>${NOTICE_LINK}</footer></div></body></html>`;

        expect(run(box)).toStrictEqual([]);
        expect(states(run(page_))).toStrictEqual(["not-found-by-text-search"]);
    });

    it("takes a footer or a header inside main, an article or a section for the one of that part, and its note for a note", () => {
        const note = `<small>Mit dem Absenden stimmen Sie der ${NOTICE_LINK} zu.</small>`;
        const inMain = page(`<div class="contact-box">${contactForm()}<footer>${note}</footer></div>`);
        const box = page(`<section class="box">${contactForm()}<div class="footer"><small>Siehe ${NOTICE_LINK}</small></div></section>`);
        const header = page(`<article><header><h2>Newsletter</h2><p>Hinweise in der ${NOTICE_LINK}</p></header>${contactForm()}</article>`);
        const marked = `<html><body><section class="page"><main><p>${FILLER}</p></main><footer class="site-footer" role="contentinfo">${newsletterForm()}<nav>${NOTICE_LINK}</nav></footer></section></body></html>`;

        for (const html of [inMain, box, header, marked]) {
            expect(run(html), html).toStrictEqual([]);
        }
    });

    it("does not take a footer that holds the whole page for the page's footer", () => {
        const wholePage = `<html><body><div class="site-footer"><main><h1>Willkommen</h1><p>${FILLER}</p>${contactForm()}</main><a href="/datenschutz">Datenschutz</a></div></body></html>`;

        expect(states(run(wholePage))).toStrictEqual(["not-found-by-text-search"]);
    });

    it("does not count white space as text: a tab-indented footer of many links, a form of many rows", () => {
        const indented = Array.from(
            { length: 80 },
            (_, index) => `\t\t\t<li>\n\t\t\t\t<a href="/s${String(index)}">Seite ${String(index)}</a>\n\t\t\t</li>\n`,
        ).join("");
        const footer = `<footer><form action="/newsletter">\n\t<input type="email" name="email">\n\t<button>Newsletter abonnieren</button>\n</form>\n<ul>\n${indented}</ul>\n${NOTICE_LINK}\n</footer>`;
        const rows = Array.from(
            { length: 150 },
            (_, index) =>
                `\n        <div class="row">\n            <label>Feld ${String(index)}</label>\n            <input type="text" name="f${String(index)}">\n        </div>`,
        ).join("");
        const form = `<form action="/k"><input type="email" name="e">${rows}\n    <p>${NOTICE_LINK}</p>\n    <button>Senden</button>\n</form>`;

        expect(run(page("", footer))).toStrictEqual([]);
        expect(run(page(form))).toStrictEqual([]);
    });

    it("says not tested for a text of one token longer than is read, and not that no note is there", () => {
        const long = `<form action="/k"><input type="email" name="e"><p>${"Wort ".repeat(30_000)}${NOTICE_LINK}</p></form>`;

        expect(run(page(long))).toMatchObject([{ state: "not-tested", values: { reason: "form-read-limit" } }]);
    });

    it("says not tested for a form after an svg that is never closed, and ignores a close tag inside a drawing", () => {
        expect(run(page(`<svg viewBox="0 0 1 1"/>${contactForm()}`))).toMatchObject([{ state: "not-tested", values: { reason: "form-read-limit" } }]);
        expect(states(run(page(`<div><svg><foreignObject></div></foreignObject></svg>${contactForm()}</div>`)))).toStrictEqual(["not-found-by-text-search"]);
    });

    it("does not follow the drawing of an svg: many paths in one do not make a page unread", () => {
        const svg = `<svg viewBox="0 0 10 10">${'<path d="M0 0"/>'.repeat(1200)}</svg>`;

        expect(run(page(`${svg}<p>Text</p>`))).toStrictEqual([]);
        expect(run(page(`${svg}${contactForm(NOTICE_LINK)}`))).toStrictEqual([]);
        expect(states(run(page(`${svg}${contactForm()}`)))).toStrictEqual(["not-found-by-text-search"]);
    });
});

describe("a word beside the form is not a note", () => {
    it("does not take the settings of a banner, a badge or the title of an article for the note", () => {
        const cases = [
            `<div>${contactForm()}<p>Wir verwenden Cookies, Details in den Datenschutz-Einstellungen.</p></div>`,
            `${contactForm()}<p class="badge">100 % DSGVO-konform gehostet</p>`,
            `${contactForm()}<section><p>Neu: Datenschutz im Verein, unser Ratgeber.</p></section>`,
            `${contactForm()}<a href="#" class="open-consent">Datenschutzeinstellungen ändern</a>`,
        ];

        for (const body of cases) {
            expect(states(run(page(body))), body).toStrictEqual(["not-found-by-text-search"]);
        }
    });

    it("takes a text that names the notice, beside the form with no link, for a note", () => {
        const notices = [
            "Hinweise zum Datenschutz",
            "Informationen zum Datenschutz",
            "Weitere Infos zum Datenschutz",
            "Datenschutzhinweise",
            "Datenschutzinformationen",
            "Es gilt unsere Datenschutzerklärung.",
            "Privacy information",
            "See our privacy policy.",
            "Mit dem Absenden stimmst du dem Datenschutz zu.",
            "Mit dem Absenden akzeptieren Sie den Datenschutz.",
            "Ihre Daten werden nach dem Datenschutz verarbeitet.",
        ];

        for (const notice of notices) {
            expect(run(page(`${contactForm()}<p>${notice}</p>`)), notice).toStrictEqual([]);
        }
    });

    it("takes the word as a link of its own beside the form, even when the link opens a text on the page", () => {
        expect(run(page(`${contactForm()}<a href="#datenschutz">Datenschutz</a>`))).toStrictEqual([]);
        expect(run(page(`${contactForm()}<a href="javascript:void(0)">Datenschutz »</a>`))).toStrictEqual([]);
    });

    it("does not take a sentence about cookies, settings or a badge, or about something else, for the note", () => {
        const others = [
            "Beim Absenden gelten die Datenschutz-Einstellungen Ihres Browsers.",
            "Ihre Daten: Datenschutzeinstellungen ändern",
            "Cookies und Datenschutz in unserem Banner",
            "Datenschutz im Verein, unser Ratgeber zur Anmeldung von Mitgliedern",
            "100 % DSGVO-konform und mit Datenschutz gehostet",
            "Neu: Datenschutz im Verein, unser Ratgeber.",
        ];

        for (const other of others) {
            expect(states(run(page(`${contactForm()}<p>${other}</p>`))), other).toStrictEqual(["not-found-by-text-search"]);
        }
    });

    it("takes a link to the privacy page, and the name of the notice, beside the form for a note", () => {
        expect(run(page(`${contactForm()}<a href="/datenschutz">Datenschutz</a>`))).toStrictEqual([]);
        expect(run(page(`${contactForm()}<p>Mehr in unseren Datenschutzhinweisen.</p>`))).toStrictEqual([]);
        expect(run(page(`${contactForm()}<a href="/recht/privacy-policy">Hier</a>`))).toStrictEqual([]);
    });

    it("keeps the bare word inside the form", () => {
        expect(run(page(contactForm('<label><input type="checkbox"> Ich habe den Datenschutz gelesen</label>')))).toStrictEqual([]);
    });
});

describe("what the page is built from", () => {
    it("counts only a form these rules judge: a search form does not hide a script-built contact page", () => {
        const shell = pageAt("/kontakt", '<html><body><div id="app"></div><script type="module" src="/app.js"></script></body></html>');
        const search = page('<form role="search" action="/suche"><input type="search" name="q"></form>');

        expect(runRules([formPrivacyNoticeMissingRule], site({ extraPages: [shell], start: search }))).toMatchObject([
            { state: "not-tested", values: { reason: "page-built-by-script" } },
        ]);
    });

    it("words the page of an app shell as a page a script builds, not as one with almost no text", () => {
        const shell = pageAt("/app", `<html><body><p>${FILLER}</p><div id="app"></div><script type="module" src="/app.js"></script></body></html>`);

        expect(runRules([formPrivacyNoticeMissingRule], site({ extraPages: [shell] }))).toMatchObject([{ values: { reason: "page-built-by-script" } }]);
    });
});

describe("a newsletter that a service shows", () => {
    it("is not tested, and not asked about, when only a newsletter service's script or frame shows it", () => {
        const mailchimp = page('<script src="https://chimpstatic.com/mcjs-connected/js/users/abc.js"></script>');
        const frame = page('<iframe src="https://abc.sibforms.com/serve/xyz"></iframe>');

        for (const html of [mailchimp, frame]) {
            expect(ask(html), html).toMatchObject([{ state: "not-tested", values: { reason: "form-not-in-source" } }]);
        }
    });

    it("says nothing for a form service that is no newsletter's", () => {
        expect(ask(page('<iframe src="https://form.typeform.com/to/abc"></iframe>'))).toStrictEqual([]);
    });

    it("asks, and says nothing else, when a newsletter form is in the source", () => {
        expect(ask(page(`${newsletterForm()}<iframe src="https://abc.sibforms.com/serve/xyz"></iframe>`)).map((finding) => finding.state)).toStrictEqual([
            "owner-question",
        ]);
    });
});
