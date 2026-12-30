/**
 * The narrow interface the consent capture uses to look at a cookie banner and to answer it. It knows nothing about a
 * browser provider: a page is anything with the few Playwright methods named below, so the real `Page` fits and a
 * test double would too.
 */

/** The part of a Playwright frame the driver uses. */
interface BannerFrame {
    /** Runs a JavaScript expression in the frame's page world. The driver passes strings only. */
    evaluate: (expression: string) => Promise<unknown>;
}

/** The part of a Playwright page the driver uses. The page is already loaded when the driver is called. */
interface BannerPage {
    /** Makes `window[name]` available in every frame of the page, now and after later navigations. */
    exposeBinding: (name: string, callback: (source: { frame: BannerFrame }, message: unknown) => unknown) => Promise<unknown>;
    frames: () => BannerFrame[];
    mainFrame: () => BannerFrame;
}

/**
 * Why a check could not run, as opposed to a banner that is not there.
 * `script-blocked`: the detection script could not be put into the page's main frame, or the frame went away while it was
 * tried. A strict content security policy does not cause it: the script is run through the browser's debugger.
 * `unavailable`: the driver could not set itself up on this page (its files are missing, the page is closed, or the page
 * already has a binding of the same name).
 */
type BannerCheckFailure = "script-blocked" | "unavailable";

interface BannerDetection {
    /** Set when the check could not run at all: `recognised: false` then means "not tested", not "no banner". */
    reason?: BannerCheckFailure | undefined;
    /** True when a maintained rule matched the banner's markup, whether or not it is on screen. */
    recognised: boolean;
    /** The name of the rule that matched, as the rule library calls it. Never a guess. */
    tool?: string | undefined;
    /** True when the matching rule found the banner visible. */
    visible: boolean;
}

/**
 * Why a banner could not be answered.
 * `not-recognised`: no rule matched. `not-visible`: a rule matched, but its banner is not shown. `rule-failed`: the rule
 * found the banner and could not click its way through. `timeout`: the answer did not finish inside the time limit. The
 * rule may still be running in the page then, so the page should be discarded rather than used for another answer.
 */
type BannerActionFailure = "not-recognised" | "not-visible" | "rule-failed" | "timeout" | BannerCheckFailure;

interface BannerAction {
    /**
     * The number of click steps the rule ran, as the rule library counts them in one frame. It can be above or below the
     * clicks that happened and the clicks a visitor needs: a step whose target never appeared still counts, a step on
     * several elements counts once, a retried click is not counted again, and a rule may skip a layer a visitor would
     * open. The library's counter is cumulative in the document, so it is returned only for the first order sent to a
     * page; after an earlier order, even a failed or timed-out one, it is absent. Absent too when the rule reported none.
     */
    clicks?: number | undefined;
    /** True when the rule reports that it completed. For a reject, the rule may dismiss the banner when it has no reject. */
    done: boolean;
    reason?: BannerActionFailure | undefined;
}

interface BannerDriver {
    /** Answers with the banner's accept choice. */
    accept: (page: BannerPage) => Promise<BannerAction>;
    /** Looks for a banner and changes nothing on the page. */
    detect: (page: BannerPage) => Promise<BannerDetection>;
    /** Answers with the banner's reject choice. */
    reject: (page: BannerPage) => Promise<BannerAction>;
}

export type { BannerAction, BannerActionFailure, BannerCheckFailure, BannerDetection, BannerDriver, BannerFrame, BannerPage };
