/**
 * What a page answers to a client that asks for plain text. The page renderer answers 406 to a request whose `Accept` names neither HTML nor
 * a wildcard, which is what a program sends that asks for Markdown only. Here such a request gets the page's Markdown twin when it has one,
 * and the HTML page otherwise. A browser names HTML and never `text/markdown`, so it gets what it always got.
 *
 * Only a GET or HEAD of a page is touched, and only when it names `text/markdown`, `text/plain` or `text/*`. The endpoints (`ENDPOINTS`) get
 * every request as it came, and a type no page has still answers 406.
 */

import { agentMarkdownPath, agentPath } from "../../src/lib/agents/entries.js";

/** The pages with a Markdown twin, and the twin's address. */
const TWINS: ReadonlyMap<string, string> = new Map((["de", "en"] as const).map((locale) => [agentPath(locale), agentMarkdownPath(locale)]));

/** Addresses that are no pages: the API, the MCP server, sign-in and the framework's own. */
const ENDPOINTS = /^\/(?:api|mcp|_[^/]*|\.well-known)(?:\/|$)/;

/** The quality each media type of an `Accept` header has, 1 when it names none (RFC 9110, 12.4.2). */
const qualities = (accept: string): Map<string, number> =>
    new Map(
        accept.split(",").map((entry) => {
            const [type = "", ...parameters] = entry.split(";").map((part) => part.trim().toLowerCase());
            const quality = parameters.find((parameter) => parameter.startsWith("q="));
            const value = quality === undefined ? 1 : Number(quality.slice(2));

            return [type, Number.isFinite(value) ? value : 0];
        }),
    );

const withoutEndSlash = (pathname: string): string => (pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname);

/** The request the app gets, and whether the answer depends on `Accept`, so a shared cache must be told. */
export const pageRequest = (request: Request): { request: Request; varies: boolean } => {
    if (request.method !== "GET" && request.method !== "HEAD") {
        return { request, varies: false };
    }

    const url = new URL(request.url);

    if (ENDPOINTS.test(url.pathname)) {
        return { request, varies: false };
    }

    const twin = TWINS.get(withoutEndSlash(url.pathname));
    const varies = twin !== undefined;
    const wanted = qualities(request.headers.get("accept") ?? "*/*");
    const markdown = wanted.get("text/markdown") ?? 0;

    if (twin !== undefined && markdown > 0 && markdown >= (wanted.get("text/html") ?? 0)) {
        url.pathname = twin;

        return { request: new Request(url, request), varies };
    }

    const isTextOnly = ["text/markdown", "text/plain", "text/*"].some((type) => (wanted.get(type) ?? 0) > 0) && !wanted.has("text/html") && !wanted.has("*/*");

    if (!isTextOnly) {
        return { request, varies };
    }

    const headers = new Headers(request.headers);

    headers.append("accept", "*/*;q=0.1");

    return { request: new Request(request, { headers }), varies };
};

/** The answer with `Vary: Accept`, for a page that has a twin. */
export const variesByAccept = (response: Response): Response => {
    const answer = new Response(response.body, response);

    answer.headers.append("vary", "Accept");

    return answer;
};
