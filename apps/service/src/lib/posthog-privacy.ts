import type { CaptureResult } from "posthog-js";

/** Pages whose address carries a secret (the signature of a shared report, the id of an invitation, the token of a stored free check; `/check` itself is the form and sends): no event leaves from them. */
const SECRET_PATHS = [/^\/shared(\/|$)/i, /^\/invitation(\/|$)/i, /^\/check\/[^/]/i];

/** The property names that hold an address or a path: `$current_url`, `$referrer`, `$pathname`, `$prev_pageview_pathname`, `$initial_*`, and so on. */
const ADDRESS_KEY = /url|path|referrer/i;

/** What posthog-js reads from a link besides the five UTM tags: the click ids of ad networks and mail tools, which mark one person's click, and the words typed into a search engine. */
const CLICK_ID_KEY = /^(?:_kx|bfcid|dclid|epik|fbclid|gad_source|gbraid|gclid|gclsrc|igshid|irclid|li_fat_id|mc_cid|msclkid|oppref|ph_keyword|qclid|rdt_cid|s[cs]cid|ttclid|twclid|wbraid)$/i;
const META_ID_KEY = /^\$(?:fbc|fbp)$/;

/** The same values travel again under these prefixes: the first link of a visit and of a browser. */
const FIRST_LINK_PREFIX = /^\$(?:initial|session_entry)_/;

const UTM_KEY = /^utm_(?:campaign|content|medium|source|term)$/;

/** A UTM tag names a channel or a campaign. Anyone can write a link to the site, so a value of another shape (an e-mail address, a sentence) is left out. */
const UTM_VALUE = /^[\w.-]{1,64}$/;

/** Whether a property may leave: click ids and search words never, a UTM tag only when it looks like a name. */
const isAllowedLinkData = (key: string, value: unknown): boolean => {
    const name = key.replace(FIRST_LINK_PREFIX, "");

    if (CLICK_ID_KEY.test(name) || META_ID_KEY.test(key)) {
        return false;
    }

    return !UTM_KEY.test(name) || (typeof value === "string" && UTM_VALUE.test(value));
};

/** The ids of a site, a client and a run in the paths of the signed-in app; `/sites/new`, `/sites/import` and `/sites/proofs` are pages, not ids. A segment ends at a space or a quote too, so an error's text after a path stays. */
const RECORD_ID = /\/(sites|clients|client)\/(?!(?:import|new|proofs)(?:[/?#\s"'<>)]|$))[^/?#\s"'<>)]+/gi;
const RUN_ID = /\/runs\/[^/?#\s"'<>)]+/gi;
const SHARED_TOKEN = /\/shared\/[^/?#\s"'<>)]+/gi;
const CHECK_TOKEN = /\/check\/[^/?#\s"'<>)]+/gi;

/** A path without the token of a shared report and without the ids of a site, a client and a run. The router matches paths in any case, so this does too. */
const redactPath = (value: string): string => value.replace(SHARED_TOKEN, "/shared/:token").replace(CHECK_TOKEN, "/check/:token").replace(RECORD_ID, "/$1/:id").replace(RUN_ID, "/runs/:id");

/** An address without its query and fragment, which is where a token or an e-mail address would sit; a path of a secret page keeps no token, a path of the app no record id. */
const scrub = (value: string): string => {
    const redacted = redactPath(value);

    try {
        const url = new URL(redacted);

        // The referrer from an Android app is `android-app://<package>/`; an address of such a scheme has the origin "null".
        return `${url.origin === "null" ? `${url.protocol}//${url.host}` : url.origin}${url.pathname}`;
    } catch {
        return redacted;
    }
};

/** An error's text can quote an address (a failed request names its URL, query included) or a bare path, so both get the same cut. */
const scrubText = (text: string): string => redactPath(text.replace(/https?:\/\/[^\s"'<>)]+/g, scrub));

/** The details PostHog adds to each load time: the page's full address, query included, and an id. */
const VITALS_DETAIL = /^\$web_vitals_.+_event$/;

/**
 * Load times are collected for a few seconds, so they can leave after the visitor has moved on: `$pathname` is then the next page and `$current_url` the
 * measured one. This keeps the numbers only and files them under the measured page. False when that page is a secret one.
 */
const keepMeasuredPage = (properties: CaptureResult["properties"]): boolean => {
    for (const key of Object.keys(properties)) {
        if (VITALS_DETAIL.test(key)) {
            delete properties[key];
        }
    }

    try {
        const { pathname } = new URL(String(properties["$current_url"]));

        properties["$pathname"] = pathname;

        return !SECRET_PATHS.some((pattern) => pattern.test(pathname));
    } catch {
        return false;
    }
};

/**
 * `before_send` for posthog-js: drops events from pages whose path is a secret, and cuts query, fragment and shared-report
 * tokens from every address the others carry (the previous page of a visit included). Of a link's own data only the UTM tags stay. Returning null stops the event.
 */
export const redactEvent = (event: CaptureResult | null): CaptureResult | null => {
    if (!event) {
        return null;
    }

    const pathname = event.properties["$pathname"];

    if (typeof pathname === "string" && SECRET_PATHS.some((pattern) => pattern.test(pathname))) {
        return null;
    }

    if (event.event === "$web_vitals" && !keepMeasuredPage(event.properties)) {
        return null;
    }

    // The first address and referrer of a visit travel as `$set_once` on the event as well.
    for (const bag of [event.properties, event.$set, event.$set_once]) {
        if (!bag) {
            continue;
        }

        for (const [key, value] of Object.entries(bag)) {
            if (!isAllowedLinkData(key, value)) {
                delete bag[key];
            } else if (ADDRESS_KEY.test(key) && typeof value === "string") {
                bag[key] = scrub(value);
            }
        }
    }

    const message = event.properties["$exception_message"];

    if (typeof message === "string") {
        event.properties["$exception_message"] = scrubText(message);
    }

    const exceptions: unknown = event.properties["$exception_list"];

    if (Array.isArray(exceptions)) {
        for (const exception of exceptions as { stacktrace?: { frames?: { filename?: unknown }[] }; value?: unknown }[]) {
            if (typeof exception.value === "string") {
                exception.value = scrubText(exception.value);
            }

            // A script inline in the page names the page's own address, query included, as the file of its frames.
            for (const frame of exception.stacktrace?.frames ?? []) {
                if (typeof frame.filename === "string") {
                    frame.filename = scrub(frame.filename);
                }
            }
        }
    }

    return event;
};
