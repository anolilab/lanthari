import type { CDPSession } from "playwright-core";

import type { BrowserMixedContent, MixedContentKind } from "@/lib/site-check/http-types";
import { urlKey } from "@/lib/site-check/scan/scan";
import type { ConsentCapture } from "@/lib/site-check/snapshot";

/**
 * What the browser reports about an HTTPS page that loads something over HTTP: the `Audits` domain of the protocol, which lists a
 * mixed-content issue for each request the browser blocked and each one it upgraded to HTTPS. The request log cannot tell: an
 * image Chrome upgrades is requested as HTTPS, a frame it blocks is never requested, and a blocked script appears only as a failed
 * request. The issue always names the address the page asked for. Only the kinds a rule judges are kept, each address once, at most
 * `MAX_ITEMS` of them.
 */

const MAX_ITEMS = 50;
const MAX_URL_LENGTH = 500;

/** The resource types of a mixed-content issue (`MixedContentResourceType` of the protocol) that the rules judge, and the kind each one is. */
const KINDS: Readonly<Record<string, MixedContentKind>> = {
    Audio: "audio",
    Frame: "iframe",
    Image: "img",
    PluginData: "object",
    PluginResource: "object",
    Script: "script",
    Stylesheet: "stylesheet",
    Video: "video",
};

interface MixedContentIssue {
    issue: {
        code: string;
        details?: { mixedContentIssueDetails?: { insecureURL?: string; mainResourceURL?: string; resolutionStatus?: string; resourceType?: string } };
    };
}

interface MixedContentItem {
    /** The browser blocked it (a script, a frame, a stylesheet, or an image from an `srcset`), as against upgrading it to HTTPS. */
    isBlocked: boolean;
    kind: MixedContentKind;
    url: string;
}

/** The item an issue is about, or undefined for an issue that is no mixed content, is not on an HTTPS page or is of a kind no rule judges. */
const itemOf = ({ issue }: MixedContentIssue): MixedContentItem | undefined => {
    const details = issue.code === "MixedContentIssue" ? issue.details?.mixedContentIssueDetails : undefined;
    const kind = details?.resourceType === undefined ? undefined : KINDS[details.resourceType];

    if (
        kind === undefined ||
        details?.insecureURL === undefined ||
        !details.insecureURL.startsWith("http:") ||
        details.mainResourceURL?.startsWith("https:") !== true
    ) {
        return undefined;
    }

    return { isBlocked: details.resolutionStatus === "MixedContentBlocked", kind, url: details.insecureURL.slice(0, MAX_URL_LENGTH) };
};

/**
 * Starts listening for mixed-content issues on a page's protocol session. A browser that does not offer the `Audits` domain gives
 * no issues, which is the same as a page without any: the capture does not fail for it.
 */
const watchMixedContent = async (session: Pick<CDPSession, "on" | "send">): Promise<{ items: () => MixedContentItem[] }> => {
    const items = new Map<string, MixedContentItem>();

    session.on("Audits.issueAdded", (event: MixedContentIssue) => {
        const item = itemOf(event);

        if (item !== undefined && items.size < MAX_ITEMS && !items.has(item.url)) {
            items.set(item.url, item);
        }
    });

    try {
        await session.send("Audits.enable");
    } catch {
        // The browser has no Audits domain: the page's mixed content is then read from its markup alone.
    }

    // eslint-disable-next-line unicorn/prefer-iterator-to-array -- the lib target has no Iterator#toArray
    return { items: () => [...items.values()] };
};

/**
 * What the browser saw load over HTTP on the start page: from the first load without a click, when that state was captured and its page
 * is the one the page loader read (`startUrl`, its `finalUrl`). Undefined otherwise, and when the browser saw nothing.
 */
const browserMixedContentOf = (capture: ConsentCapture, startUrl: string | undefined): BrowserMixedContent | undefined => {
    const { none } = capture.states;
    const first = none.status === "captured" ? none.snapshots.find((snapshot) => snapshot.phase === "first-load") : undefined;

    if (startUrl === undefined || first?.mixedContent === undefined || first.mixedContent.length === 0 || urlKey(first.url) !== urlKey(startUrl)) {
        return undefined;
    }

    return { items: first.mixedContent, page: startUrl };
};

export type { MixedContentItem };
export { browserMixedContentOf, itemOf, watchMixedContent };
