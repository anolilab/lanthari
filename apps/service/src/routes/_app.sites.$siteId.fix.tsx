import { createFileRoute, redirect } from "@tanstack/react-router";

/**
 * The old "Mit KI beheben" page. Its triage is on the website page and in each report, and connecting a coding agent is on
 * the Programme page; links from earlier mails and bookmarks land on the website.
 */
export const Route = createFileRoute("/_app/sites/$siteId/fix")({
    beforeLoad: ({ params }) => {
        throw redirect({ params: { siteId: params.siteId }, replace: true, to: "/sites/$siteId" });
    },
});
