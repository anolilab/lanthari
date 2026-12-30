/** Which kind of page a visitor starts the free check from, for the daily count (`lunora/lib/check-origin.ts`). */
import type { CheckOrigin } from "../../lunora/lib/check-origin";
import { localeOfBlogPath } from "~/lib/blog/entries";
import { localeOfComparisonPath } from "~/lib/comparison/entries";
import { pageOfPath } from "~/lib/pages/entries";
import { localeOfTopicPath } from "~/lib/topics/entries";

declare module "@tanstack/react-router" {
    interface HistoryState {
        /** The kind of page that led to the free check's form. In the history entry, not in the address, so a link that is passed on does not carry it. */
        checkOrigin?: CheckOrigin;
    }
}

const originOfPath = (pathname: string): CheckOrigin => {
    if (localeOfBlogPath(pathname) !== undefined) {
        return "blog";
    }

    if (localeOfComparisonPath(pathname) !== undefined) {
        return "comparison";
    }

    if (localeOfTopicPath(pathname) !== undefined) {
        return "topic";
    }

    const page = pageOfPath(pathname)?.id;

    return page === "home" || page === "check" ? page : "other";
};

/** The page that led here when the link said so, else the page itself: an article's button leads to the form on the start page, and the check is the article's. */
export const originOfLocation = ({ pathname, state }: { pathname: string; state: { checkOrigin?: CheckOrigin } }): CheckOrigin => state.checkOrigin ?? originOfPath(pathname);
