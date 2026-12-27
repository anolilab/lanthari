import { MAX_INVENTORY_URLS } from "@/lib/site-check/discover/inventory";

/** What a scan reads beyond the start page, in one place: the page list it builds and the pages it reads. `fetch.server.ts` adds them to the limits it shows to site owners. */

/** The sitemap files and addresses of a check that reads more than the free check's pages (a plan's budget above `FREE_CHECK_PAGES`). */
const MAX_SITEMAP_FILES = 50;
const MAX_SITEMAP_URLS = MAX_INVENTORY_URLS;
/** The sitemap files and addresses of the free check and of every caller without a budget: what a check read before it knew the whole site. */
const MAX_FREE_SITEMAP_FILES = 5;
const MAX_FREE_SITEMAP_URLS = 200;
const MAX_SITEMAP_DEPTH = 3;
const MAX_NAVIGATION_PAGES = 8;
/** The pages a site's owner pinned, read besides the navigation: the most any plan allows. */
const MAX_PINNED_PAGES = 20;
const MAX_STATUS_CHECKS = 20;
/** The start page and the legal pages it links to, for the imprint and privacy rules. */
const MAX_LEGAL_PAGES = 6;
/** The most pages one check reads in full in all: the start page, the navigation, the legal and pinned pages and the sample together. It is also the largest plan's budget. */
const MAX_SAMPLE_PAGES = 150;
/** The pages the free check reads from the page list, besides the start page, the navigation and the legal pages. */
const FREE_CHECK_PAGES = 20;

export {
    FREE_CHECK_PAGES,
    MAX_FREE_SITEMAP_FILES,
    MAX_FREE_SITEMAP_URLS,
    MAX_LEGAL_PAGES,
    MAX_NAVIGATION_PAGES,
    MAX_PINNED_PAGES,
    MAX_SAMPLE_PAGES,
    MAX_SITEMAP_DEPTH,
    MAX_SITEMAP_FILES,
    MAX_SITEMAP_URLS,
    MAX_STATUS_CHECKS,
};
