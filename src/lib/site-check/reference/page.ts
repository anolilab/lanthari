/**
 * One page builder for every reference site. `correct` is the base; each other variant changes exactly one behaviour of
 * it, so a failing assertion points at one cause. The banner uses markup that a rule of the consent-tool package
 * recognises (`#decline` and `#accept-all` inside `.cookie-bar-frame`); the package is never copied or patched.
 * Every host is invented or this machine; no real site is reached.
 */

type Tracker = "after-reload-no-choice" | "always" | "on-accept" | "unless-gpc" | "unless-rejected";

type BannerKind = "closed-shadow" | "cover" | "dead" | "lookalike" | "none" | "normal" | "shadow" | "two";

interface PageOptions {
    /** The banner comes back on every load, whatever was chosen. */
    asksAgain?: boolean;
    banner?: BannerKind;
    /** The banner is a document in a frame of the page, at this address, and not in the page itself. */
    bannerFrameSrc?: string;
    /** The banner is added this many milliseconds after the load. */
    bannerDelayMs?: number;
    /** The consent cookie holds an identifier-shaped value and lives for a year. */
    consentCookieWithId?: boolean;
    /** A first-party cookie is set on every load until the visitor rejects, with no third party involved. */
    cookieBeforeClick?: boolean;
    /** An embedded frame of another site. */
    frame?: boolean;
    /** No control reopens the banner. */
    noWithdrawal?: boolean;
    preTicked?: boolean;
    /** The reject button's label, when it is not "Ablehnen". */
    rejectLabel?: string;
    /** Reject is small, grey and low contrast. */
    rejectSubdued?: boolean;
    /** Reject is only in the DOM, on a second layer, not on the first. */
    rejectOnSecondLayer?: boolean;
    /** The page loads a script whose address names a consent tool (it holds no code: the banner is the page's own). */
    toolScript?: boolean;
    tracker?: Tracker;
    /** What the tracker is: an image that also sets a cookie (the default), or a script from the other origin that sets none. */
    trackerAs?: "pixel" | "script";
}

/** Another site than the page, on this machine: a name under `.localhost` resolves to the loopback address in the browser. It has three labels so that the services rule can take a name from it. */
const THIRD_PARTY_HOST = "cdn.tracker-example.localhost";

const SETS = (name: string, value: string, extra = ""): string => `document.cookie='${name}=${value};path=/${extra}'`;

const EQUAL = "background:#fff;color:#000;font-size:16px;font-weight:700;padding:10px 20px;border:1px solid #000";
const SUBDUED = "background:#ddd;color:#999;font-size:11px;padding:2px 6px;border:0";

const trackerScript = (tracker: Tracker): string => {
    switch (tracker) {
        case "always": {
            return "track();";
        }
        case "unless-gpc": {
            return `if(!navigator.globalPrivacyControl&&state!=="decline")track();`;
        }
        case "unless-rejected": {
            return `if(state!=="decline")track();`;
        }
        case "after-reload-no-choice": {
            return `if(!state&&performance.getEntriesByType("navigation")[0].type==="reload")track();`;
        }
        default: {
            return "";
        }
    }
};

const bannerMarkup = (options: PageOptions): string => {
    // `cmplz_*` is a name the engine knows as a consent tool's own cookie; `CookieConsent` too, which is where an identifier goes.
    const identifier = options.consentCookieWithId === true ? `;${SETS("CookieConsent", "3f2c9a4e-7b1d-4c58-9a0e-5d6f1b2c8e47", ";max-age=31536000")}` : "";
    // A reject that works also takes the tracking cookie away; one that is ignored (`always`) leaves it.
    const stopsTracker = (value: string): string =>
        value === "decline"
            ? `${options.tracker === "unless-rejected" ? `;${SETS("_trk", "", ";max-age=0")}` : ""}${options.cookieBeforeClick === true ? `;${SETS("visit", "", ";max-age=0")}` : ""}`
            : "";
    const set = (value: string): string =>
        `${SETS("cookies-state", value)};${SETS("cmplz_consent_status", value === "accept" ? "allow" : "deny")}${identifier}${stopsTracker(value)}`;
    const close = options.asksAgain === true ? "" : ";document.getElementById('cookie-bar').remove()";
    const reject = options.rejectSubdued === true ? SUBDUED : EQUAL;
    const rejectText = options.rejectLabel ?? "Ablehnen";
    const accept = `<button id="accept-all" style="${EQUAL}" onclick="${set("accept")}${close};window.__accepted()">Alle akzeptieren</button>`;
    const decline = `<button id="decline" style="${reject}${options.rejectOnSecondLayer === true ? ";display:none" : ""}" onclick="${set("decline")}${close}">${rejectText}</button>`;
    const toggle = options.preTicked === true ? `<label><input type="checkbox" checked> Statistik</label>` : "";
    const settings = options.rejectOnSecondLayer === true ? `<button id="settings" style="${EQUAL}">Einstellungen</button>` : "";
    const links = `<a href="/impressum" style="color:#fff">Impressum</a> <a href="/datenschutz" style="color:#fff">Datenschutz</a>`;
    const position = options.banner === "cover" ? "position:fixed;inset:0;z-index:2000" : "position:fixed;bottom:0;left:0;right:0;z-index:50";

    return `<div id="cookie-bar"><div class="cookie-bar-frame" style="${position};background:#222;color:#fff;padding:16px">
<p>Wir verwenden Cookies.</p>${toggle}${decline}${accept}${settings}${options.banner === "cover" ? "" : links}</div></div>`;
};

const lookalike = `<div id="notice-7f3a91"><p>Wir verwenden Cookies.</p><button>Alle ablehnen</button><button>Alle akzeptieren</button></div>`;

/** The banner markup of a rule of the package, with no handler on its buttons. */
const bareBar = `<div class="cookie-bar-frame" style="position:fixed;bottom:0;left:0;right:0;background:#222;color:#fff;padding:16px"><p>Wir verwenden Cookies.</p><button id="decline">Ablehnen</button><button id="accept-all">Alle akzeptieren</button></div>`;

const shadowBanner = (mode: "closed" | "open"): string =>
    `<div id="host"></div><script>var root=document.getElementById("host").attachShadow({mode:"${mode}"});root.innerHTML=${JSON.stringify(bareBar)}</script>`;

/** The document a banner frame serves: the banner markup of a rule of the package, alone on its page. */
const bannerFrameDocument = `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Banner</title></head><body>${bareBar}</body></html>`;

const deadBanner = `<div id="cookie-bar">${bareBar}</div>`;

const bannerOf = (options: PageOptions): string => {
    switch (options.banner ?? "normal") {
        case "dead": {
            return deadBanner;
        }
        case "lookalike": {
            return lookalike;
        }
        case "none": {
            return "";
        }
        case "closed-shadow": {
            return shadowBanner("closed");
        }
        case "shadow": {
            return shadowBanner("open");
        }
        case "two": {
            return `${bannerMarkup(options)}<div id="second-bar" style="position:fixed;bottom:120px;left:0;right:0;background:#eee;padding:8px">Diese Seite nutzt Cookies. <button>OK</button></div>`;
        }
        default: {
            return bannerMarkup(options);
        }
    }
};

const page = (origin: string, options: PageOptions = {}): string => {
    const third = origin.replace("127.0.0.1", THIRD_PARTY_HOST);
    const banner = options.banner ?? "normal";
    const hasBanner = banner === "normal" || banner === "cover" || banner === "two";
    const tracker = options.tracker ?? "on-accept";
    const startsOnAccept = tracker === "on-accept";
    const header = `<header><a href="/impressum">Impressum</a> | <a href="/datenschutz">Datenschutz</a></header>`;
    const footer =
        options.noWithdrawal === true
            ? ""
            : `<footer><a href="#" onclick="document.cookie='cookies-state=;path=/;max-age=0';document.cookie='cmplz_consent_status=;path=/;max-age=0';location.reload();return false">Cookie-Einstellungen</a></footer>`;
    const frame = options.frame === true ? `<iframe src="${third}/video" title="Video" width="300" height="150"></iframe>` : "";
    const bannerFrame =
        options.bannerFrameSrc === undefined
            ? ""
            : `<iframe src="${options.bannerFrameSrc}" title="Cookies" style="position:fixed;bottom:0;left:0;right:0;width:100%;height:160px;border:0"></iframe>`;
    const markup = bannerOf(options);
    const delayed =
        options.bannerDelayMs === undefined
            ? markup
            : `<div id="slot"></div><script>setTimeout(function(){if(${options.asksAgain === true ? "true" : "!/cmplz_consent_status=/.test(document.cookie)"})document.getElementById("slot").innerHTML=${JSON.stringify(markup)}},${String(options.bannerDelayMs)})</script>`;
    // The state of the visitor's choice, the one place that starts the tracker, and the removal of a banner already answered.
    const script = `<script>(function(){var m=document.cookie.match(/cmplz_consent_status=(\\w+)/);var state=m?(m[1]==="allow"?"accept":"decline"):"";
function track(){${
        options.trackerAs === "script"
            ? `var s=document.createElement("script");s.src="${third}/tracker.js";document.head.appendChild(s)`
            : `new Image().src="${third}/pixel.gif";document.cookie="_trk=GA1.2.1234567890.1700000000;path=/;max-age=31536000"`
    }}
${options.cookieBeforeClick === true ? `if(state!=="decline")document.cookie="visit=1;path=/";` : ""}
window.__accepted=function(){${startsOnAccept ? "track()" : ""}};
${startsOnAccept ? `if(state==="accept")track();` : ""}
${trackerScript(tracker)}
${hasBanner && options.asksAgain !== true && options.bannerDelayMs === undefined ? `if(state){var bar=document.getElementById("cookie-bar");if(bar)bar.remove()}` : ""}
})()</script>`;

    return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Start</title>${options.toolScript === true ? `<script src="cmp/cookiebot.js"></script>` : ""}</head><body style="margin:0">${header}<main><h1>Start</h1><p>Die Seite selbst.</p>${frame}${bannerFrame}</main>${footer}${delayed}${script}</body></html>`;
};

export type { BannerKind, PageOptions, Tracker };
export { bannerFrameDocument, page };
