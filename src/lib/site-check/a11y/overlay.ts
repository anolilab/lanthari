import type { OverlayFact } from "@/lib/site-check/a11y/types";
import type { HttpScan, NotRunReason } from "@/lib/site-check/http-types";
import { vendorOnPage } from "@/lib/site-check/rules/legal/page-hosts";
import { startGap } from "@/lib/site-check/rules/legal/shared";
import { isHtml } from "@/lib/site-check/scan/html";
import { isReadPage, startPage } from "@/lib/site-check/scan/scan";
import type { VendorEntry } from "@/lib/site-check/vendors/registry";
import { matchHost } from "@/lib/site-check/vendors/registry";

/**
 * The accessibility overlay widgets the site loads, recognised by the host of the vendor's script: in the addresses a page loads (scripts, frames), in
 * an inline script that loads it from an address in a string (the install snippets of the vendors do, `page-hosts.ts` with `strictInline`), and in the
 * third-party hosts the browser saw on the start page before any click. A mention of a vendor in the text of a page, a link to its site and a data block
 * (`application/json`, `application/ld+json`, an import map, a template) do not count. A script that a consent tool holds back and marks with its data
 * attribute (`data-cookieconsent` and the like, `page-hosts.ts`) does count: the site uses the widget, so reporting it is honest, although the view before a click
 * does not show it and the text says so. A `type="text/plain"` script without such a mark is not counted.
 *
 * What is not seen is not absent: a widget that is loaded only after a consent choice is not seen unless a consent tool marks the script it holds back (moved
 * behind `type="text/plain"` without a mark it can no longer be seen), and neither is one a script adds under an address that is built in pieces or
 * writes in a variable first (a known false negative, with `jQuery.getScript` reached only when the address is written in the call). When no widget
 * was found, the result says so with a `gap` if the start page was not read or the browser did not capture the start page before any click, because the
 * widget may be there.
 *
 * Which vendors: a vendor is listed when two things hold. Its own documentation (or the plugin it publishes) names the host, read on the day in the
 * entry, and the vendor's product is in the list of overlay products of the Overlay Fact Sheet (https://overlayfactsheet.com/en/, read on 2026-12-21),
 * which is signed by accessibility practitioners and is no authority. Left out: products of that list whose documentation shows no host without an
 * account or that this service's comparison pages cover, and `wsmcdn.audioeye.com` (AudioEye's own pages name only `wsv3cdn.audioeye-services.com`; the
 * older host stands on a plugin page that does not say whose it is). Add a vendor with the page that names its host.
 */

const READ_ON = "2026-12-21";

const OVERLAY_VENDORS: ReadonlyArray<VendorEntry> = [
    {
        confidence: "confirmed",
        hosts: ["acsbapp.com"],
        role: "other",
        source: { readOn: READ_ON, url: "https://plugins.svn.wordpress.org/accessibe/trunk/class.accessibeforwp.php" },
        vendor: "accessiBe",
    },
    {
        confidence: "confirmed",
        hosts: ["cdn.userway.org"],
        role: "other",
        source: { readOn: READ_ON, url: "https://help.userway.org/en/articles/15073139-userway-widget-advanced-script-attributes-guide" },
        vendor: "UserWay",
    },
    {
        confidence: "confirmed",
        hosts: ["wsv3cdn.audioeye-services.com"],
        role: "other",
        source: { readOn: READ_ON, url: "https://help.audioeye.com/install-audioeye-on-a-wordpress-site" },
        vendor: "AudioEye",
    },
    {
        confidence: "confirmed",
        hosts: ["cdn.equalweb.com", "access.equalweb.com"],
        role: "other",
        source: { readOn: READ_ON, url: "https://wordpress.org/plugins/equalweb/" },
        vendor: "EqualWeb",
    },
    {
        confidence: "confirmed",
        hosts: ["cdn.reciteme.com"],
        role: "other",
        source: { readOn: READ_ON, url: "https://setup.reciteme.com/" },
        vendor: "Recite Me",
    },
];

/**
 * The overlay widgets of the pages the scan read (answered 200 with HTML) and of the hosts the browser saw, one per vendor, the page of the first
 * sighting, and why nothing can be said when the start page was not read (`gap`: the reason and the address).
 */
interface OverlaysSeen {
    gap?: { reason: string; url: string } | undefined;
    overlays: OverlayFact[];
}

/** `hosts` are the third-party hosts the browser saw before any click, missing when it did not capture that state (`hostsReason`: why not). */
const overlaysOf = (http: HttpScan, hosts: ReadonlyArray<string> | undefined, hostsReason?: NotRunReason): OverlaysSeen => {
    const seen = new Map<string, string>();

    for (const page of http.pages) {
        const vendor =
            isReadPage(page) && page.status === 200 && isHtml(page) ? vendorOnPage(page, OVERLAY_VENDORS, { strictInline: true })?.vendor : undefined;

        if (vendor !== undefined && !seen.has(vendor)) {
            seen.set(vendor, page.finalUrl);
        }
    }

    const landed = startPage(http)?.finalUrl ?? http.origin;

    for (const host of hosts ?? []) {
        const vendor = matchHost(OVERLAY_VENDORS, host)?.vendor;

        if (vendor !== undefined && !seen.has(vendor)) {
            seen.set(vendor, landed);
        }
    }

    const overlays = [...seen].map(([vendor, url]) => {
        return { url, vendor };
    });
    if (overlays.length > 0) {
        return { overlays };
    }

    const missed = startGap(http);

    if (missed !== undefined) {
        return { gap: { reason: String(missed.values.reason ?? "start-page"), url: String(missed.values.url ?? "") }, overlays };
    }

    return hosts === undefined ? { gap: { reason: hostsReason ?? "browser-unavailable", url: landed }, overlays } : { overlays };
};

export type { OverlaysSeen };
export { OVERLAY_VENDORS, overlaysOf };
