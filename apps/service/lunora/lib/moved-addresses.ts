/**
 * The English pages had addresses of their own (`/checks`, `/compare`, `/agents`, `/integrations`, `/support`, `/privacy/en`, `/terms/en`) before all of them moved under
 * `/en`. A link to an old one answers with a permanent redirect that keeps the rest of the path and the query. These redirects stay: the old addresses
 * are in search results, in listings and in links on other sites.
 */

import { parse } from "cookie-es";

const MOVED_SECTION = /^\/(?:agents|checks|compare|integrations|support)(?=[/.]|$)/u;
const MOVED_COPY = /^\/(?<page>privacy|terms)\/en\/?$/u;

const movedTo = (pathname: string): string | undefined => {
    const copy = MOVED_COPY.exec(pathname)?.groups?.["page"];

    if (copy !== undefined) {
        return `/en/${copy}`;
    }

    return MOVED_SECTION.test(pathname) ? `/en${pathname}` : undefined;
};

/**
 * The redirect a request gets before the app sees it, or `undefined`. Besides the moved addresses there is one more: whoever picked English with the language
 * switch and opens the bare domain goes to the English start page. The browser's language alone never redirects, so a crawler and a first visitor
 * always get the page they asked for.
 */
export const redirectOf = (request: Request): Response | undefined => {
    if (request.method !== "GET" && request.method !== "HEAD") {
        return undefined;
    }

    const url = new URL(request.url);
    const moved = movedTo(url.pathname);

    if (moved !== undefined) {
        return new Response(null, { headers: { location: `${moved}${url.search}` }, status: 301 });
    }

    if (url.pathname === "/" && parse(request.headers.get("cookie") ?? "")["locale"] === "en") {
        return new Response(null, { headers: { "cache-control": "private, no-store", location: `/en${url.search}`, vary: "Cookie" }, status: 302 });
    }

    return undefined;
};
