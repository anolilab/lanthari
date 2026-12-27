import type { A11yPage, AccessibilityScan } from "@/lib/site-check/a11y/types";
import { urlKey } from "@/lib/site-check/scan/scan";

/**
 * The scan of the sample with the pages of the batches of the same run joined to it, so the rules judge all pages together. The sample's
 * scan keeps its facts about the accessibility information, its axe version and its rules: a batch has none of its own (`kind: "none"`), so it
 * can never make a finding about the information page. A page of a batch comes after the sample's, in the order given; a page whose
 * address the scan already has (the sample's or an earlier batch page's) is left out, the first one wins. A scan that did not run holds no
 * sample to join to and stays as it is: batches are never judged alone.
 */
const withBatchPages = (scan: AccessibilityScan, batch: ReadonlyArray<A11yPage>): AccessibilityScan => {
    if (scan.notRun !== undefined) {
        return scan;
    }

    const seen = new Set(scan.pages.map((page) => urlKey(page.url) ?? page.url));
    const added = batch.filter((page) => {
        const key = urlKey(page.url) ?? page.url;

        if (seen.has(key)) {
            return false;
        }

        seen.add(key);

        return true;
    });

    return added.length === 0 ? scan : { ...scan, pages: [...scan.pages, ...added] };
};

export { withBatchPages };
