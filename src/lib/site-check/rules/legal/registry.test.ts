import { describe, expect, it } from "vitest";

import { SERVICES, servicesSeen } from "@/lib/site-check/legal/hosts";
import { disputeNotice, hasWord } from "@/lib/site-check/legal/keywords";
import { privacyHtml, site } from "@/lib/site-check/rules/legal/fixtures";
import { KEYWORD_CHECK_NOTICE, KEYWORD_CHECK_SENTENCE } from "@/lib/site-check/rules/legal/notice";
import legalRules from "@/lib/site-check/rules/legal/registry";
import { allNamed, namedNotSeen, notNamed, policyServicesOf } from "@/lib/site-check/rules/legal/services";
import legalSteps from "@/lib/site-check/rules/legal/steps";
import { runRules } from "@/lib/site-check/rules/run-rules";
import type { RuleResult } from "@/lib/site-check/types";
import { vendorRegistry } from "@/lib/site-check/vendors/registry";

/** Checks over the texts and sources of every legal rule, as in the other areas. */

const FIELDS = ["observation", "recommendation", "title"] as const;
const FORMAL_ADDRESS = /\b(?:du|dein\w*|Sie|Ihr\w*|Ihnen)\b/;
const COLON_HINGE = /: (?!\{)/;
const HTTP_URL = /^https?:\/\//;
const HTTPS_URL = /^https:\/\//;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const OPEN_BRACE = /\{/;
const DPO_ARTICLE = /DSGVO Art\. 37/;
const PROFESSION_DIRECTIVES = /89\/48|92\/51/;
/** Words a result must not use: a legal verdict. The rules state what a search found. */
const VERDICT = /illegal|violat|unlawful|strictly necessary|rechtswidrig|verstößt|verstoß|unzulässig|abmahn|bußgeld|fine of|penalt/i;
const FILE_RULES = import.meta.glob<{ default: { evaluate?: unknown; id?: string } }>(["./*.ts", "!./*.test.ts"], { eager: true });

describe("the legal rule registry", () => {
    it("registers every rule file, with unique ids that start with legal- and the group legal-pages", () => {
        const ids = legalRules.map((rule) => rule.id);
        const defined = Object.values(FILE_RULES)
            .map((module) => module.default)
            .filter((value) => typeof value === "object" && typeof value.evaluate === "function")
            .map((value) => value.id);

        expect(new Set(ids).size).toBe(ids.length);
        expect(defined.length).toBeGreaterThan(30);
        expect(new Set(defined)).toStrictEqual(new Set(ids));

        for (const rule of legalRules) {
            expect(rule.id.startsWith("legal-"), rule.id).toBe(true);
            expect(rule.group, rule.id).toBe("legal-pages");
        }
    });

    it("only uses step keys that exist in the steps of this area, with text in both languages", () => {
        const keys = new Set(legalSteps.map((step) => step.key));

        for (const rule of legalRules) {
            expect(keys.has(rule.stepKey), `${rule.id} uses the unknown step ${rule.stepKey}`).toBe(true);
        }

        for (const step of legalSteps) {
            for (const locale of ["de", "en"] as const) {
                expect(step.title[locale].trim(), `${step.key} ${locale} title`).not.toBe("");
                expect(step.text[locale].trim(), `${step.key} ${locale} text`).not.toBe("");
            }

            expect(step.text.de, step.key).not.toMatch(FORMAL_ADDRESS);
            expect(step.text.de, step.key).not.toMatch(COLON_HINGE);
            expect(step.text.de + step.title.de, step.key).not.toMatch(VERDICT);
        }
    });

    it("names a source for every rule and a url and a read date for every statute", () => {
        for (const rule of legalRules) {
            expect(rule.basis.length, rule.id).toBeGreaterThan(0);

            for (const entry of rule.basis) {
                expect(entry.reference.trim(), rule.id).not.toBe("");
            }

            const statutes = rule.basis.filter((item) => item.kind === "statute");

            for (const entry of statutes) {
                expect(entry.url, `${rule.id} ${entry.reference}`).toMatch(HTTP_URL);
                expect(entry.readOn, `${rule.id} ${entry.reference}`).toMatch(ISO_DATE);
            }
        }
    });

    it("cites no paragraph of a source that was not read", () => {
        const references = legalRules.flatMap((rule) => rule.basis.map((entry) => entry.reference)).join("\n");

        // The research did not read the data protection officer article or the professions directives.
        expect(references).not.toMatch(DPO_ARTICLE);
        expect(references).not.toMatch(PROFESSION_DIRECTIVES);

        // DDG § 5 has no click count, so the number is a convention and is never attributed to the statute.
        const twoClicks = legalRules.flatMap((rule) => rule.basis.filter((item) => item.reference.startsWith("Zwei Klicks")));

        expect(twoClicks.length).toBeGreaterThan(0);
        expect(twoClicks.every((item) => item.kind === "convention")).toBe(true);
    });

    it("uses neutral German wording and never states a verdict, in both languages", () => {
        for (const rule of legalRules) {
            for (const field of FIELDS) {
                expect(rule.messages.de[field], `${rule.id} de ${field}`).not.toMatch(FORMAL_ADDRESS);
                expect(rule.messages.de[field], `${rule.id} de ${field}`).not.toMatch(COLON_HINGE);
                expect(rule.messages.de[field], `${rule.id} de ${field}`).not.toMatch(VERDICT);
                expect(rule.messages.en[field], `${rule.id} en ${field}`).not.toMatch(VERDICT);
                expect(rule.messages.de[field], `${rule.id} de ${field}`).not.toContain(";");
                expect(rule.messages.de[field], `${rule.id} de ${field}`).not.toContain('"');
            }
        }
    });

    it("keeps titles free of placeholders, because a result that did not run has no values to fill them", () => {
        for (const rule of legalRules) {
            expect(rule.messages.de.title, rule.id).not.toMatch(OPEN_BRACE);
            expect(rule.messages.en.title, rule.id).not.toMatch(OPEN_BRACE);
        }
    });

    it("says in every recommendation that this is a keyword search and not a legal review", () => {
        for (const rule of legalRules) {
            expect(rule.messages.de.recommendation, rule.id).toContain(KEYWORD_CHECK_SENTENCE.de);
            expect(rule.messages.en.recommendation, rule.id).toContain(KEYWORD_CHECK_SENTENCE.en);
        }

        expect(KEYWORD_CHECK_NOTICE.de).toContain("keine Rechtsprüfung");
        expect(KEYWORD_CHECK_NOTICE.en).toContain("not a legal review");
    });

    it("gives a positive observation the severity ok and a problem another one", () => {
        for (const rule of legalRules) {
            expect(rule.severity === "ok", rule.id).toBe(rule.messages.en.recommendation.startsWith("Nothing to do."));
        }
    });

    it("marks owner questions as such and asks needsLegalReview wherever a statute decides", () => {
        // The rules that state a plain fact (a repealed or renamed law, a closed service, a number from a template) need no review.
        const plainFacts = new Set([
            "legal-imprint-rstv-reference",
            "legal-imprint-tdg-mdstv-reference",
            "legal-imprint-template-text",
            "legal-imprint-tmg-reference",
            "legal-imprint-vat-id-malformed",
            "legal-imprint-vat-id-placeholder",
            "legal-odr-link",
            "legal-privacy-privacy-shield-reference",
            "legal-privacy-template-text",
            "legal-privacy-ttdsg-reference",
        ]);
        const questions = legalRules.filter((rule) => rule.kind === "owner-question");
        const statutory = legalRules.filter((rule) => rule.basis.some((entry) => entry.kind === "statute") && !plainFacts.has(rule.id));

        expect(questions.every((rule) => rule.needsLegalReview)).toBe(true);
        expect(statutory.filter((rule) => !rule.needsLegalReview).map((rule) => rule.id)).toStrictEqual([]);
    });
});

describe("the host table", () => {
    it("gives every entry a source and a read date, and never an empty host list", () => {
        for (const entry of SERVICES) {
            expect(entry.source, entry.name).toMatch(HTTPS_URL);
            expect(entry.readOn, entry.name).toMatch(ISO_DATE);
            expect(entry.hosts.length, entry.name).toBeGreaterThan(0);
            expect(entry.policyNames.length, entry.name).toBeGreaterThan(0);
            expect(
                entry.hosts.every((host) => host === host.toLowerCase()),
                entry.name,
            ).toBe(true);
        }
    });

    it("shows an unconfirmed entry as possibly, apart from a confirmed one", () => {
        const table = [
            ...SERVICES,
            {
                confidence: "unconfirmed" as const,
                hosts: ["pixel.example.test"],
                name: "Beispiel-Messung",
                policyNames: ["beispiel-messung"],
                readOn: "2026-11-28",
                source: "https://docs.example.test/",
            },
        ];
        const input = site({ hosts: ["pixel.example.test", "fonts.googleapis.com"], privacy: privacyHtml() });
        const possibly = notNamed("unconfirmed", table)(input);
        const sure = notNamed("confirmed", table)(input);

        expect(possibly.map((entry) => [entry.state, entry.values.services])).toStrictEqual([["not-found-by-text-search", "Beispiel-Messung"]]);
        expect(sure.map((entry) => entry.values.services)).toStrictEqual(["Google Fonts"]);

        // With the shipped table nothing is unconfirmed yet, so the rule stays quiet.
        const shipped = legalRules.filter((rule) => rule.id === "legal-privacy-service-possibly-not-named");

        expect(shipped).toHaveLength(1);
        expect(runRules(shipped, input)).toStrictEqual([]);
    });
});

describe("the keyword module", () => {
    it("matches a word as a prefix at a word boundary", () => {
        expect(hasWord("Unsere Rechtsanwälte", ["rechtsanwält"])).toBe(true);
        expect(hasWord("Beispielweg", ["arzt"])).toBe(false);
    });

    it("classifies a consumer arbitration statement", () => {
        expect(disputeNotice("Wir nehmen an Verbraucherschlichtungsverfahren nicht teil.").kind).toBe("not-willing");
        expect(disputeNotice("Wir sind zur Teilnahme an der Verbraucherschlichtung bereit.").kind).toBe("willing");
        expect(disputeNotice("Siehe die Seite zur Verbraucherschlichtung.").kind).toBe("unclear");
        expect(disputeNotice("Nichts dazu.").kind).toBe("none");
    });
});

describe("the host table taken from the vendor registry", () => {
    const ORIGINAL_HOSTS = [
        ["fonts.googleapis.com", "Google Fonts"],
        ["www.googletagmanager.com", "Google Tag Manager"],
        ["maps.googleapis.com", "Google Maps"],
        ["www.youtube.com", "YouTube"],
        ["www.youtube-nocookie.com", "YouTube"],
        ["js.stripe.com", "Stripe"],
        ["connect.facebook.net", "Meta Pixel"],
        ["www.paypal.com", "PayPal"],
    ] as const;
    const FROM_REGISTRY = vendorRegistry.filter((entry) => entry.policyNames !== undefined);

    it("keeps the first services as they were, by the same name and host", () => {
        for (const [host, name] of ORIGINAL_HOSTS) {
            expect(
                servicesSeen([host]).map((entry) => entry.name),
                host,
            ).toStrictEqual([name]);
        }
    });

    it("adds every registry vendor that has policy names, once, under the vendor's name", () => {
        expect(FROM_REGISTRY.length).toBeGreaterThan(0);

        for (const vendor of FROM_REGISTRY) {
            const names = SERVICES.filter((entry) => entry.name === vendor.vendor);

            expect(names, vendor.vendor).toHaveLength(1);
            expect(names[0]?.source, vendor.vendor).toBe(vendor.source.url);
            expect(names[0]?.readOn, vendor.vendor).toBe(vendor.source.readOn);
            expect(servicesSeen(vendor.hosts.map((host) => host.replace("*.", "")))[0]?.name, vendor.vendor).toBe(vendor.vendor);
        }
    });

    it("keeps policy names in lower case and under one service each, so one word never names two services", () => {
        const owner = new Map<string, string>();

        for (const entry of SERVICES) {
            for (const word of [...entry.policyNames, ...(entry.looseNames ?? [])]) {
                expect(word, entry.name).toBe(word.toLowerCase());
                expect(owner.get(word) ?? entry.name, `${word} is a policy name of two services`).toBe(entry.name);
                owner.set(word, entry.name);
            }
        }
    });

    it("reports a loaded registry service the policy does not name, and stays quiet when it does", () => {
        const hosts = FROM_REGISTRY.flatMap((vendor) => vendor.hosts.map((host) => host.replace("*.", "")));
        const silent = notNamed("confirmed")(site({ hosts, privacy: privacyHtml() }));
        const names = FROM_REGISTRY.map((vendor) => vendor.policyNames?.[0] ?? "").join(", ");
        const named = notNamed("confirmed")(site({ hosts, privacy: privacyHtml({ extra: `Wir setzen ein: ${names}.` }) }));

        // The list in the observation is cut at a quote length, so the count is what shows every registry service was seen.
        expect(silent).toHaveLength(1);
        expect(silent[0]?.values.count).toBe(FROM_REGISTRY.length);

        expect(named).toStrictEqual([]);
    });

    it("puts no host under two services, so one loaded host never counts for two names", () => {
        for (const entry of SERVICES) {
            for (const host of entry.hosts) {
                expect(
                    servicesSeen([host]).map((seen) => seen.name),
                    host,
                ).toStrictEqual([entry.name]);
            }
        }
    });

    it("reports a service the policy names and the browser did not load", () => {
        const named = FROM_REGISTRY.map((vendor) => vendor.policyNames?.[0] ?? "").join(", ");
        const unseen = namedNotSeen()(site({ hosts: [], privacy: privacyHtml({ extra: `Wir setzen ein: ${named}.` }) }));
        const quiet = namedNotSeen()(site({ hosts: [], privacy: privacyHtml() }));

        expect(unseen).toHaveLength(1);
        expect(unseen[0]?.values.count).toBe(FROM_REGISTRY.length);
        expect(quiet).toStrictEqual([]);
    });
});

describe("the Meta Pixel and the word Facebook", () => {
    const PIXEL_HOST = "connect.facebook.net";
    const SOCIAL_SENTENCE = "Wenn Sie eine unserer Social-Media-Seiten (z.B. Facebook, Instagram) besuchen, gelten zusätzlich die Hinweise der Anbieter.";
    const servicesOf = (results: RuleResult[]): unknown[] => results.map((result) => result.values.services);

    it("does not read a social-media sentence as the pixel: a policy that only says Facebook names no pixel that was not seen", () => {
        expect(namedNotSeen()(site({ hosts: [], privacy: privacyHtml({ extra: SOCIAL_SENTENCE }) }))).toStrictEqual([]);
        expect(
            namedNotSeen()(site({ hosts: [], privacy: privacyHtml({ extra: "Betreiber der Plattform ist Meta Platforms Ireland Limited." }) })),
        ).toStrictEqual([]);
    });

    it("does not read a link to the network as the pixel, in the footer or in the text of the policy", () => {
        const footer = `<footer><a href="https://www.facebook.com/example">Facebook</a> <a href="https://www.instagram.com/example">Instagram</a></footer>`;
        const inFooter = privacyHtml().replace("</body>", `${footer}</body>`);
        const inText = privacyHtml({
            extra: `Folgen Sie uns auf <a href="https://www.facebook.com/example">Facebook</a> und <a href="https://www.instagram.com/example">Instagram</a>.`,
        });

        expect(inFooter).toContain("facebook.com/example");
        expect(inText).toContain("facebook.com/example");
        expect(namedNotSeen()(site({ hosts: [], privacy: inFooter }))).toStrictEqual([]);
        expect(namedNotSeen()(site({ hosts: [], privacy: inText }))).toStrictEqual([]);
    });

    it("keeps the finding for a policy that names the pixel, by any of its names, when the browser did not load it", () => {
        for (const sentence of [
            "Wir setzen das Meta Pixel ein.",
            "Wir setzen das Meta-Pixel ein.",
            "Wir setzen das Facebook Pixel ein.",
            "Wir setzen das Facebook-Pixel ein.",
            "Wir nutzen Facebook Custom Audiences für Anzeigen.",
            "Wir nutzen Meta Custom Audiences für Anzeigen.",
            `Das Skript wird von ${PIXEL_HOST} geladen.`,
        ]) {
            expect(servicesOf(namedNotSeen()(site({ hosts: [], privacy: privacyHtml({ extra: sentence }) }))), sentence).toStrictEqual(["Meta Pixel"]);
        }
    });

    it("keeps the pixel as named by the word Facebook when its host was loaded, so a loaded pixel is not reported as missing from the policy", () => {
        const input = site({ hosts: [PIXEL_HOST], privacy: privacyHtml({ extra: SOCIAL_SENTENCE }) });

        expect(notNamed("confirmed")(input)).toStrictEqual([]);
        expect(allNamed()(input).map((result) => result.values.services)).toStrictEqual(["Meta Pixel"]);
        expect(notNamed("confirmed")(site({ hosts: [PIXEL_HOST], privacy: privacyHtml() })).map((result) => result.values.services)).toStrictEqual([
            "Meta Pixel",
        ]);
    });

    it("reports a policy that names Meta Pixel as a service the page did not load, and stays quiet once the host was seen", () => {
        const privacy = privacyHtml({ extra: "Wir setzen das Meta Pixel ein." });

        expect(servicesOf(namedNotSeen()(site({ hosts: ["www.youtube.com"], privacy })))).toStrictEqual(["Meta Pixel"]);
        expect(namedNotSeen()(site({ hosts: [PIXEL_HOST], privacy }))).toStrictEqual([]);
    });
});

describe("the structured policy comparison", () => {
    it("returns undefined when no browser measured hosts and no-policy when the policy cannot be read", () => {
        expect(policyServicesOf(site({}))).toBeUndefined();
        expect(policyServicesOf(site({ hosts: ["fonts.googleapis.com"], privacy: null }))).toMatchObject({ services: [], status: "no-policy" });
    });

    it("reports every loaded service with its engine matching and one policy sentence for a gap", () => {
        const comparison = policyServicesOf(
            site({
                hosts: ["fonts.googleapis.com", "maps.googleapis.com"],
                privacy: privacyHtml({ extra: "Empfänger sind Drittanbieter. Wir nutzen Google Web Fonts." }),
            }),
        );

        expect(comparison?.status).toBe("compared");
        expect(comparison?.services).toMatchObject([
            { confidence: "confirmed", hosts: ["fonts.googleapis.com"], name: "Google Fonts", status: "named" },
            { confidence: "confirmed", hosts: ["maps.googleapis.com"], name: "Google Maps", status: "missing" },
        ]);
        expect(comparison?.services[0]).not.toHaveProperty("snippet");
        expect(comparison?.services[1]?.snippet).toMatch(/^Empfänger /u);
    });
});
