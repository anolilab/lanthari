import type { A11yShot, AccessibilityScan } from "@/lib/site-check/a11y/types";
import { MAX_SHOT_BYTES, MAX_SHOTS_PER_SCAN, passesOf, placeSelector } from "@/lib/site-check/a11y/types";

/**
 * The pictures of a scan, taken out of it before its ticket is sealed (a ticket never carries one, see `ticket.ts`) so the check can answer
 * with them next to its report. A picture is named by the page and the selector of the element it shows: the service finds the finding's
 * places by the same two values. The list is cut to what a run may keep, so a scan that holds more cannot send more.
 */

/** One picture with the place it shows. */
interface A11yShotRef extends A11yShot {
    /** The address of the page, as `url` of the scanned page. */
    page: string;
    /** The element's selector as the report's place writes it (`placeSelector`, as in `rules/a11y/shared.ts`): the service finds the place by it. */
    selector: string;
}

/** Whether the picture is a JPEG of at most the largest size and weight. */
const isUsable = (shot: A11yShot): boolean => shot.mime === "image/jpeg" && Math.floor((shot.base64.length * 3) / 4) <= MAX_SHOT_BYTES;

/** The pictures of the scan's violations, each element once, in page and rule order, at most `MAX_SHOTS_PER_SCAN`. */
const collectShots = (scan: AccessibilityScan): A11yShotRef[] => {
    const seen = new Set<string>();
    const refs: A11yShotRef[] = [];

    for (const page of scan.pages) {
        for (const pass of page.state === "scanned" ? passesOf(page) : []) {
            for (const rule of pass.violations) {
                const [node] = rule.nodes;
                const selector = node === undefined ? "" : placeSelector(node);
                const key = `${page.url}\n${selector}`;

                if (node?.shot === undefined || !isUsable(node.shot) || seen.has(key) || refs.length >= MAX_SHOTS_PER_SCAN) {
                    continue;
                }

                seen.add(key);
                refs.push({ ...node.shot, page: page.url, selector });
            }
        }
    }

    return refs;
};

export type { A11yShotRef };
export { collectShots };
