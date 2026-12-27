import type { BrowserPageText } from "@/lib/site-check/http-types";
import { urlKey } from "@/lib/site-check/scan/scan";
import type { ConsentCapture } from "@/lib/site-check/snapshot";

/**
 * How much text a visitor can read on the start page, from the browser's first load without a click: the length of the rendered text, never the text. The rule that asks whether the text a
 * crawler gets in the HTML is missing reads it. Without a usable capture the result says why, so the rule reports "not tested" and never stays silent.
 */

/**
 * The text length of the start page, when the first load without a click was captured and its page is the one the page loader read (`startUrl`, its `finalUrl`). A state that was not captured gives
 * its own reason; a capture of another page, or a snapshot without the length, gives `page-not-read`.
 */
const browserTextOf = (capture: ConsentCapture, startUrl: string | undefined): BrowserPageText => {
    const { none } = capture.states;

    if (none.status === "not-tested") {
        return { reason: none.reason };
    }

    const first = none.snapshots.find((snapshot) => snapshot.phase === "first-load");

    if (startUrl === undefined || first?.textLength === undefined || urlKey(first.url) !== urlKey(startUrl)) {
        return { reason: "page-not-read" };
    }

    // A bot challenge is not the site: what it shows says nothing about the start page.
    return first.challengePage ? { reason: "challenge-page" } : { page: startUrl, textLength: first.textLength };
};

export { browserTextOf };
