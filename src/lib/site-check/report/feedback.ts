import { truncateQuote } from "@/lib/site-check/message";

/**
 * Where a visitor can report a consent banner the check did not recognise: the address the site publishes for
 * contact. The report only links to it; nothing is sent from the page.
 */
// eslint-disable-next-line no-secrets/no-secrets -- a published contact address with a subject line, not a secret
const FEEDBACK_MAIL_URL = "mailto:hello@anolilab.com?subject=Website%20check%3A%20banner%20not%20recognised";

interface FeedbackInput {
    /** The consent tool the scan thought it saw, if the scan carried a hint. */
    consentTool?: string | undefined;
    rulesVersion: number;
    scannedOn: string;
    /** The checked host. */
    site: string;
}

/**
 * The text a visitor copies into an email. It names the rules version, the scan date, the checked address and the
 * consent-tool hint when there is one, and leaves a line for what the visitor saw. Values from the scan are cut to one
 * line of at most 200 characters. English, since the maintainers read it.
 */
const buildFeedbackText = ({ consentTool, rulesVersion, scannedOn, site }: FeedbackInput): string => {
    const hint = consentTool === undefined ? "" : truncateQuote(consentTool);

    return [
        "The site check did not recognise the consent banner.",
        "",
        `Rules version: ${String(rulesVersion)}`,
        `Scan date: ${truncateQuote(scannedOn)}`,
        `Checked address: ${truncateQuote(site)}`,
        ...(hint === "" ? [] : [`Consent tool hint: ${hint}`]),
        "",
        "What the banner looks like and which tool it comes from:",
        "",
    ].join("\n");
};

export type { FeedbackInput };
export { buildFeedbackText, FEEDBACK_MAIL_URL };
