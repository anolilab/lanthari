/**
 * Tells a bot-challenge page from the site. Such a page says nothing about the site behind it: no banner, none of its
 * scripts, so every rule would read an empty site as a clean one. The capture reports the state as not tested instead.
 * The signals are the challenge header some networks send, a marker element in the page, and a title those pages share
 * on a short page. A site whose own page happens to look like this is reported as not tested, never as clean.
 */

interface ChallengeFacts {
    /** True when the page holds an element that only a challenge page has. */
    hasMarker: boolean;
    /** Response headers with lower-case names. */
    headers: Readonly<Record<string, string>>;
    status: number;
    /** The length of the text the page shows. */
    textLength: number;
    title: string;
}

const TITLE = /^\s*(?:attention required|bot verification|checking your browser|just a moment|one moment, please|verifying you are human)/i;
/** A real page has more to say than a challenge does; a title match on a long page is the site's own. */
const SHORT_PAGE = 1500;

const isChallengePage = (facts: ChallengeFacts): boolean => {
    if (facts.headers["cf-mitigated"]?.toLowerCase().includes("challenge")) {
        return true;
    }

    if (facts.hasMarker) {
        return true;
    }

    return TITLE.test(facts.title) && (facts.status >= 400 || facts.textLength < SHORT_PAGE);
};

export type { ChallengeFacts };
export { isChallengePage };
