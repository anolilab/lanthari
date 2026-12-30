import { describe, expect, it } from "vitest";

import cookieData from "@/lib/site-check/data/cookies.generated.json" with { type: "json" };
import { formatMessage } from "@/lib/site-check/message";

import addedWithoutClick from "@/lib/site-check/rules/consent/added-without-click";
import askedAgainAfterReject from "@/lib/site-check/rules/consent/asked-again-after-reject";
import buttonValues from "@/lib/site-check/rules/consent/button-values";
import choiceChangesNothing from "@/lib/site-check/rules/consent/choice-changes-nothing";
import consentCookieLifetime from "@/lib/site-check/rules/consent/consent-cookie-lifetime";
import {
    acceptButton,
    bannerSnapshot,
    button,
    cleanSnapshots,
    cookie,
    everyState,
    firstPartyRequest,
    legalLinks,
    quietSnapshot,
    rejectButton,
    request,
    scenario,
    storageEntry,
    toCapture,
    VENDOR_HOST,
    withFailedState,
} from "@/lib/site-check/rules/consent/fixtures";
import frameNotLoaded from "@/lib/site-check/rules/consent/frame-not-loaded";
import gpcSignal from "@/lib/site-check/rules/consent/gpc-signal";
import legalLinksCovered from "@/lib/site-check/rules/consent/legal-links-covered";
import consentRules from "@/lib/site-check/rules/consent/registry";
import rejectFirstLayer from "@/lib/site-check/rules/consent/reject-first-layer";
import servicesVsHosts from "@/lib/site-check/rules/consent/services-vs-hosts";
import { startPageFrameHosts, startPageHosts } from "@/lib/site-check/rules/consent/shared";
import storageBeforeClick from "@/lib/site-check/rules/consent/storage-before-click";
import thirdPartyBeforeClick from "@/lib/site-check/rules/consent/third-party-before-click";
import withdrawalControl from "@/lib/site-check/rules/consent/withdrawal-control";
import type { CapturedRequest } from "@/lib/site-check/snapshot";
import { CONSENT_STATES } from "@/lib/site-check/snapshot";
import type { Finding } from "@/lib/site-check/types";
import { runRules } from "@/lib/site-check/rules/run-rules";

const NEEDS_BANNER = [
    "consent-choice-changes-nothing",
    "consent-reject-first-layer",
    "consent-button-values",
    "consent-withdrawal-control",
    "consent-asked-again-after-reject",
];

const byRule = (capture: ReturnType<typeof scenario>): Record<string, Finding[] | undefined> => {
    const groups: Record<string, Finding[] | undefined> = {};

    for (const finding of runRules(consentRules, capture)) {
        groups[finding.ruleId] = [...(groups[finding.ruleId] ?? []), finding];
    }

    return groups;
};

describe("a banner that is not recognised", () => {
    const capture = scenario([["none", "first-load", { requests: [firstPartyRequest("first-load"), request(VENDOR_HOST)] }]], {
        banner: { isRecognised: false, tool: "maybe-a-tool" },
    });
    const results = byRule(capture);

    it("reports C03, C05, C06, C09 and C10 as not tested with the reason, never as a clean result", () => {
        for (const id of NEEDS_BANNER) {
            expect(
                results[id]?.map((finding) => finding.state),
                id,
            ).toStrictEqual(["not-tested"]);
            expect(results[id]?.[0]?.values, id).toMatchObject({
                consentTool: "maybe-a-tool",
                reason: "banner-not-recognised",
                reasonId: "banner-not-recognised",
            });
        }
    });

    it("still runs C01 and C02", () => {
        const withStorage = scenario(
            [["none", "first-load", { cookies: [cookie("_trk", { party: "third" })], requests: [firstPartyRequest("first-load"), request(VENDOR_HOST)] }]],
            {
                banner: { isRecognised: false },
            },
        );

        expect(runRules([storageBeforeClick], withStorage).map((finding) => finding.state)).toStrictEqual(["found"]);
        expect(runRules([thirdPartyBeforeClick], withStorage).map((finding) => [finding.state, finding.values.host])).toStrictEqual([["found", VENDOR_HOST]]);
        expect(results["consent-third-party-before-click"]?.map((finding) => finding.state)).toStrictEqual(["found"]);
    });
});

describe("a state or a button that is missing", () => {
    it("gives the reason the capture reports", () => {
        const reject = withFailedState("reject", "button-missing");
        const results = byRule(reject);

        for (const id of ["consent-choice-changes-nothing", "consent-reject-first-layer", "consent-button-values", "consent-asked-again-after-reject"]) {
            expect(
                results[id]?.map((finding) => finding.state),
                id,
            ).toStrictEqual(["not-tested"]);
            expect(results[id]?.[0]?.values.reason, id).toBe("button-missing");
        }

        expect(results["consent-withdrawal-control"]).toBeUndefined();
    });

    it("gives the reason of a state that failed for another cause", () => {
        const results = byRule(withFailedState("accept", "timeout"));

        expect(results["consent-withdrawal-control"]?.[0]?.values.reason).toBe("timeout");
        expect(results["consent-cookie-lifetime"]?.[0]?.values.reason).toBe("timeout");
    });

    it("reports a page that was only a bot challenge as not tested, never as clean", () => {
        const snapshots = cleanSnapshots();

        snapshots.none = [bannerSnapshot("none", "first-load", { challengePage: true })];

        const results = byRule(toCapture(snapshots));

        expect(results["consent-storage-before-click"]?.[0]).toMatchObject({ state: "not-tested", values: { reason: "unknown" } });
        expect(results["consent-third-party-before-click"]?.[0]?.state).toBe("not-tested");
    });

    it("reports a missing reload as not tested", () => {
        const snapshots = cleanSnapshots();

        snapshots.reject = [bannerSnapshot("reject", "first-load")];

        expect(byRule(toCapture(snapshots))["consent-asked-again-after-reject"]?.[0]?.state).toBe("not-tested");
    });
});

describe("c01 storage before a click", () => {
    const rendered = (locale: "de" | "en", values: Record<string, number | string>): string =>
        formatMessage(storageBeforeClick.messages[locale].observation, values)
            .map((segment) => segment.value)
            .join("");

    it("lists cookies and storage entries with name, party, expiry and the shape of the value, the consent tool's own entries included", () => {
        const capture = scenario([
            [
                "none",
                "first-load",
                {
                    cookies: [
                        cookie("_trk", {
                            domain: ".vendor-example.test",
                            expires: 1_900_000_000,
                            party: "third",
                            value: "3f2a9c1e-5b7d-4e8a-9c0b-1d2e3f4a5b6c",
                        }),
                        cookie("lang", { value: "de" }),
                        cookie("consent", { belongsToConsentTool: true }),
                    ],
                    storage: [storageEntry("counter", { kind: "session", value: "4" }), storageEntry("cmp", { belongsToConsentTool: true })],
                },
            ],
        ]);
        const findings = runRules([storageBeforeClick], capture);

        expect(findings.map((finding) => Object.fromEntries(Object.entries(finding.values).filter(([key]) => !key.startsWith("databaseNote"))))).toStrictEqual([
            { domain: ".vendor-example.test", expires: "2030-03-17", idShaped: "true", kind: "cookie", name: "_trk", party: "third" },
            { domain: "example.test", expires: "session", idShaped: "false", kind: "cookie", name: "lang", party: "first" },
            { domain: "example.test", expires: "session", idShaped: "false", kind: "cookie", name: "consent", party: "first" },
            { domain: "example.test", expires: "-", idShaped: "false", kind: "session", name: "counter", party: "first" },
            { domain: "example.test", expires: "-", idShaped: "false", kind: "local", name: "cmp", party: "first" },
        ]);
        expect(findings.map((finding) => finding.severity)).toStrictEqual(["high", "medium", "medium", "medium", "medium"]);
        expect(findings.map((finding) => [finding.values.name, finding.values.databaseNoteDe === "", finding.values.databaseNoteEn === ""])).toStrictEqual([
            ["_trk", false, false],
            ["lang", false, false],
            ["consent", false, false],
            ["counter", true, true],
            ["cmp", true, true],
        ]);
    });

    it("names what the Open Cookie Database says about a cookie name, and does not classify storage entries by name", () => {
        const capture = scenario([
            [
                "none",
                "first-load",
                {
                    cookies: [cookie("_ga_ABC123"), cookie("token"), cookie("PHPSESSID")],
                    // The database mixes cookie names and storage keys; a storage key is not looked up as a cookie.
                    storage: [storageEntry("cookie_consent", { kind: "local" })],
                },
            ],
        ]);
        const findings = runRules([storageBeforeClick], capture);
        const byName = new Map(findings.map((finding) => [finding.values.name, finding]));

        expect(byName.get("_ga_ABC123")?.values.databaseNoteDe).toContain("nur zum Namen: Analytics, Google");
        expect(byName.get("_ga_ABC123")?.values.databaseNoteEn).toContain("on the name only: Analytics, Google");
        // Two entries disagree on category and vendor: the note names neither.
        expect(byName.get("token")?.values.databaseNoteDe).toContain("nur zum Namen: –");
        expect(byName.get("PHPSESSID")?.values.databaseNoteDe).toContain("nur zum Namen: Functional, PHP.net");
        expect(byName.get("cookie_consent")?.values).toMatchObject({ databaseNoteDe: "", databaseNoteEn: "" });

        // A storage entry never shows the cookie-name database clause, in either language.
        for (const locale of ["de", "en"] as const) {
            const storageText = rendered(locale, byName.get("cookie_consent")!.values);

            expect(storageText).not.toContain("Open Cookie Database");
            expect(storageText).not.toContain("Cookie");
            expect(storageText.endsWith(".")).toBe(true);
        }
    });

    it("renders the database note with its licence, read date from the data file and the limit that it is about the name only, in both languages", () => {
        const capture = scenario([["none", "first-load", { cookies: [cookie("_ga_ABC123")] }]]);
        const [finding] = runRules([storageBeforeClick], capture);

        expect(finding).toBeDefined();

        const german = rendered("de", finding!.values);
        const english = rendered("en", finding!.values);

        expect(german).toContain(`Open Cookie Database (Apache-2.0, Stand ${cookieData.retrievedOn})`);
        expect(english).toContain(`Open Cookie Database (Apache-2.0, read ${cookieData.retrievedOn})`);
        expect(german).toContain("Analytics, Google");
        expect(english).toContain("Analytics, Google");
        expect(german).toContain("gilt dem Namen, nicht diesem Cookie");
        expect(german).toContain("sagt nicht, ob eine Einwilligung nötig ist");
        expect(english).toContain("about the name, not this cookie");
        expect(english).toContain("says nothing about whether consent is needed");
    });
});

describe("c02 third parties before a click", () => {
    it("lists a host once with its request count, and leaves an aborted request out", () => {
        const capture = scenario([
            [
                "none",
                "first-load",
                {
                    requests: [
                        firstPartyRequest("first-load"),
                        request(VENDOR_HOST),
                        request(VENDOR_HOST, { resourceType: "image", url: `https://${VENDOR_HOST}/p.gif` }),
                        request("blocked.vendor-example.test", { aborted: true }),
                    ],
                },
            ],
        ]);

        expect(runRules([thirdPartyBeforeClick], capture).map((finding) => finding.values)).toStrictEqual([
            { count: 2, host: VENDOR_HOST, types: "script, image" },
        ]);
    });
});

describe("an embedded frame that was not loaded", () => {
    const refusedFrame = (host: string, overrides: Partial<CapturedRequest> = {}): CapturedRequest =>
        request(host, { aborted: true, isFrameRefused: true, resourceType: "document", status: undefined, url: `https://${host}/embed`, ...overrides });

    const withFrames = (...requests: CapturedRequest[]) => scenario([["none", "first-load", { requests: [firstPartyRequest("first-load"), ...requests] }]]);

    it("names the host as not tested, once, and says nothing was contacted by the rules about contacted hosts", () => {
        const capture = withFrames(refusedFrame("player.vendor-example.test"), refusedFrame("player.vendor-example.test", { resourceType: "script" }));

        expect(runRules([frameNotLoaded], capture)).toMatchObject([{ state: "not-tested", values: { host: "player.vendor-example.test" } }]);
        expect(runRules([thirdPartyBeforeClick], capture)).toStrictEqual([]);
        expect(startPageHosts(capture)).toStrictEqual([]);
        expect(startPageFrameHosts(capture)).toStrictEqual(["player.vendor-example.test"]);
    });

    it("finds a host in any state and phase, and lists each host once", () => {
        const capture = scenario([
            ["none", "first-load", { requests: [firstPartyRequest("first-load"), refusedFrame("a.vendor-example.test")] }],
            ["reject", "after-reload", { requests: [firstPartyRequest("after-reload"), refusedFrame("b.vendor-example.test", { phase: "after-reload" })] }],
            ["accept", "after-click", { requests: [firstPartyRequest("after-click"), refusedFrame("a.vendor-example.test", { phase: "after-click" })] }],
        ]);

        expect(runRules([frameNotLoaded], capture).map((finding) => finding.values.host)).toStrictEqual(["a.vendor-example.test", "b.vendor-example.test"]);
        // The overview of the start page counts only the frames asked for before any click.
        expect(startPageFrameHosts(capture)).toStrictEqual(["a.vendor-example.test"]);
    });

    it("stays silent for a request that was aborted for another reason", () => {
        const capture = withFrames(request("blocked.vendor-example.test", { aborted: true }));

        expect(runRules([frameNotLoaded], capture)).toStrictEqual([]);
    });

    it("does not count the refused frame as a contact with the host", () => {
        const capture = withFrames(refusedFrame("player.vendor-example.test"), request("real.vendor-example.test"));

        expect(runRules([thirdPartyBeforeClick], capture).map((finding) => finding.values.host)).toStrictEqual(["real.vendor-example.test"]);
    });

    it("is listed with the not-tested items of the report as a note on the method, with its own text and the host", () => {
        const [finding] = runRules([frameNotLoaded], withFrames(refusedFrame("player.vendor-example.test")));

        expect(finding?.state).toBe("not-tested");
        expect(finding?.values).toMatchObject({ host: "player.vendor-example.test", reason: "method-note" });
    });
});

describe("c03 the choice changes nothing", () => {
    const vendor = (phase: "after-reload" | "first-load") => [firstPartyRequest(phase), request(VENDOR_HOST, { phase })];

    it("reports the hosts that load in all four states after the reload and does not count the consent tool's cookies, whatever they hold in each state", () => {
        const consent = (value: string) => cookie("cmplz_consent", { belongsToConsentTool: true, phase: "after-reload", value });
        const capture = scenario([
            ["none", "after-reload", { cookies: [consent("none")], requests: vendor("after-reload") }],
            ["reject", "after-reload", { cookies: [consent("deny")], requests: vendor("after-reload") }],
            ["accept", "after-reload", { cookies: [consent("allow")], requests: vendor("after-reload") }],
            ["gpc", "after-reload", { cookies: [consent("gpc")], requests: vendor("after-reload") }],
        ]);

        expect(runRules([choiceChangesNothing], capture).map((finding) => finding.values)).toStrictEqual([
            { item: VENDOR_HOST, kind: "host", phase: "after-reload" },
        ]);
    });

    it("keeps the cover severity for third parties and gives a first-party item the middle one", () => {
        const both = {
            cookies: [cookie("lang", { phase: "after-reload" }), cookie("_trk", { party: "third", phase: "after-reload" })],
            requests: vendor("after-reload"),
        };
        const findings = runRules([choiceChangesNothing], scenario(everyState(both)));

        expect(findings.map((finding) => [finding.values.item, finding.severity])).toStrictEqual([
            [VENDOR_HOST, "high"],
            ["lang @ example.test", "medium"],
            ["_trk @ example.test", "high"],
        ]);
    });

    it("leaves out what the choice does change", () => {
        const capture = scenario([
            ["none", "after-reload", { requests: vendor("after-reload") }],
            ["accept", "after-reload", { requests: vendor("after-reload") }],
            ["gpc", "after-reload", { requests: vendor("after-reload") }],
        ]);

        expect(runRules([choiceChangesNothing], capture)).toStrictEqual([]);
    });

    it("ignores what loads before the click, so a tracker that stops once the refusal is stored is not reported", () => {
        const capture = scenario([
            ...CONSENT_STATES.map((state) => [state, "first-load", { requests: vendor("first-load") }] as const),
            ["none", "after-reload", { requests: vendor("after-reload") }],
            ["accept", "after-reload", { requests: vendor("after-reload") }],
            ["gpc", "after-reload", { requests: vendor("after-reload") }],
        ]);

        expect(runRules([choiceChangesNothing], capture)).toStrictEqual([]);
    });

    it("compares cookies and storage too", () => {
        const afterReload = {
            cookies: [cookie("_trk", { party: "third", phase: "after-reload" })],
            storage: [storageEntry("counter", { phase: "after-reload" })],
        };
        const capture = scenario(everyState(afterReload));

        expect(runRules([choiceChangesNothing], capture).map((finding) => finding.values)).toStrictEqual([
            { item: "_trk @ example.test", kind: "cookie", phase: "after-reload" },
            { item: "counter", kind: "local", phase: "after-reload" },
        ]);
    });

    it("is not tested when any one state is missing", () => {
        expect(runRules([choiceChangesNothing], withFailedState("gpc", "deadline"))[0]).toMatchObject({ state: "not-tested", values: { reason: "deadline" } });
    });

    it("is not tested when one state has no load after the reload, and never reads as clean", () => {
        const snapshots = cleanSnapshots();

        snapshots.gpc = [quietSnapshot("gpc", "first-load")];

        expect(runRules([choiceChangesNothing], toCapture(snapshots))[0]).toMatchObject({ state: "not-tested", values: { reason: "unknown" } });
    });

    it("stays silent for a site that loads nothing from a third party", () => {
        expect(runRules([choiceChangesNothing], scenario(everyState({})))).toStrictEqual([]);
    });
});

describe("c05 reject on the first layer", () => {
    it("reports the missing reject button with the counted clicks, and `?` where none were counted", () => {
        const buttons = [acceptButton(), rejectButton({ layer: "second" })];

        expect(
            runRules(
                [rejectFirstLayer],
                scenario([["none", "first-load", { buttons }]], { banner: { acceptClicks: 1, isRecognised: true, rejectClicks: 3 } }),
            )[0]?.values,
        ).toStrictEqual({
            acceptClicks: 1,
            acceptLabel: "Alle akzeptieren",
            rejectClicks: 3,
        });
        expect(runRules([rejectFirstLayer], scenario([["none", "first-load", { buttons }]]))[0]?.values).toMatchObject({
            acceptClicks: "?",
            rejectClicks: "?",
        });
    });

    it("words an absent reject button as not found by a text search, and sees the common German and English labels for rejecting", () => {
        const [result] = runRules([rejectFirstLayer], scenario([["none", "first-load", { buttons: [acceptButton(), button("Einstellungen")] }]]));

        expect(result?.state).toBe("not-found-by-text-search");

        for (const label of ["Weiter ohne Einwilligung", "Nur notwendige Cookies", "Alle ablehnen", "Continue without accepting"]) {
            expect(runRules([rejectFirstLayer], scenario([["none", "first-load", { buttons: [acceptButton(), button(label)] }]])), label).toStrictEqual([]);
        }
    });

    it("is not tested without an accept button to compare with", () => {
        expect(runRules([rejectFirstLayer], scenario([["none", "first-load", { buttons: [] }]]))[0]).toMatchObject({
            state: "not-tested",
            values: { reason: "button-missing" },
        });
    });
});

describe("c06 button values", () => {
    it("reports the raw values of both buttons and never a pass or a fail", () => {
        const results = runRules([buttonValues], scenario());

        expect(results).toHaveLength(1);
        expect(results[0]).toMatchObject({
            kind: "measured",
            state: "owner-question",
            values: {
                acceptBackground: "rgb(0, 100, 0)",
                acceptContrast: 7.1,
                acceptFontSize: 16,
                acceptFontWeight: 700,
                acceptHeight: 44,
                acceptInViewport: "true",
                acceptWidth: 160,
                rejectBackground: "rgb(240, 240, 240)",
                rejectContrast: 3.2,
                rejectFontSize: 14,
                rejectHeight: 36,
                rejectLayer: "first",
                rejectWidth: 120,
            },
        });
        expect(results[0]?.severity).toBe("low");
    });

    it("is not tested when the reject button is missing", () => {
        expect(runRules([buttonValues], scenario([["none", "first-load", { buttons: [acceptButton()] }]]))[0]).toMatchObject({
            state: "not-tested",
            values: { reason: "button-missing" },
        });
    });
});

describe("c08 legal links", () => {
    it("does not apply to a page without an imprint or privacy link, and is not tested where nothing was hit-tested", () => {
        expect(runRules([legalLinksCovered], scenario([["none", "first-load", { links: [] }]]))[0]).toMatchObject({
            state: "not-applicable",
            values: { reason: "no-legal-page" },
        });
        expect(
            runRules(
                [legalLinksCovered],
                scenario([
                    [
                        "none",
                        "first-load",
                        {
                            links: legalLinks(true).map(({ href, text }) => {
                                return { href, text };
                            }),
                        },
                    ],
                ]),
            )[0],
        ).toMatchObject({ state: "not-tested", values: { reason: "unknown" } });
    });
});

describe("c09 withdrawal control", () => {
    it("names each page after the choice that has no control, in the page's own words", () => {
        const none = { buttons: [], links: [] };
        const capture = scenario([
            ["accept", "after-click", none],
            ["accept", "after-reload", { ...none, links: [{ href: "https://example.test/cookies", text: "Cookie settings" }] }],
        ]);

        expect(runRules([withdrawalControl], capture)).toStrictEqual([]);

        const otherPage = scenario([
            ["accept", "after-click", { ...none, url: "https://example.test/a" }],
            ["accept", "after-reload", { ...none, links: [{ href: "https://example.test/cookies", text: "Cookie settings" }] }],
        ]);

        expect(runRules([withdrawalControl], otherPage).map((finding) => [finding.state, finding.values.url])).toStrictEqual([
            ["not-found-by-text-search", "https://example.test/a"],
        ]);
    });
});

describe("c11 consent cookie lifetime", () => {
    it("reports the expiry day and leaves out a session cookie, and a persistent one that holds no identifier", () => {
        const consentCookie = (name: string, value: string, expires?: number) =>
            cookie(name, { belongsToConsentTool: true, expires, phase: "after-click", value });
        const capture = scenario([
            [
                "accept",
                "after-click",
                {
                    cookies: [
                        consentCookie("kept", "3f2a9c1e-5b7d-4e8a-9c0b-1d2e3f4a5b6c", 1_900_000_000),
                        consentCookie("session", "3f2a9c1e-5b7d-4e8a-9c0b-1d2e3f4a5b6c"),
                        consentCookie("plain", "all", 1_900_000_000),
                    ],
                },
            ],
        ]);

        expect(runRules([consentCookieLifetime], capture).map((finding) => finding.values)).toStrictEqual([
            { domain: "example.test", expires: "2030-03-17", name: "kept" },
        ]);
    });

    it("reads a consent cookie that was already there on the first load", () => {
        const capture = scenario([
            [
                "accept",
                "first-load",
                { cookies: [cookie("pre", { belongsToConsentTool: true, expires: 1_900_000_000, value: "3f2a9c1e-5b7d-4e8a-9c0b-1d2e3f4a5b6c" })] },
            ],
        ]);

        expect(runRules([consentCookieLifetime], capture).map((finding) => finding.values.name)).toStrictEqual(["pre"]);
    });
});

describe("c12 added without a click", () => {
    it("reports what appears after the reload and not what was already there", () => {
        const capture = scenario([
            ["none", "first-load", { requests: [firstPartyRequest("first-load"), request(VENDOR_HOST)] }],
            [
                "none",
                "after-reload",
                {
                    requests: [
                        firstPartyRequest("after-reload"),
                        request(VENDOR_HOST, { phase: "after-reload" }),
                        request("beacon.vendor-example.test", { phase: "after-reload" }),
                    ],
                },
            ],
        ]);

        expect(runRules([addedWithoutClick], capture).map((finding) => finding.values)).toStrictEqual([{ item: "beacon.vendor-example.test", kind: "host" }]);
    });
});

describe("c10 asked again after a reject", () => {
    it("counts a banner button in the viewport as the banner", () => {
        expect(
            runRules([askedAgainAfterReject], scenario([["reject", "after-reload", { buttons: [acceptButton()] }]])).map((finding) => finding.state),
        ).toStrictEqual(["found"]);
        expect(runRules([askedAgainAfterReject], scenario([["reject", "after-reload", { buttons: [acceptButton({ isInViewport: false })] }]]))).toStrictEqual(
            [],
        );
    });

    it("does not count a settings button that stays on the page after the choice", () => {
        const settings = { buttons: [button("Cookie-Einstellungen")] };

        expect(runRules([askedAgainAfterReject], scenario([["reject", "after-reload", settings]]))).toStrictEqual([]);
    });

    it("is not tested when the search for a late banner after the reload was skipped and no banner is in the read, never clean", () => {
        const results = runRules([askedAgainAfterReject], scenario([["reject", "after-reload", { isBannerSearchSkipped: true }]]));

        expect(results.map((finding) => [finding.state, finding.values.reason])).toStrictEqual([["not-tested", "banner-wait-skipped"]]);
    });

    it("is clean when the search was made and found no banner", () => {
        expect(runRules([askedAgainAfterReject], scenario([["reject", "after-reload", {}]]))).toStrictEqual([]);
    });

    it("is not tested, not found, when the banner is in a read that was marked: a wait that was cut short cannot say it came back", () => {
        const results = runRules([askedAgainAfterReject], scenario([["reject", "after-reload", { buttons: [acceptButton()], isBannerSearchSkipped: true }]]));

        expect(results.map((finding) => [finding.state, finding.values.reason])).toStrictEqual([["not-tested", "banner-wait-skipped"]]);
    });
});

describe("c13 services against hosts", () => {
    const html = (body: string): string => `<!doctype html><html><body>${body}</body></html>`;
    const withHtml = (page: string) => scenario([["none", "first-load", { html: page, requests: [firstPartyRequest("first-load"), request(VENDOR_HOST)] }]]);

    it("is silent when the name of the host is in the text of the page, however it is spaced or hyphenated", () => {
        expect(runRules([servicesVsHosts], withHtml(html("<p>Wir nutzen Vendor-Example für Statistik.</p>")))).toStrictEqual([]);
        expect(runRules([servicesVsHosts], withHtml(html("<p>Wir nutzen Vendor Example für Statistik.</p>")))).toStrictEqual([]);
    });

    it("does not count a mention inside a script or a tag attribute, and words it as a text search", () => {
        const page = html(`<script>var host = "${VENDOR_HOST}";</script><a href="https://${VENDOR_HOST}/">Link</a>`);

        expect(runRules([servicesVsHosts], withHtml(page)).map((finding) => [finding.state, finding.values])).toStrictEqual([
            ["not-found-by-text-search", { host: VENDOR_HOST, name: "vendor-example" }],
        ]);
    });
});

describe("c14 the GPC signal", () => {
    const withVendor = (...hosts: string[]) => [firstPartyRequest("first-load"), ...hosts.map((host) => request(host))];

    it("reports the banner and the difference in hosts when a host is contacted only without the signal, as an observation with no legal review", () => {
        const capture = scenario([
            ["none", "first-load", { requests: withVendor(VENDOR_HOST, "ads.vendor-example.test") }],
            ["gpc", "first-load", { requests: withVendor(VENDOR_HOST) }],
        ]);
        const [result] = runRules([gpcSignal], capture);

        expect(result?.values).toStrictEqual({
            bannerShown: "true",
            bannerWithoutDe: "ja",
            bannerWithoutEn: "yes",
            onlyWith: 0,
            onlyWithout: 1,
            without: 2,
            withSignal: 1,
        });
        expect(result?.needsLegalReview).toBe(false);
        expect(result?.state).toBe("owner-question");
    });

    it("reports a host that is contacted only with the signal", () => {
        const capture = scenario([["gpc", "first-load", { requests: withVendor(VENDOR_HOST) }]]);

        expect(runRules([gpcSignal], capture).map((result) => [result.state, result.values.onlyWith, result.values.onlyWithout])).toStrictEqual([
            ["owner-question", 1, 0],
        ]);
    });

    it("says nothing when the signal changes nothing and no third party is contacted (0 and 0, the banner shown in both)", () => {
        expect(runRules([gpcSignal], scenario())).toStrictEqual([]);
    });

    it("says nothing when the same hosts are contacted with and without the signal: the hosts before a click belong to another rule", () => {
        const same = scenario([
            ["none", "first-load", { requests: withVendor(VENDOR_HOST) }],
            ["gpc", "first-load", { requests: withVendor(VENDOR_HOST) }],
        ]);

        expect(runRules([gpcSignal], same)).toStrictEqual([]);
        expect(runRules([thirdPartyBeforeClick], same).map((result) => result.state)).toStrictEqual(["found"]);
    });

    it("reports a banner that is shown without the signal and not with it, also when the hosts are the same", () => {
        const [result] = runRules([gpcSignal], scenario([["gpc", "first-load", { bannerCoversViewport: false, buttons: [] }]]));

        expect(result?.state).toBe("owner-question");
        expect(result?.values).toMatchObject({ bannerShown: "false", bannerWithoutDe: "ja", onlyWith: 0, onlyWithout: 0 });
    });

    it("does not read a banner that was late in the load without the signal as a difference: the load with the signal waits no longer than the page's load", () => {
        expect(
            runRules(
                [gpcSignal],
                scenario([
                    ["gpc", "first-load", { bannerCoversViewport: false, buttons: [] }],
                    ["none", "first-load", { isBannerLate: true }],
                ]),
            ),
        ).toStrictEqual([]);
    });

    it("still reports a host that differs when the banner was late, and the banner it shows is left to the other rows", () => {
        const [result] = runRules(
            [gpcSignal],
            scenario([
                ["gpc", "first-load", { bannerCoversViewport: false, buttons: [], requests: withVendor() }],
                ["none", "first-load", { isBannerLate: true, requests: withVendor(VENDOR_HOST) }],
            ]),
        );

        expect(result?.state).toBe("owner-question");
        expect(result?.values).toMatchObject({ onlyWith: 0, onlyWithout: 1 });
    });

    it("leaves the banner alone when the load without the signal was late, and reports it when that load was not late", () => {
        const capture = scenario([
            ["gpc", "first-load", {}],
            ["none", "first-load", { bannerCoversViewport: false, buttons: [], isBannerLate: true }],
        ]);

        expect(runRules([gpcSignal], capture)).toStrictEqual([]);
        expect(
            runRules([gpcSignal], scenario([["none", "first-load", { bannerCoversViewport: false, buttons: [] }]])).map((result) => result.values.bannerShown),
        ).toStrictEqual(["true"]);
    });

    it("does not count a settings button that stays on the page after the choice as a banner", () => {
        const settings = { bannerCoversViewport: false, buttons: [button("Cookie-Einstellungen")] };
        const [result] = runRules([gpcSignal], scenario([["gpc", "first-load", settings]]));

        expect(result?.values.bannerShown).toBe("false");
    });

    it("is not tested when the state with the signal failed, never silent", () => {
        expect(runRules([gpcSignal], withFailedState("gpc", "timeout")).map((result) => result.state)).toStrictEqual(["not-tested"]);
    });
});
