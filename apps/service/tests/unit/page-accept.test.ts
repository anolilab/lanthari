import { describe, expect, it } from "vitest";

import { pageRequest, variesByAccept } from "../../lunora/lib/page-accept";

/** The check the page renderer makes before it renders; an `Accept` that fails it answers 406. */
const RENDERS = /(^|,)\s*(\*\/\*|text\/html)/;
const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8";

const ask = (path: string, accept?: string, method = "GET") => {
    const original = new Request(`https://lanthari.test${path}`, { headers: { ...(accept === undefined ? {} : { accept }), cookie: "a=1" }, method });
    const { request, varies } = pageRequest(original);

    return { accept: request.headers.get("accept") ?? "", isSame: request === original, path: new URL(request.url).pathname + new URL(request.url).search, request, varies };
};

describe("a page asked for as plain text", () => {
    it.each(["text/markdown", "text/markdown, text/plain", "text/plain", "text/*", "TEXT/MARKDOWN;q=0.8"])("lets a page without a twin render for %s", (accept) => {
        const asked = ask("/?a=1", accept);

        expect(asked.accept).toMatch(RENDERS);
        expect(asked.path).toBe("/?a=1");
        expect(asked.request.headers.get("cookie")).toBe("a=1");
        expect(asked.varies).toBe(false);
    });

    it.each([
        ["/en/agents", "/en/agents.md"],
        ["/en/agents/", "/en/agents.md"],
        ["/ki-agenten", "/ki-agenten.md"],
    ])("answers %s with its Markdown twin", (page, twin) => {
        expect(ask(page, "text/markdown").path).toBe(twin);
        expect(ask(page, "text/markdown, text/html;q=0.9, */*;q=0.1").path).toBe(twin);
        expect(ask(page, "text/markdown").varies).toBe(true);
    });

    it("keeps the HTML page when the client prefers it or refuses Markdown, and still varies", () => {
        for (const accept of ["text/html, text/markdown;q=0.5", "text/markdown;q=0, */*", BROWSER, undefined]) {
            expect(ask("/en/agents", accept)).toMatchObject({ isSame: true, path: "/en/agents", varies: true });
        }
    });

    it("does not touch any other request", () => {
        expect(ask("/", BROWSER).isSame).toBe(true);
        expect(ask("/").isSame).toBe(true);
        expect(ask("/", "application/json").isSame).toBe(true);
        expect(ask("/mcp", "text/event-stream").isSame).toBe(true);
        expect(ask("/mcp", "application/json, text/event-stream", "POST").isSame).toBe(true);
        expect(ask("/en/agents", "text/markdown", "POST").isSame).toBe(true);
    });

    it.each(["/api/v1/sites", "/api/auth/get-session", "/mcp", "/_lunora/health/ready", "/.well-known/oauth-protected-resource"])("leaves the endpoint %s alone", (path) => {
        expect(ask(path, "text/markdown").isSame).toBe(true);
        expect(ask(path, "text/plain").isSame).toBe(true);
    });

    it("adds Accept to what the answer varies by, and keeps the rest", async () => {
        const answer = variesByAccept(new Response("page", { headers: { vary: "Accept-Language, Cookie" }, status: 404 }));

        expect(answer.headers.get("vary")).toBe("Accept-Language, Cookie, Accept");
        expect(answer.status).toBe(404);
        await expect(answer.text()).resolves.toBe("page");
    });
});
