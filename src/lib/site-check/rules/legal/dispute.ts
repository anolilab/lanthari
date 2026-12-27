import type { LegalInput } from "@/lib/site-check/legal/input";
import type { DisputeNotice } from "@/lib/site-check/legal/keywords";
import { disputeNotice, hasOdrMention } from "@/lib/site-check/legal/keywords";
import { found, notRun, searchPages, startGap } from "@/lib/site-check/rules/legal/shared";
import { isHtml, parsedBody } from "@/lib/site-check/scan/html";
import { startPage } from "@/lib/site-check/scan/scan";
import type { RuleResult } from "@/lib/site-check/types";

/**
 * The notice about consumer arbitration (VSBG § 36) and the link to the closed EU platform. Both are looked for in the
 * start page and the legal pages the scan read. A notice may sit in the imprint, the terms or the footer, so the search
 * covers all of them, and a page that could not be read keeps the answer open.
 */

const ALL_KINDS = ["imprint", "privacy", "terms", "withdrawal", "shipping", "accessibility"] as const;

interface Found {
    notice: DisputeNotice;
    url: string;
}

interface Dispute {
    /** The strongest notice found: a willing or not willing one before an unclear one. */
    best: Found | undefined;
    /** Why part of the search could not be made; empty when every page was read. */
    gaps: RuleResult[];
    /** True when at least one page was read. */
    hasPages: boolean;
}

const RANK = { none: 0, "not-willing": 2, unclear: 1, willing: 2 } as const;

/** The pages the search covers: the start page when it was read completely, and the legal pages. */
const readPages = (input: LegalInput): { gaps: RuleResult[]; pages: { parsed: ReturnType<typeof parsedBody>; text: string; url: string }[] } => {
    const searched = searchPages(input, ALL_KINDS);
    const start = startPage(input.http);
    const hasStart = start?.status === 200 && isHtml(start) && start.truncated !== true;

    return {
        gaps: searched.gaps,
        pages: [
            ...(hasStart ? [{ parsed: parsedBody(start), text: parsedBody(start).text, url: start.finalUrl }] : []),
            ...searched.pages.map((page) => {
                return { parsed: page.parsed, text: page.text, url: page.url };
            }),
        ],
    };
};

const disputeOf = (input: LegalInput): Dispute | RuleResult => {
    const gap = startGap(input.http);

    if (gap) {
        return gap;
    }

    const { gaps, pages } = readPages(input);
    const notices = pages.map((page): Found => {
        return { notice: disputeNotice(page.text), url: page.url };
    });
    let best: Found | undefined;

    for (const entry of notices) {
        if (RANK[entry.notice.kind] > RANK[best?.notice.kind ?? "none"]) {
            best = entry;
        }
    }

    return { best, gaps, hasPages: pages.length > 0 };
};

/** Runs a check on what the search found. A search that read nothing, or missed a page, does not claim an absence. */
const onDispute = (input: LegalInput, check: (dispute: Found | undefined) => RuleResult | undefined, isAbsenceClaimed: boolean): RuleResult[] => {
    const dispute = disputeOf(input);

    if ("state" in dispute) {
        return [dispute];
    }

    if (isAbsenceClaimed && !dispute.best && dispute.gaps.length > 0) {
        return dispute.gaps.slice(0, 1);
    }

    if (isAbsenceClaimed && !dispute.best && !dispute.hasPages) {
        return [notRun("not-tested", "no-legal-page")];
    }

    const result = check(dispute.best);

    return result ? [result] : [];
};

/** A link to the closed EU platform on any page that was read. */
const odrLinks = (input: LegalInput): RuleResult[] => {
    const gap = startGap(input.http);

    if (gap) {
        return [gap];
    }

    const { gaps, pages } = readPages(input);
    const hit = pages.find((page) => hasOdrMention(page.text, page.parsed));

    if (hit) {
        return [found({ url: hit.url })];
    }

    return gaps.slice(0, 1);
};

export { odrLinks, onDispute };
