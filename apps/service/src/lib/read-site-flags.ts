import { readPaidPlansOnSale } from "../../lunora/lib/paid-plans";
import { readReferralsEnabled } from "../../lunora/lib/referrals-flag";
import { readAgentAccess } from "~/lib/agents/access";
import type { SiteFlags } from "~/lib/site-flags";
import { readTopicPagesIndexed } from "~/lib/topics/indexing";

/** All switches, read from the Worker's variables. Server side only: the sitemap, `/llms.txt` and the root loader all ask here, so a page and the sitemap agree. */
export const readSiteFlags = async (): Promise<SiteFlags> => {
    const [agentAccess, paidPlansOnSale, referralsEnabled, topicPagesIndexed] = await Promise.all([readAgentAccess(), readPaidPlansOnSale({}), readReferralsEnabled({}), readTopicPagesIndexed()]);

    return { agentAccess, paidPlansOnSale, referralsEnabled, topicPagesIndexed };
};
