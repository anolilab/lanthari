import type { A11yPage, AccessibilityScan } from "@/lib/site-check/a11y/types";
import { urlKey } from "@/lib/site-check/scan/scan";

/**
 * What the accessibility information rules (A01) share: the scanned page that holds the information, and whether every
 * condition is met. The conditions are the ones BFSG Anlage 3 Nr. 1 d) and § 14 Abs. 1 Nr. 2 point to, read off the
 * facts in the scan: an authority is named, the page is linked from the selected pages, and it passes axe itself.
 */

/**
 * The page of the run that holds the information, or undefined when it was not among the scanned or selected pages. A page of a batch
 * (`rotation`) is never it: the facts about the information are the sample's, which a batch joined to the scan does not change.
 */
const informationPage = (scan: AccessibilityScan): A11yPage | undefined => {
    const { url } = scan.information;
    const key = url === undefined ? undefined : (urlKey(url) ?? url);

    return key === undefined ? undefined : scan.pages.find((page) => page.role !== "rotation" && (urlKey(page.url) ?? page.url) === key);
};

/** The authority is named, every read selected page links to the information, and axe found no baseline error on it. */
const isComplete = (scan: AccessibilityScan): boolean => {
    const { authorityNamed, kind, linkable, linkedFrom } = scan.information;
    const page = informationPage(scan);

    return (
        kind !== "none" &&
        authorityNamed === true &&
        linkable > 0 &&
        linkedFrom === linkable &&
        page?.state === "scanned" &&
        page.baseline.violations.length === 0
    );
};

export { informationPage, isComplete };
