import type { PageOptions } from "@/lib/site-check/reference/page";
import { bannerFrameDocument, page } from "@/lib/site-check/reference/page";
import type { RuleStates } from "@/lib/site-check/reference/run";
import type { Finding, FindingState } from "@/lib/site-check/types";

/**
 * The reference sites and the result that is right for each. `correct` is the base: every other variant changes one
 * behaviour of it. `expect.results` is exact: the rules that report anything, with the states their results have. A rule
 * that reports nothing is absent. A rule that reports values and no verdict (`owner-question`) is listed too.
 *
 * The right result is decided from the rule's own text and the guidance it cites, never copied from what the engine
 * printed. Where the engine says something else, `results` stays the right answer and `disputed.today` is what the engine
 * gives now, asserted exactly, so that the variant goes red the day the engine changes, whichever way.
 */

interface Expectation {
    /** The whole result the engine gives today where it differs from `results`, with why. When the engine is fixed the variant fails and the entry is deleted. */
    disputed?: { note: string; today: RuleStates };
    /** Rule id to the sorted states of its results. */
    results: RuleStates;
    /** Checks on the values of a variant that is about them. */
    assertValues?: (findings: Finding[]) => void;
}

interface Variant {
    /** The start page is served this many milliseconds late, on every load: a slow server or network. */
    delayMs?: number;
    description: string;
    expect: Expectation;
    /** Other documents of the site, by the path after `/<name>/`: a frame's page. */
    files?: Record<string, string>;
    headers?: Record<string, string>;
    html: (origin: string) => string;
    name: string;
    status?: number;
}

const CHALLENGE = `<!doctype html><title>Just a moment...</title><body><p>Checking your browser.</p></body>`;

/**
 * The rule that reports values and no verdict: it appears on every page whose banner and buttons were read. The GPC rule is not
 * here: it speaks only when the signal changes what the page does (`gpc-honoured`).
 */
const VALUES: RuleStates = {
    "consent-button-values": ["owner-question"],
};

/** What a tracker and a tracking cookie before any click are right to produce. */
const TRACKER_BEFORE_CLICK: RuleStates = {
    ...VALUES,
    "consent-services-vs-hosts": ["not-found-by-text-search"],
    "consent-storage-before-click": ["found"],
    "consent-third-party-before-click": ["found"],
};

/** The rules that need a recognised banner, which report "not tested" when there is none. */
const NEEDS_BANNER = [
    "consent-asked-again-after-reject",
    "consent-button-values",
    "consent-choice-changes-nothing",
    "consent-cookie-lifetime",
    "consent-google-consent-after-reject",
    "consent-gpc-signal",
    "consent-legal-links-covered",
    "consent-pre-ticked-toggle",
    "consent-reject-first-layer",
    "consent-reject-label",
    "consent-services-vs-hosts",
    "consent-tcf-consent-after-reject",
    "consent-withdrawal-control",
];

/** A challenge page stops every rule, also the ones that need no banner. */
const CHALLENGE_RULES = [
    ...NEEDS_BANNER,
    "consent-added-without-click",
    "consent-fingerprinting-before-choice",
    "consent-google-consent-mode-before-choice",
    "consent-storage-before-click",
    "consent-tcf-consent-before-choice",
    "consent-third-party-before-click",
];

const notTested = (ids: ReadonlyArray<string>): RuleStates => Object.fromEntries(ids.map((id): [string, FindingState[]] => [id, ["not-tested"]]));

const everyReasonIs =
    (reason: string) =>
    (findings: Finding[]): void => {
        for (const finding of findings.filter(({ state }) => state === "not-tested")) {
            if (finding.values["reason"] !== reason) {
                throw new Error(`${finding.ruleId} is not tested for "${String(finding.values["reason"])}", not "${reason}"`);
            }
        }
    };

/** The reject button is smaller, lighter and lower in contrast than the accept button, and the report carries the numbers. */
const rejectIsWeaker = (findings: Finding[]): void => {
    const values = findings.find(({ ruleId }) => ruleId === "consent-button-values")?.values;
    const number = (key: string): number => Number(values?.[key]);

    if (!(number("rejectContrast") < number("acceptContrast") && number("rejectFontSize") < number("acceptFontSize"))) {
        throw new Error(`reject is not weaker than accept: ${JSON.stringify(values)}`);
    }
};

/** Accept and reject are the same size and the same contrast: the report carries the same numbers for both. */
const rejectIsEqual = (findings: Finding[]): void => {
    const values = findings.find(({ ruleId }) => ruleId === "consent-button-values")?.values;
    const number = (key: string): number => Number(values?.[key]);

    if (!(number("rejectContrast") === number("acceptContrast") && number("rejectFontSize") === number("acceptFontSize"))) {
        throw new Error(`reject is not as strong as accept: ${JSON.stringify(values)}`);
    }
};

/** The page left out the tracker for a visitor who sent the signal: the run with the signal saw no host, the run without it saw one. */
const signalWasHonoured = (findings: Finding[]): void => {
    const values = findings.find(({ ruleId }) => ruleId === "consent-gpc-signal")?.values;

    if (!(Number(values?.["withSignal"]) === 0 && Number(values?.["onlyWithout"]) >= 1)) {
        throw new Error(`the signal changed nothing about the hosts, or removed none: ${JSON.stringify(values)}`);
    }
};

/** The page loads the same host with the signal as without it: nothing differs, so the GPC rule has nothing to report. */
const signalWasIgnored = (findings: Finding[]): void => {
    if (findings.some(({ ruleId }) => ruleId === "consent-gpc-signal")) {
        throw new Error("the GPC rule reports a difference although the page loads the same hosts with and without the signal");
    }
};

/** Every "not tested" row except the frame note is about a banner that was not recognised: a frame's note names a method limit, not a reason. */
const bannerNotRecognisedExceptFrameNote = (findings: Finding[]): void => {
    everyReasonIs("banner-not-recognised")(findings.filter(({ ruleId }) => ruleId !== "consent-frame-not-loaded"));
};

const withPage = (name: string, description: string, options: PageOptions, expectation: Expectation): Variant => {
    return { description, expect: expectation, html: (origin) => page(origin, options), name };
};

const VARIANTS: ReadonlyArray<Variant> = [
    // Group A: the page is right and is called right.
    withPage(
        "correct",
        "Accept and reject side by side, nothing before a click, a tracker only after accept, a link to reopen the banner.",
        {},
        // Expect: equal buttons on the first layer, so the values are equal; nothing before a click, so no finding; a reject that works, so nothing stays after it.
        { results: VALUES, assertValues: rejectIsEqual },
    ),
    withPage(
        "late-banner",
        "The same page; the banner appears a moment after the load, inside the capture's settle time.",
        { bannerDelayMs: 800 },
        { results: VALUES },
    ),
    // Group B: the page breaks one rule.
    withPage(
        "tracker-before-click",
        "A tracker and a tracking cookie are there before any click and stay unless the visitor rejects.",
        { tracker: "unless-rejected" },
        { results: TRACKER_BEFORE_CLICK },
    ),
    withPage(
        "no-reject-on-first-layer",
        "Accept and Settings on the first layer; reject only on a second layer.",
        // Expect: reject is not on the first layer, so the rule says so.
        { rejectOnSecondLayer: true },
        { results: { ...VALUES, "consent-reject-first-layer": ["not-found-by-text-search"] } },
    ),
    withPage(
        "reject-subdued",
        "Reject is small, grey and low contrast next to the accept button.",
        { rejectSubdued: true },
        { results: VALUES, assertValues: rejectIsWeaker },
    ),
    withPage(
        "reject-ignored",
        "The tracker loads in every state, whatever the visitor chose.",
        // Expect: the tracker and its cookie are there before the click and after a reject, so the choice changes nothing.
        { tracker: "always" },
        {
            results: {
                ...VALUES,
                "consent-choice-changes-nothing": ["found"],
                "consent-services-vs-hosts": ["not-found-by-text-search"],
                "consent-storage-before-click": ["found"],
                "consent-third-party-before-click": ["found"],
            },
        },
    ),
    withPage(
        "late-tracker",
        "Nothing on the first load; after a reload without a choice a tracker is added.",
        { tracker: "after-reload-no-choice" },
        { results: { ...VALUES, "consent-added-without-click": ["found"] } },
    ),
    withPage(
        "pre-ticked",
        "A category switch in the banner is on before any click.",
        // Expect: the switch that is on before any click is found.
        { preTicked: true },
        { results: { ...VALUES, "consent-pre-ticked-toggle": ["found"] } },
    ),
    withPage(
        "reject-and-settings-label",
        "One button that offers settings and rejecting at once.",
        { rejectLabel: "Einstellungen oder Ablehnen" },
        {
            // There is no button that only rejects, so there is nothing to compare with the accept button either.
            results: {
                "consent-button-values": ["not-tested"],
                "consent-reject-first-layer": ["not-found-by-text-search"],
                "consent-reject-label": ["found"],
            },
        },
    ),
    withPage(
        "asks-again",
        "The banner comes back on every load, also after a reject.",
        { asksAgain: true },
        { results: { ...VALUES, "consent-asked-again-after-reject": ["found"] } },
    ),
    withPage(
        "identifier-in-consent-cookie",
        "The consent cookie holds a unique identifier and lives for a year.",
        { consentCookieWithId: true },
        { results: { ...VALUES, "consent-cookie-lifetime": ["found"] } },
    ),
    withPage(
        "banner-covers-legal-links",
        "A banner that covers the whole viewport and the links to imprint and privacy policy.",
        { banner: "cover" },
        { results: { ...VALUES, "consent-legal-links-covered": ["found"] } },
    ),
    withPage(
        "no-withdrawal",
        "Nothing on the page reopens the banner.",
        { noWithdrawal: true },
        { results: { ...VALUES, "consent-withdrawal-control": ["not-found-by-text-search"] } },
    ),
    withPage(
        "video-frame",
        "An embedded frame of another site that the capture does not load.",
        { frame: true },
        { results: { ...VALUES, "consent-frame-not-loaded": ["not-tested"] } },
    ),
    // Group C: the page cannot be read, and the check does not call it clean.
    withPage(
        "lookalike",
        "A banner that a reader recognises and no rule of the package matches.",
        { banner: "lookalike" },
        { results: notTested(NEEDS_BANNER), assertValues: everyReasonIs("banner-not-recognised") },
    ),
    withPage(
        "no-banner",
        "No banner at all, but a tracker before any click.",
        { banner: "none", tracker: "always" },
        {
            // The two rules that need only the first load, not a banner, still judge the tracker.
            results: { ...notTested(NEEDS_BANNER), "consent-storage-before-click": ["found"], "consent-third-party-before-click": ["found"] },
        },
    ),
    {
        description: "The page of a bot challenge.",
        expect: {
            results: notTested(CHALLENGE_RULES),
            assertValues: everyReasonIs("challenge-page"),
        },
        headers: { "cf-mitigated": "challenge" },
        html: () => CHALLENGE,
        name: "challenge",
        status: 403,
    },
    withPage(
        "shadow-banner",
        "The banner sits in an open shadow root. Known limit: the consent tool's rules do not look inside it, so it is not recognised and nothing is claimed.",
        // Expect (known limit): banner not recognised, every rule that needs it is not tested; never a clean result.
        { banner: "shadow" },
        { results: notTested(NEEDS_BANNER), assertValues: everyReasonIs("banner-not-recognised") },
    ),
    // Group D: sites whose result was not obvious from the rule text alone.
    withPage(
        "very-late-banner",
        "The banner appears after the capture's wait before the first read: the driver finds it and the first read is taken again.",
        { bannerDelayMs: 6000 },
        { results: VALUES },
    ),
    withPage(
        "slow-banner-pre-ticked",
        "A banner that takes three seconds, inside the wait before the first read, with a category switch that is on: the control for the site below.",
        { bannerDelayMs: 3000, preTicked: true },
        { results: { ...VALUES, "consent-pre-ticked-toggle": ["found"] } },
    ),
    withPage(
        "very-late-banner-pre-ticked",
        "The same late banner with a category switch that is on: it is read, and the switch is found.",
        { bannerDelayMs: 6000, preTicked: true },
        { results: { ...VALUES, "consent-pre-ticked-toggle": ["found"] } },
    ),
    withPage(
        "slow-banner-asks-again",
        "A banner that takes three seconds and comes back after a reject: it is in the read after the reload too.",
        { asksAgain: true, bannerDelayMs: 3000 },
        { results: { ...VALUES, "consent-asked-again-after-reject": ["found"] } },
    ),
    withPage(
        "very-late-banner-asks-again",
        "A banner that takes six seconds and comes back after a reject: it is looked for again after the reload.",
        { asksAgain: true, bannerDelayMs: 6000 },
        { results: { ...VALUES, "consent-asked-again-after-reject": ["found"] } },
    ),
    withPage(
        "slow-tool-banner",
        "A banner that takes eleven seconds, on a page that loads a consent tool's script: the driver waits longer and finds it.",
        { bannerDelayMs: 11_000, toolScript: true },
        { results: VALUES },
    ),
    withPage(
        "slow-banner-no-tool",
        "The same banner without a consent tool's script on the page: no longer wait, the banner is not recognised.",
        { bannerDelayMs: 11_000 },
        { results: notTested(NEEDS_BANNER), assertValues: everyReasonIs("banner-not-recognised") },
    ),
    withPage(
        "buttons-do-nothing",
        "A recognised banner whose buttons do nothing.",
        // Expect: the banner is still there after a reject and a reload.
        { banner: "dead" },
        // The banner is still there after the reject and the reload, which is what the rule observes.
        { results: { ...VALUES, "consent-asked-again-after-reject": ["found"] } },
    ),
    // Group E: banner variants with a known answer, each written from how the fixture is built.
    withPage(
        "banner-after-3s",
        "The banner appears three seconds after the load, inside the capture's wait of four seconds.",
        // Expect: found like a banner that was there at once; the same result as `correct`.
        { bannerDelayMs: 3000 },
        { results: VALUES },
    ),
    {
        description:
            "The banner is a document in a frame of the page. Known limit: the capture refuses frames, so the banner is not recognised and nothing is claimed.",
        // Expect (known limit): frames are refused by design, so every rule that needs the banner is not tested and the refused frame is named; never a clean result.
        expect: { results: { ...notTested(NEEDS_BANNER), "consent-frame-not-loaded": ["not-tested"] }, assertValues: bannerNotRecognisedExceptFrameNote },
        files: { frame: bannerFrameDocument },
        html: (origin) => page(origin, { banner: "none", bannerFrameSrc: `${origin}/iframe-banner/frame` }),
        name: "iframe-banner",
    },
    withPage(
        "closed-shadow-banner",
        "The banner sits in a closed shadow root. Known limit: nothing outside can reach into it, so it is not recognised and nothing is claimed.",
        // Expect (known limit): banner not recognised, every rule that needs it is not tested; never a clean result.
        { banner: "closed-shadow" },
        { results: notTested(NEEDS_BANNER), assertValues: everyReasonIs("banner-not-recognised") },
    ),
    withPage(
        "script-tracker-before-choice",
        "A script of another origin loads before any choice and is left out after a reject.",
        // Expect: the other origin is reported as contacted before the click and is not named in the page's text; no cookie, so no storage finding.
        { tracker: "unless-rejected", trackerAs: "script" },
        { results: { ...VALUES, "consent-services-vs-hosts": ["not-found-by-text-search"], "consent-third-party-before-click": ["found"] } },
    ),
    withPage(
        "script-tracker-after-accept",
        "A script of another origin loads only once the visitor accepts.",
        // Expect: nothing before the click, so no finding; the same result as `correct`.
        { tracker: "on-accept", trackerAs: "script" },
        { results: VALUES },
    ),
    withPage(
        "gpc-honoured",
        "The page leaves out a script of another origin for a visitor who sends the Global Privacy Control signal or rejects, and loads it for anyone else.",
        // Expect: the run with the signal sees no host and the run without it sees one, so the GPC rule reports the difference; the host before the click is still reported; a reject removes it, so the choice changes something.
        { tracker: "unless-gpc", trackerAs: "script" },
        {
            results: {
                ...VALUES,
                "consent-gpc-signal": ["owner-question"],
                "consent-services-vs-hosts": ["not-found-by-text-search"],
                "consent-third-party-before-click": ["found"],
            },
            assertValues: signalWasHonoured,
        },
    ),
    withPage(
        "gpc-ignored",
        "The page loads a script of another origin whatever the visitor sends or chooses.",
        // Expect: the run with the signal sees the same host as the run without it, so the GPC rule says nothing; the choice changes nothing after the reload.
        { tracker: "always", trackerAs: "script" },
        {
            results: {
                ...VALUES,
                "consent-choice-changes-nothing": ["found"],
                "consent-services-vs-hosts": ["not-found-by-text-search"],
                "consent-third-party-before-click": ["found"],
            },
            assertValues: signalWasIgnored,
        },
    ),
    withPage(
        "first-party-cookie-before-click",
        "The page sets a cookie of its own on the first load, and takes it away when the visitor rejects.",
        // Expect: the cookie is reported as stored before any click; no third party is involved and a reject changes it, so nothing else is reported.
        { cookieBeforeClick: true },
        { results: { ...VALUES, "consent-storage-before-click": ["found"] } },
    ),
    withPage("two-banners", "Two banners stacked: a second bar above the first.", { banner: "two" }, { results: VALUES }),
];

export type { Variant };
export { VARIANTS };
