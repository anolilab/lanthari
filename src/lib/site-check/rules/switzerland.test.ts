/* eslint-disable no-secrets/no-secrets -- sample markup, not secrets */
import { describe, expect, it } from "vitest";

import { AREA_ONLY_RULES } from "../../../../apps/service/lunora/lib/legal-area";
import { toJsonReport } from "@/lib/site-check/report/json";
import { buildReport } from "@/lib/site-check/report/model";
import { STANDARD_LINE } from "@/lib/site-check/a11y/scope-questions";
import { pass, scan, scanned } from "@/lib/site-check/rules/a11y/fixture";
import accessibilityRules from "@/lib/site-check/rules/a11y/registry";
import { SERVICE_BASIS } from "@/lib/site-check/rules/a11y/shared";
import type { AreaContext } from "@/lib/site-check/legal-area";
import { areaContext } from "@/lib/site-check/legal-area";
import { AREA_DECISIONS, effectiveArea, ruleRunsIn } from "@/lib/site-check/rules/area-decisions";
import { basisFor, CH_STANDARD_LINE } from "@/lib/site-check/rules/area-wording";
import {
    acceptButton,
    button,
    cookie,
    firstPartyRequest,
    rejectButton,
    request,
    runOwn,
    scenario,
    storageEntry,
    VENDOR_HOST,
} from "@/lib/site-check/rules/consent/fixtures";
import consentSteps from "@/lib/site-check/rules/consent/steps";
import { REGISTRIES } from "@/lib/site-check/rules/counts";
import { privacyHtml, site } from "@/lib/site-check/rules/legal/fixtures";
import legalRules from "@/lib/site-check/rules/legal/registry";
import legalSteps from "@/lib/site-check/rules/legal/steps";
import {
    BEHIG_6,
    behig6,
    CH_NOT_PRIOR_CONSENT,
    DSG_19,
    EDOEB_COOKIE_LEAFLET,
    EDOEB_GDPR_FAQ,
    EDOEB_GUIDANCE_3_10_5,
    FMG_45C,
    HOST_TABLE,
    UWG_3_S_1,
} from "@/lib/site-check/rules/legal/sources";
import { CH_ACCESSIBILITY_NOTE, CH_CONSENT_NOTE } from "@/lib/site-check/rules/notes";
import { nonShop, shop } from "@/lib/site-check/rules/shop/fixtures";
import shopRules from "@/lib/site-check/rules/shop/registry";
import shopSteps from "@/lib/site-check/rules/shop/steps";
import type { Locale, RuleDefinition } from "@/lib/site-check/types";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { LOCALES } from "@/lib/site-check/types";

/**
 * What every Swiss rule (`onlyIn: ["ch"]`) has in common, across the consent group, the legal-pages group and the shop group: the law gate of
 * plan 032 (a rule text cites only a section that was read and quoted in `rules/legal/sources.ts`, and states no verdict), the limit of Swiss law
 * (no rule asks for consent before anything loads), and that the service's list of these rules is the engine's. Then what each rule finds.
 */

const ALL = REGISTRIES.flat() as unknown as ReadonlyArray<RuleDefinition<never>>;
const SWISS = ALL.filter((rule) => rule.onlyIn?.includes("ch"));
const SWISS_CONSENT = SWISS.filter((rule) => rule.group === "consent");
const byId = <Input>(id: string): RuleDefinition<Input> => {
    const rule = (ALL as ReadonlyArray<RuleDefinition<Input>>).find((candidate) => candidate.id === id);

    if (rule === undefined) {
        throw new Error(`no rule ${id}`);
    }

    return rule;
};

const FIELDS = ["observation", "recommendation", "title"] as const;
const textsOf = (rule: RuleDefinition<never>): string[] => [
    ...LOCALES.flatMap((locale) => FIELDS.map((field) => rule.messages[locale][field])),
    ...LOCALES.flatMap((locale) => (rule.fix === undefined ? [] : [rule.fix.change[locale], rule.fix.verify[locale]])),
    ...[...consentSteps, ...legalSteps, ...shopSteps]
        .filter((step) => step.key === rule.stepKey)
        .flatMap((step) => LOCALES.flatMap((locale) => [step.title[locale], step.text[locale]])),
];

/** The Articles a Swiss rule text may name: FMG 45c, DSG 19, UWG 3. BehiG Art. 6 belongs to the accessibility note, not to a rule. */
const ARTICLE = /Art\.\s?(\d+[a-z]?)/g;
const QUOTED_ARTICLES = new Set(["45c", "19", "3"]);
const OTHER_LAWS = /\b(?:TDDDG|TTDSG|DSK|DDG|TMG|BFSG|DSGVO|GDPR|TKG|ECG|MedienG|BaFG|BGB|PAngV)\b|§/;
const VERDICT =
    /violat|breach|non-?compliant|unlawful|illegal|rechtswidrig|unzulässig|verstößt|verstoßen|Verstoß|verletzt|gesetzeswidrig|abmahn|Bußgeld|penalt/i;
/** A text that asks for consent before something loads: Swiss law does not, so no rule says it. */
const CONSENT_FIRST =
    /erst nach (?:der |einer )?(?:Zustimmung|Einwilligung|Entscheidung)|nur nach (?:der |einer )?(?:Zustimmung|Einwilligung)|only after consent|before (?:it|the script|anything) loads|vor dem Laden|muss.{0,40}(?:Zustimmung|Einwilligung)|must obtain|einholen/i;

const articlesIn = (text: string): string[] => [...text.matchAll(ARTICLE)].map((match) => match[1] ?? "");

describe("the Swiss rules", () => {
    it("are these nine, and the service lists the same ones", () => {
        expect(SWISS.map((rule) => rule.id).sort()).toStrictEqual([
            "consent-high-risk-question-ch",
            "consent-information-and-refusal-ch",
            "legal-privacy-abroad-question-ch",
            "legal-privacy-controller-missing-ch",
            "legal-privacy-link-not-found-ch",
            "legal-privacy-purpose-missing-ch",
            "legal-privacy-recipients-missing-ch",
            "legal-privacy-service-not-named-ch",
            "shop-identity-contact-ch",
        ]);
        expect(Object.fromEntries(SWISS.map((rule) => [rule.id, rule.onlyIn?.[0]]))).toStrictEqual(
            Object.fromEntries(Object.entries(AREA_ONLY_RULES).filter(([, country]) => country === "ch")),
        );
    });

    it("are area-only and nothing else: no entry in the area decisions, no `appliesIn`, a recipe each, and for legal review", () => {
        for (const rule of SWISS) {
            expect(rule.onlyIn, rule.id).toStrictEqual(["ch"]);
            expect(rule.appliesIn, rule.id).toBeUndefined();
            expect(AREA_DECISIONS[rule.id], rule.id).toBeUndefined();
            expect(rule.fix, rule.id).toBeDefined();
            expect(rule.needsLegalReview, rule.id).toBe(true);
            expect(rule.fix?.requiresHumanReview, rule.id).toBe(true);
            expect(rule.id.endsWith("-ch"), rule.id).toBe(true);
        }
    });

    it("cite only sections that were read and quoted, and name no law of another country", () => {
        for (const rule of SWISS) {
            for (const text of textsOf(rule)) {
                expect(
                    articlesIn(text).filter((article) => !QUOTED_ARTICLES.has(article)),
                    `${rule.id}: ${text}`,
                ).toStrictEqual([]);
                expect(text, `${rule.id}: ${text}`).not.toMatch(OTHER_LAWS);
            }

            for (const entry of rule.basis.filter((candidate) => candidate.reference !== HOST_TABLE.reference)) {
                expect(entry.readOn, `${rule.id} ${entry.reference}`).toBe("2026-12-11");
            }

            expect(
                rule.basis.some(
                    (entry) =>
                        /^(?:FMG|DSG|UWG)/.test(entry.reference) ||
                        entry.reference.startsWith("EDÖB") ||
                        entry.reference.startsWith("Table of") ||
                        entry.reference.startsWith("Tabelle"),
                ),
                rule.id,
            ).toBe(true);
        }
    });

    it("state no verdict, in either language, and ask for no consent before anything loads", () => {
        for (const rule of SWISS) {
            for (const text of textsOf(rule)) {
                expect(text, `${rule.id}: ${text}`).not.toMatch(VERDICT);
                expect(text, `${rule.id}: ${text}`).not.toMatch(CONSENT_FIRST);
            }
        }
    });

    it("keep the quotes in the sources as they were read", () => {
        expect(FMG_45C).toContain(
            "wenn die Benutzerinnen und Benutzer über die Bearbeitung und ihren Zweck informiert und darauf hingewiesen werden, dass sie die Bearbeitung ablehnen können",
        );
        expect(FMG_45C).not.toMatch(/Cookie|Einwilligung|Zustimmung/);
        expect(EDOEB_COOKIE_LEAFLET.optOut).toContain("(Opt-out)");
        expect(EDOEB_COOKIE_LEAFLET.explicit).toContain("«unerwartet»");
        expect(EDOEB_COOKIE_LEAFLET.comparison).toContain("legt das Schweizer Recht den Schwerpunkt auf eine transparente Information");
        expect(EDOEB_GUIDANCE_3_10_5).toContain("ausdrückliche Einwilligung");
        expect(DSG_19.abs2).toContain(
            "a. die Identität und die Kontaktdaten des Verantwortlichen; b. den Bearbeitungszweck; c. gegebenenfalls die Empfängerinnen und Empfänger",
        );
        expect(DSG_19.abs4).toContain("so teilt er der betroffenen Person auch den Staat oder das internationale Organ");
        expect(UWG_3_S_1).toContain(
            "klare und vollständige Angaben über seine Identität und seine Kontaktadresse einschliesslich derjenigen der elektronischen Post",
        );
        expect(BEHIG_6).not.toMatch(/WCAG|EN 301 549|Norm/);
        expect(EDOEB_GDPR_FAQ.applies).toContain("Die DSGVO gilt nicht unmittelbar in der Schweiz.");
    });

    it("quote the commissioner's leaflet word for word where a text puts a German sentence in quotes, and call it his reading", () => {
        const question = byId("consent-high-risk-question-ch");

        for (const locale of LOCALES) {
            expect(question.messages[locale].observation, locale).toContain(EDOEB_COOKIE_LEAFLET.explicit);
        }

        expect(question.kind).toBe("owner-question");
        expect(question.basis.map((entry) => entry.kind)).toStrictEqual(["guidance", "guidance"]);
        expect(question.messages.de.observation).toContain("Auslegung des Beauftragten, nicht der Wortlaut von Art. 45c FMG");
        expect(question.messages.en.observation).toContain("the commissioner's reading, not the wording of Art. 45c FMG");

        for (const rule of SWISS_CONSENT) {
            expect(rule.basis.find((entry) => entry.reference.startsWith("EDÖB"))?.kind, rule.id).toBe("guidance");
        }
    });
});

describe("the Swiss consent rules", () => {
    const hosts = scenario([["none", "first-load", { requests: [firstPartyRequest("first-load"), request(VENDOR_HOST)] }]]);
    const INFORMATION = "<p>Wir verwenden Cookies und ähnliche Technologien zu Statistikzwecken, um die Seite zu verbessern. Sie können dem widersprechen.</p>";
    const withText = (text: string, buttons = [acceptButton(), rejectButton()]) =>
        scenario([
            [
                "none",
                "first-load",
                { buttons, html: `<html><body><main>${text}</main></body></html>`, requests: [firstPartyRequest("first-load"), request(VENDOR_HOST)] },
            ],
        ]);
    const information = byId<never>("consent-information-and-refusal-ch");
    const question = byId<never>("consent-high-risk-question-ch");
    const stateOf = (rule: RuleDefinition<never>, capture: unknown) => runOwn(rule as never, capture as never).map((finding) => finding.state);

    it("report nothing about a site that stores nothing and loads nothing from a third party before a choice", () => {
        expect(stateOf(information, scenario())).toStrictEqual([]);
        expect(stateOf(question, scenario())).toStrictEqual([]);
    });

    it("do not report a site that loads an analytics script before any choice, and has an information text with a purpose and a way to refuse", () => {
        // A banner with a button to refuse, and a text that names the cookies and what they are for.
        expect(stateOf(information, withText(INFORMATION))).toStrictEqual([]);
        // Only the text, with no button to refuse: the text itself tells that refusing is possible.
        expect(stateOf(information, withText(INFORMATION, [acceptButton()]))).toStrictEqual([]);
    });

    it("report the same site without any information text as something a text search did not find, with the basis of FMG Art. 45c", () => {
        const findings = runOwn(information as never, withText("<p>Willkommen auf unserer Seite.</p>") as never);

        expect(findings.map((finding) => finding.state)).toStrictEqual(["not-found-by-text-search"]);
        expect(findings[0]?.values).toMatchObject({ count: 1, hasInformation: "false", hasRefusal: "true" });
        expect(findings[0]?.basis.map((entry) => entry.reference)[0]).toContain("FMG Art. 45c");
        // A site with a button to refuse and no text is observed too: the text is what was not found.
        expect(information.basis[1]?.reference).toContain("die Auslegung des Beauftragten und nicht das Gesetz");
    });

    it("report an information text with no way to refuse", () => {
        const findings = runOwn(information as never, withText("<p>Wir verwenden Cookies zu Statistikzwecken.</p>", [acceptButton()]) as never);

        expect(findings[0]?.values).toMatchObject({ hasInformation: "true", hasRefusal: "false" });
    });

    it("read a purpose only near the words about cookies, not anywhere on the page", () => {
        const far = `<p>Cookies.</p><p>${"Wir beraten Unternehmen. ".repeat(40)}</p><p>Statistik und Marketing sind unser Geschäft.</p>`;

        expect(stateOf(information, withText(far, [acceptButton()]))).toStrictEqual(["not-found-by-text-search"]);
    });

    it("leave out the consent tool's own entries, the storage a framework writes, and the hosts of consent and security services", () => {
        const own = scenario([
            [
                "none",
                "first-load",
                {
                    cookies: [cookie("CookieConsent", { belongsToConsentTool: true }), cookie("OptanonConsent")],
                    requests: [firstPartyRequest("first-load")],
                    storage: [storageEntry("tsr-scroll-restoration-v1", {}), storageEntry("c15t", { belongsToConsentTool: true })],
                },
            ],
        ]);

        expect(stateOf(information, own)).toStrictEqual([]);
        expect(stateOf(question, own)).toStrictEqual([]);
    });

    it("count a cookie or a storage entry that is not left out", () => {
        const stored = scenario([
            [
                "none",
                "first-load",
                {
                    cookies: [cookie("_trk", { domain: ".vendor-example.test", party: "third" })],
                    storage: [storageEntry("visitor_profile", { value: "3f2a9c1e-5b7d-4e8a-9c0b-1d2e3f4a5b6c" })],
                },
            ],
        ]);

        expect(runOwn(information as never, stored as never)[0]?.values).toMatchObject({ count: 2 });
    });

    it("leave out the site's own session cookie that holds no identifier, and count a font or CDN host, which is a third party contacted", () => {
        const session = scenario([["none", "first-load", { cookies: [cookie("PHPSESSID", { value: "x" })], requests: [firstPartyRequest("first-load")] }]]);
        const cdn = scenario([
            ["none", "first-load", { requests: [firstPartyRequest("first-load"), request("fonts.googleapis.com", { resourceType: "stylesheet" })] }],
        ]);

        expect(stateOf(information, session)).toStrictEqual([]);
        expect(stateOf(question, session)).toStrictEqual([]);
        expect(stateOf(information, cdn)).toStrictEqual(["not-found-by-text-search"]);
    });

    it("count a persistent first-party cookie and a first-party cookie that holds an identifier", () => {
        const persistent = scenario([["none", "first-load", { cookies: [cookie("pref", { expires: 1_900_000_000 })] }]]);
        const identified = scenario([["none", "first-load", { cookies: [cookie("sid", { value: "3f2a9c1e-5b7d-4e8a-9c0b-1d2e3f4a5b6c" })] }]]);

        expect(stateOf(information, persistent)).toStrictEqual(["not-found-by-text-search"]);
        expect(stateOf(information, identified)).toStrictEqual(["not-found-by-text-search"]);
    });

    it("are not tested, not clean, when the start page is not written in German: the word lists are German", () => {
        const french =
            "<p>Nous utilisons des cookies pour mesurer l'audience du site. Vous pouvez refuser. Cette page est rédigée en français pour nos clients.</p>";
        const capture = scenario([
            [
                "none",
                "first-load",
                {
                    buttons: [button("Menu")],
                    html: `<html lang="fr"><body><main>${french}</main></body></html>`,
                    requests: [firstPartyRequest("first-load"), request(VENDOR_HOST)],
                },
            ],
        ]);
        const findings = runOwn(information as never, capture as never);

        expect(findings.map((finding) => [finding.state, finding.values.reason])).toStrictEqual([["not-tested", "not-german"]]);
        // The question rule reads no words, so it still asks.
        expect(stateOf(question, capture)).toStrictEqual(["owner-question"]);
    });

    it("ask the owner whether the processing is unexpected, high-risk or about sensitive data whenever something was stored or loaded, and never report it as a finding", () => {
        for (const capture of [hosts, withText(INFORMATION)]) {
            expect(stateOf(question, capture)).toStrictEqual(["owner-question"]);
        }
    });

    it("are not tested when the start page could not be captured, and do not turn that into a clean result", () => {
        const none = { ...hosts, states: { ...hosts.states, none: { reason: "timeout", state: "none", status: "not-tested" } } } as typeof hosts;

        expect(stateOf(information, none)).toStrictEqual(["not-tested"]);
    });

    it("need no banner: a site with an analytics script and no banner at all is observed", () => {
        const bare = scenario(
            [
                [
                    "none",
                    "first-load",
                    { bannerCoversViewport: false, buttons: [button("Menü")], requests: [firstPartyRequest("first-load"), request(VENDOR_HOST)] },
                ],
            ],
            { banner: { isRecognised: false } },
        );

        expect(stateOf(information, bare)).toStrictEqual(["not-found-by-text-search"]);
    });

    it("say in the text that the observation is about information and the right to refuse, not prior consent", () => {
        for (const locale of LOCALES satisfies ReadonlyArray<Locale>) {
            expect(information.messages[locale].recommendation, locale).toContain(CH_NOT_PRIOR_CONSENT[locale]);
        }

        expect(CH_NOT_PRIOR_CONSENT.de).toContain("nicht eine vorgängige Zustimmung");
        expect(CH_NOT_PRIOR_CONSENT.en).toContain("not prior consent");
    });

    it("run for a Swiss site with the Swiss rules on, and not otherwise", () => {
        const ids = (area: AreaContext["area"] | undefined, areaRules: AreaContext["areaRules"]) =>
            runRules(SWISS_CONSENT as never, hosts as never, areaContext({ area, areaRules })).map((finding) => finding.ruleId);

        expect(ids("ch", ["ch"]).sort()).toStrictEqual(["consent-high-risk-question-ch", "consent-information-and-refusal-ch"]);

        for (const [area, areaRules] of [
            ["ch", []],
            ["ch", ["at"]],
            ["at", ["ch"]],
            ["de", ["ch"]],
            [undefined, ["ch"]],
        ] as const) {
            expect(ids(area, areaRules), `${String(area)} ${areaRules.join()}`).toStrictEqual([]);
        }
    });
});

describe("the Swiss privacy notice rules", () => {
    const swiss = (options: Parameters<typeof privacyHtml>[0] = {}) =>
        privacyHtml({
            automated: "Die Bearbeitung dient dem sicheren Betrieb der Seite.",
            controller: "Verantwortlich ist die Muster Beispiel AG, Beispielweg 12, 8001 Zürich.",
            thirdCountry: "Eine Bekanntgabe in die USA erfolgt nur mit Garantien.",
            ...options,
        });
    const SWISS_LEGAL = legalRules.filter((rule) => rule.onlyIn?.includes("ch"));
    const states = (privacy: string, id: string) =>
        runRules([byId<never>(id)] as never, site({ privacy }) as never, areaContext({ area: "ch", areaRules: ["ch"] })).map((finding) => finding.state);

    it("are the six rules of this registry that are area-only, the five on the policy's content under one step and the missing link under the step of reachability", () => {
        expect(SWISS_LEGAL).toHaveLength(6);
        expect(SWISS_LEGAL.filter((rule) => rule.id !== "legal-privacy-link-not-found-ch").every((rule) => rule.stepKey === "legal-privacy-ch")).toBe(true);
        expect(byId<never>("legal-privacy-link-not-found-ch").stepKey).toBe("legal-reach");
    });

    it("read a four-digit postcode as part of the controller's address, and a German one no longer", () => {
        expect(states(swiss(), "legal-privacy-controller-missing-ch")).toStrictEqual([]);
        expect(
            states(
                swiss({ controller: "Verantwortlich ist die Muster Beispiel GmbH, Beispielweg 12, 80331 Musterstadt.", dpo: "" }),
                "legal-privacy-controller-missing-ch",
            ),
        ).toStrictEqual(["not-found-by-text-search"]);
        // The German rule is unchanged: it still reads a five-digit postcode only.
        expect(
            runRules([byId<never>("legal-privacy-controller-missing")] as never, site({ privacy: swiss({ dpo: "" }) }) as never).map(
                (finding) => finding.state,
            ),
        ).toStrictEqual(["not-found-by-text-search"]);
    });

    it("read the words the Swiss act uses for recipients, and for a purpose", () => {
        expect(states(swiss({ recipients: "Wir geben Daten an Auftragsbearbeiter bekannt." }), "legal-privacy-recipients-missing-ch")).toStrictEqual([]);
        expect(states(swiss({ automated: "", recipients: "", thirdCountry: "" }), "legal-privacy-recipients-missing-ch")).toStrictEqual([
            "not-found-by-text-search",
        ]);
        expect(states(swiss({ automated: "Es gibt nichts weiter." }), "legal-privacy-purpose-missing-ch")).toStrictEqual(["not-found-by-text-search"]);
    });

    it("ask about a disclosure abroad only when the text has no mention of one, and never as a finding", () => {
        expect(states(swiss({ thirdCountry: "" }), "legal-privacy-abroad-question-ch")).toStrictEqual(["owner-question"]);
        expect(states(swiss({ thirdCountry: "Daten werden in der EU gespeichert." }), "legal-privacy-abroad-question-ch")).toStrictEqual([]);
        expect(byId("legal-privacy-abroad-question-ch").kind).toBe("owner-question");
    });

    it("report nothing in a German, Austrian or Swiss check without the Swiss rules on", () => {
        const input = site({ privacy: swiss({ automated: "", controller: "Wir.", recipients: "", thirdCountry: "" }) });

        for (const [area, areaRules] of [
            ["ch", []],
            ["de", ["ch"]],
            ["at", ["ch"]],
            ["ch", ["at"]],
            [undefined, undefined],
        ] as const) {
            expect(runRules(SWISS_LEGAL, input, areaContext({ area, areaRules })), `${String(area)} ${String(areaRules)}`).toStrictEqual([]);
        }
    });

    it("compare the privacy policy with the loaded services as the German rule does", () => {
        const input = site({ hosts: ["www.youtube.com"], privacy: swiss({ extra: "Wir nutzen keinen Dienst." }) });
        const result = runRules([byId<never>("legal-privacy-service-not-named-ch")] as never, input as never, areaContext({ area: "ch", areaRules: ["ch"] }));

        expect(result.map((finding) => finding.values.services)).toStrictEqual(["YouTube"]);
    });
});

describe("the Swiss shop rule", () => {
    const identity = byId<never>("shop-identity-contact-ch");
    const run = (input: unknown, area: AreaContext["area"] = "ch", areaRules: AreaContext["areaRules"] = ["ch"]) =>
        runRules([identity] as never, input as never, areaContext({ area, areaRules }));
    const COMPLETE = "Beispiel AG, Musterweg 1, 8001 Zürich, E-Mail info@example.test";

    it("reports a shop whose pages have neither a Swiss address nor an e-mail address, with what was found", () => {
        const findings = run(shop());

        expect(findings.map((finding) => finding.state)).toStrictEqual(["not-found-by-text-search"]);
        expect(findings[0]?.values).toMatchObject({ hasAddress: "false", hasEmail: "false" });
    });

    it("reports what is missing when only one of the two is there", () => {
        expect(run(shop({ imprintExtra: "Beispiel AG, Musterweg 1, 8001 Zürich" }))[0]?.values).toMatchObject({ hasAddress: "true", hasEmail: "false" });
        expect(run(shop({ imprintExtra: "E-Mail info@example.test" }))[0]?.values).toMatchObject({ hasAddress: "false", hasEmail: "true" });
    });

    it("is silent on a shop with a street, a four-digit postcode, a city and an e-mail address", () => {
        expect(run(shop({ imprintExtra: COMPLETE }))).toStrictEqual([]);
    });

    it("reads a shop for businesses too, since the provision is not limited to consumers", () => {
        expect(run(shop({ answers: { audience: "businesses" } })).map((finding) => finding.state)).toStrictEqual(["not-found-by-text-search"]);
    });

    it("does not apply to a site that does not look like a shop, and applies when the owner says contracts are made online", () => {
        expect(run(nonShop()).map((finding) => [finding.state, finding.values.reason])).toStrictEqual([["not-applicable", "no-shop"]]);
        expect(run(nonShop({ concludesOnline: "yes" })).map((finding) => finding.state)).toStrictEqual(["not-found-by-text-search"]);
    });

    it("is not tested, not clean, when the start page could not be read", () => {
        const down = shop();

        down.http.pages = [];

        expect(run(down).map((finding) => finding.state)).toStrictEqual(["not-tested"]);
    });

    it("runs for a Swiss site with the Swiss rules on, and is skipped without a trace elsewhere", () => {
        for (const [area, areaRules] of [
            ["ch", []],
            ["de", ["ch"]],
            ["at", ["ch"]],
            ["ch", ["at"]],
        ] as const) {
            expect(run(shop(), area, areaRules), `${area} ${areaRules.join()}`).toStrictEqual([]);
        }

        expect(shopRules.filter((rule) => rule.onlyIn !== undefined).map((rule) => rule.id)).toStrictEqual(["shop-identity-contact-ch"]);
    });

    it("names the provision and says that the site's offer is read from its pages, not decided, and that the name was not searched for", () => {
        expect(identity.basis[0]?.reference).toContain("UWG Art. 3 Abs. 1 Bst. s Z 1");
        expect(identity.messages.de.observation).toContain("Der Name wurde nicht gesucht");
        expect(identity.messages.en.observation).toContain("The name was not searched for");
    });
});

describe("euTarget", () => {
    const input = site();
    const stateOf = (rules: ReadonlyArray<RuleDefinition<never>>, id: string, context: AreaContext) =>
        runRules(rules as never, input as never, context).find((finding) => finding.ruleId === id)?.state;

    it("runs the rules classed gdpr-area for a Swiss site with the Swiss rules on, and not without it", () => {
        const gdpr = Object.entries(AREA_DECISIONS)
            .filter(([, decision]) => decision.class === "gdpr-area")
            .map(([id]) => id);

        expect(gdpr.length).toBeGreaterThan(10);

        for (const id of gdpr) {
            expect(ruleRunsIn({ id }, areaContext({ area: "ch", areaRules: ["ch"], euTarget: true })), id).toBe(true);
            expect(ruleRunsIn({ id }, areaContext({ area: "ch", areaRules: ["ch"] })), id).toBe(false);
            expect(ruleRunsIn({ id }, areaContext({ area: "ch", euTarget: true })), `${id} with the Swiss rules off`).toBe(false);
            expect(ruleRunsIn({ id }, areaContext({ area: "ch", areaRules: ["at"], euTarget: true })), `${id} with the Austrian rules on`).toBe(false);
        }

        expect(stateOf(legalRules as never, "legal-privacy-controller-missing", areaContext({ area: "ch", areaRules: ["ch"], euTarget: true }))).not.toBe(
            "not-applicable",
        );
        expect(stateOf(legalRules as never, "legal-privacy-controller-missing", areaContext({ area: "ch", areaRules: ["ch"] }))).toBe("not-applicable");
    });

    it.each([
        ["ch", "Verantwortlich ist die Muster AG, Beispielweg 12, 8001 Zürich."],
        ["at", "Verantwortlich ist die Muster GmbH, Beispielweg 12, 1010 Wien."],
    ] as const)("reads the postcode of a %s site with four digits in the GDPR controller rule and the items found", (area, controller) => {
        const swiss = { ...site({ privacy: privacyHtml({ controller }) }), area };
        const results = runRules(legalRules, swiss, areaContext({ area, areaRules: area === "ch" ? ["ch"] : ["at"], euTarget: true }));
        const state = (id: string) => results.find((finding) => finding.ruleId === id)?.state;

        expect(state("legal-privacy-controller-missing")).toBeUndefined();
        expect(state("legal-privacy-items-found")).toBe("ok");
        expect(results.find((finding) => finding.ruleId === "legal-privacy-items-found")?.values.items).toContain("(1) a");
        // A German postcode on such a site is not read as the controller's address.
        const german = {
            ...site({ privacy: privacyHtml({ controller: "Verantwortlich ist die Muster GmbH, Beispielweg 12, 80331 München.", dpo: "" }) }),
            area,
        };

        expect(
            runRules(legalRules, german, areaContext({ area, areaRules: area === "ch" ? ["ch"] : ["at"], euTarget: true })).find(
                (finding) => finding.ruleId === "legal-privacy-controller-missing",
            )?.state,
        ).toBe("not-found-by-text-search");
    });

    it("keeps the area of a rule classed mixed-basis, and of every rule that is not gdpr-area", () => {
        const mixedBasis = Object.entries(AREA_DECISIONS)
            .filter(([, decision]) => decision.class === "mixed-basis" && !decision.areas.includes("ch"))
            .map(([id]) => id);
        const germany = Object.entries(AREA_DECISIONS)
            .filter(([, decision]) => decision.class === "germany-only")
            .map(([id]) => id);

        expect(mixedBasis.length).toBeGreaterThan(5);

        for (const id of [...mixedBasis, ...germany]) {
            expect(ruleRunsIn({ id }, areaContext({ area: "ch", areaRules: ["ch"], euTarget: true })), id).toBe(false);
        }
    });

    it("changes nothing for another area, with the flag of another country, or for a rule with its own `appliesIn`", () => {
        for (const area of ["at", "de"] as const) {
            expect(ruleRunsIn({ id: "legal-privacy-controller-missing" }, areaContext({ area, areaRules: ["ch"], euTarget: true }))).toBe(
                area === "at" || area === "de",
            );
        }

        expect(ruleRunsIn({ appliesIn: ["de"], id: "legal-privacy-controller-missing" }, areaContext({ area: "ch", areaRules: ["ch"], euTarget: true }))).toBe(
            false,
        );
    });

    it("leaves the table of decisions as it is: the privacy rules still list Germany and Austria", () => {
        expect(AREA_DECISIONS["legal-privacy-controller-missing"]?.areas).toStrictEqual(["at", "de"]);
    });

    it("is stored with the report only when the GDPR rules ran", () => {
        const make = (options: { euTarget?: boolean }) => {
            const context = areaContext({ area: "ch", areaRules: ["ch"], euTarget: options.euTarget });

            return toJsonReport(
                buildReport(runRules(legalRules, input, context), {
                    area: effectiveArea(context),
                    locale: "de",
                    rules: legalRules,
                    scannedOn: "2026-12-14",
                    site: "example.test",
                }),
            );
        };

        expect(make({ euTarget: true }).euTarget).toBe(true);
        expect(make({ euTarget: false })).not.toHaveProperty("euTarget");
        expect(make({})).not.toHaveProperty("euTarget");
    });

    it("quotes the commissioner on when the GDPR applies to a Swiss site, and says that Swiss companies are mainly bound by Swiss law", () => {
        expect(EDOEB_GDPR_FAQ.applies).toContain("um Waren oder Dienstleistungen in der EU anzubieten");
        expect(EDOEB_GDPR_FAQ.applies).toContain("das Verhalten der Personen zu beobachten");
        expect(EDOEB_GDPR_FAQ.primarily).toContain("in erster Linie Schweizer Recht");
    });
});

describe("a report of a Swiss site with the Swiss rules on", () => {
    const violations = scan([
        scanned("/", "start", {
            baseline: pass({ violations: [{ id: "image-alt", impact: "critical", nodeCount: 1, nodes: [{ selector: "img.logo", snippet: "<img>" }] }] }),
        }),
    ]);
    const reportOf = (options: { areaRules?: ["ch"] | []; legalArea?: "ch" } = {}) => {
        const context = areaContext({ area: options.legalArea, areaRules: options.areaRules });

        return toJsonReport(
            buildReport(runRules(accessibilityRules, violations, context), {
                area: effectiveArea(context),
                locale: "de",
                rules: accessibilityRules,
                scannedOn: "2026-12-14",
                site: "example.test",
            }),
        );
    };
    const textOf = (value: unknown): string => JSON.stringify(value);

    it("shows BehiG Art. 6 in place of the BFSG as the source of the accessibility findings, and says that the Article names no technical standard", () => {
        const report = reportOf({ areaRules: ["ch"], legalArea: "ch" });
        const references = report.findings.find((entry) => entry.ruleId === "a11y-violation")?.basis.map((entry) => entry.reference) ?? [];

        expect(references).toContain(behig6.reference);
        expect(references.some((reference) => reference.startsWith("BFSG"))).toBe(false);
        expect(behig6.reference).toContain("keine technische Norm");
        expect(report.notes.map((note) => note.text)).toContain(CH_ACCESSIBILITY_NOTE.de);
    });

    it("words the coverage line by the Act, and never presents the BFSG as binding the site", () => {
        const text = textOf(reportOf({ areaRules: ["ch"], legalArea: "ch" }));

        expect(text).toContain(CH_STANDARD_LINE.de);
        expect(text).not.toContain(STANDARD_LINE.de);
        expect(text.match(/.{60}BFSG.{60}/g) ?? []).toStrictEqual([]);
        expect(
            `${CH_ACCESSIBILITY_NOTE.de} ${CH_ACCESSIBILITY_NOTE.en} ${CH_STANDARD_LINE.de} ${CH_STANDARD_LINE.en} ${CH_CONSENT_NOTE.de} ${CH_CONSENT_NOTE.en}`,
        ).not.toMatch(VERDICT);
    });

    it("quotes in its notes only what BehiG Art. 6 says, and the consent note says it is about information and refusal", () => {
        expect(CH_ACCESSIBILITY_NOTE.de).toContain("Behinderte nicht auf Grund ihrer Behinderung diskriminieren dürfen");
        expect(BEHIG_6).toContain("Behinderte nicht auf Grund ihrer Behinderung diskriminieren");
        expect(CH_CONSENT_NOTE.de).toContain("nicht eine vorgängige Zustimmung");
        expect(CH_CONSENT_NOTE.en).toContain("not about prior consent");
    });

    it.each([
        ["no country rules are on", { legalArea: "ch" as const }],
        ["the list is empty", { areaRules: [] as [], legalArea: "ch" as const }],
        ["the site is German", {}],
    ])("is the report it always was when %s", (_name, options) => {
        const text = textOf(reportOf(options));

        expect(text).toContain("BFSG § 3 Abs. 1 mit BFSGV § 12 Nr. 3");
        expect(text).toContain(STANDARD_LINE.de);
        expect(text).not.toContain("BehiG");
    });

    it("swaps only the BFSG source of the rules that run everywhere", () => {
        expect(basisFor([SERVICE_BASIS], ["ch"])).toStrictEqual([behig6]);
        expect(basisFor([SERVICE_BASIS], ["at"])).not.toStrictEqual([behig6]);
        expect(basisFor([SERVICE_BASIS], [])).toStrictEqual([SERVICE_BASIS]);
    });
});
