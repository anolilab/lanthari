import { describe, expect, it } from "vitest";

import catalogProblems from "@/lib/site-check/rules/catalog";
import aiChatDisclosureQuestionRule from "@/lib/site-check/rules/legal/ai-chat-disclosure-question";
import { FILLER, FOOTER, site } from "@/lib/site-check/rules/legal/fixtures";
import { pageAt } from "@/lib/site-check/rules/seo/fixtures";
import { runRules } from "@/lib/site-check/rules/run-rules";

/** Pages are invented. The widget addresses are the ones the vendors' own documentation names. */

const start = (script: string): string =>
    `<html><body><header><nav><a href="/ueber">Über uns</a></nav></header><main><h1>Willkommen</h1><p>${FILLER}</p></main>${FOOTER}${script}</body></html>`;

const run = (input: ReturnType<typeof site>) => runRules([aiChatDisclosureQuestionRule], input);

describe("legal-ai-chat-disclosure-question", () => {
    it("asks about a chat whose script address is in the page, and names the vendor and the page", () => {
        const findings = run(site({ start: start('<script src="https://cdn.voiceflow.com/widget-next/bundle.mjs"></script>') }));

        expect(findings).toMatchObject([
            {
                kind: "owner-question",
                needsLegalReview: true,
                severity: "low",
                state: "owner-question",
                values: { url: "https://example.test/", vendor: "Voiceflow" },
            },
        ]);
    });

    it("also finds a loader that builds the address in an inline script", () => {
        const loader =
            '<script>(function(d,t){var v=d.createElement(t);v.src="https://widget.kommunicate.io/kommunicate-widget-3.0.min.js";d.head.appendChild(v)})(document,"script")</script>';

        expect(run(site({ start: start(loader) }))).toMatchObject([{ values: { vendor: "Kommunicate" } }]);
    });

    it("finds a chat the browser saw before any click, when the page source does not show it", () => {
        expect(run(site({ hosts: ["cdn.botpress.cloud"] }))).toMatchObject([{ values: { url: "https://example.test/", vendor: "Botpress" } }]);
    });

    it("asks once per vendor, and again for a second vendor", () => {
        const input = site({
            extraPages: [pageAt("/hilfe", start('<script src="https://widget.kommunicate.io/kommunicate-widget-3.0.min.js"></script>'))],
            hosts: ["cdn.voiceflow.com", "runtime-api.voiceflow.com"],
        });

        expect(run(input).map((finding) => finding.values.vendor)).toStrictEqual(["Kommunicate", "Voiceflow"]);
    });

    it.each([
        ["held back by Cookiebot", '<script type="text/plain" data-cookieconsent="marketing" src="https://cdn.botpress.cloud/webchat/v2/inject.js"></script>'],
        [
            "held back, an inline loader",
            '<script type="text/plain" data-cookieconsent="marketing">var s=document.createElement("script");s.src="https://cdn.botpress.cloud/webchat/v2/inject.js";document.body.appendChild(s)</script>',
        ],
        ["held back by Usercentrics", '<script type="text/plain" data-usercentrics="Botpress" src="https://cdn.botpress.cloud/webchat/v2/inject.js"></script>'],
        [
            "loaded later by Cloudflare Rocket Loader",
            '<script type="0a1b2c3d4e-text/javascript" src="https://cdn.botpress.cloud/webchat/v2/inject.js"></script>',
        ],
        ["loaded later by WP Rocket", '<script type="rocketlazyloadscript" data-rocket-src="https://cdn.botpress.cloud/webchat/v2/inject.js"></script>'],
        ["loaded later by LiteSpeed", '<script type="litespeed/javascript" data-src="https://cdn.botpress.cloud/webchat/v2/inject.js"></script>'],
        ["run by Partytown", '<script type="text/partytown" src="https://cdn.botpress.cloud/webchat/v2/inject.js"></script>'],
    ])("still finds a chat of Botpress %s: the site uses it", (_how, script) => {
        expect(run(site({ start: start(script) }))).toMatchObject([{ values: { url: "https://example.test/", vendor: "Botpress" } }]);
    });

    it("does not take an address that a data block only names for a chat", () => {
        const named =
            '<script id="__NEXT_DATA__" type="application/json">{"article":"Wir haben https://cdn.botpress.cloud/webchat/v2/inject.js getestet"}</script>';

        expect(run(site({ start: start(named) }))).toStrictEqual([]);
    });

    it("does not count a mention of the host in the text of a page or a link to the vendor", () => {
        const prose = start('<p>Wir haben cdn.voiceflow.com ausprobiert.</p><a href="https://cdn.voiceflow.com/docs">Docs</a>');

        expect(run(site({ start: prose }))).toStrictEqual([]);
    });

    it("finds a chat in a frame", () => {
        expect(run(site({ start: start('<iframe src="https://widget.kommunicate.io/chat"></iframe>') }))).toMatchObject([
            { values: { vendor: "Kommunicate" } },
        ]);
    });

    it("is silent without a known chat, for a look-alike host and for a page that did not answer with 200", () => {
        expect(run(site())).toStrictEqual([]);
        expect(run(site({ hosts: ["evil-cdn.voiceflow.com.example.test", "www.googletagmanager.com"] }))).toStrictEqual([]);
        expect(
            run(site({ extraPages: [pageAt("/gone", start('<script src="https://cdn.voiceflow.com/widget-next/bundle.mjs"></script>'), { status: 404 })] })),
        ).toStrictEqual([]);
    });

    it("puts the duty on the providers and not on the site, and does not say the chat uses an AI", () => {
        const [finding] = run(site({ hosts: ["cdn.botpress.cloud"] }));
        const texts = [aiChatDisclosureQuestionRule.messages.de.observation, aiChatDisclosureQuestionRule.messages.en.observation];

        expect(finding?.basis.map((entry) => entry.reference)).toStrictEqual(["Verordnung (EU) 2024/1689 Art. 50 Abs. 1 und 5"]);
        expect(texts[0]).toContain("verpflichtet die Anbieter");
        expect(texts[0]).toContain("lässt sich von außen nicht erkennen");
        expect(texts[0]).not.toContain("künstlicher Intelligenz an");
        expect(texts[1]).toContain("requires the providers");
        expect(texts[1]).toContain("cannot be seen from outside");
    });

    it("has a complete catalog", () => {
        expect(catalogProblems(aiChatDisclosureQuestionRule, [{ url: "https://example.test/", vendor: "Voiceflow" }])).toStrictEqual([]);
    });
});
