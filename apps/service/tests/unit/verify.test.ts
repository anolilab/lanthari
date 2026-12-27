import { describe, expect, it } from "vitest";

import { checkVerification, parseAttributes } from "../../lunora/lib/verify";

const TOKEN = "lanthari-verify-abc123";

/** A fake internet: url → [status, body, headers]. Anything else is a network error. */
const world = (routes: Record<string, [number, string, Record<string, string>?]>) => async (input: string): Promise<Response> => {
    const entry = routes[input];

    if (!entry) {
        throw new TypeError("network");
    }

    return new Response(entry[1], { headers: { "content-type": "text/html; charset=utf-8", ...entry[2] }, status: entry[0] });
};

const dns = (host: string): string => `https://cloudflare-dns.com/dns-query?name=_lanthari.${host}&type=TXT`;

describe("checkVerification", () => {
    it("accepts a DNS TXT record with the token", async () => {
        const fetchFn = world({ [dns("example.de")]: [200, JSON.stringify({ Answer: [{ data: `"${TOKEN}"`, type: 16 }] })] });

        expect(await checkVerification(fetchFn, "example.de", TOKEN)).toEqual({ method: "dns", ok: true });
    });

    it("accepts a meta tag on the start page", async () => {
        const fetchFn = world({ "https://example.de/": [200, `<html><head><meta charset="utf-8"><meta name="lanthari-verify" content="${TOKEN}"></head></html>`] });

        expect(await checkVerification(fetchFn, "example.de", TOKEN)).toEqual({ method: "meta", ok: true });
    });

    it("accepts the file at the well-known path", async () => {
        const fetchFn = world({ "https://example.de/.well-known/lanthari.txt": [200, `${TOKEN}\n`, { "content-type": "text/plain; charset=utf-8" }] });

        expect(await checkVerification(fetchFn, "example.de", TOKEN)).toEqual({ method: "file", ok: true });
    });

    it("refuses a token in a comment, a script, the body or a page that is not plain text", async () => {
        const hidden = world({
            "https://example.de/": [
                200,
                `<html><head><!-- <meta name="lanthari-verify" content="${TOKEN}"> --><script>var x='<meta name="lanthari-verify" content="${TOKEN}">'</script></head><body><meta name="lanthari-verify" content="${TOKEN}"></body></html>`,
            ],
            "https://example.de/.well-known/lanthari.txt": [200, `see ${TOKEN} in this post`, { "content-type": "text/plain" }],
        });
        const html = world({ "https://example.de/.well-known/lanthari.txt": [200, TOKEN, { "content-type": "text/html" }] });

        expect(await checkVerification(hidden, "example.de", TOKEN)).toMatchObject({ ok: false });
        expect(await checkVerification(html, "example.de", TOKEN)).toMatchObject({ ok: false });
    });

    it("refuses another organisation's token and a token in the wrong place", async () => {
        const fetchFn = world({
            "https://example.de/": [200, `<meta name="lanthari-verify" content="lanthari-verify-OTHER"><p>${TOKEN}</p>`],
            "https://example.de/.well-known/lanthari.txt": [200, "lanthari-verify-OTHER"],
        });

        expect(await checkVerification(fetchFn, "example.de", TOKEN)).toEqual({ failure: "not-found", ok: false });
    });

    it("follows a redirect to www but not to another host or to http", async () => {
        const ok = world({
            "https://example.de/": [301, "", { location: "https://www.example.de/" }],
            "https://www.example.de/": [200, `<meta name="lanthari-verify" content="${TOKEN}">`],
        });
        const away = world({
            "https://example.de/": [301, "", { location: "https://evil.example/" }],
            "https://evil.example/": [200, `<meta name="lanthari-verify" content="${TOKEN}">`],
        });
        const downgrade = world({
            "https://example.de/": [301, "", { location: "http://example.de/" }],
            "http://example.de/": [200, `<meta name="lanthari-verify" content="${TOKEN}">`],
        });

        expect(await checkVerification(ok, "example.de", TOKEN)).toMatchObject({ ok: true });
        expect(await checkVerification(away, "example.de", TOKEN)).toMatchObject({ ok: false });
        expect(await checkVerification(downgrade, "example.de", TOKEN)).toMatchObject({ ok: false });
    });

    it("gives up on a redirect loop", async () => {
        const fetchFn = world({ "https://example.de/": [302, "", { location: "https://example.de/" }] });

        expect(await checkVerification(fetchFn, "example.de", TOKEN)).toMatchObject({ ok: false });
    });

    it("treats an unreachable host as not found, not as an error", async () => {
        expect(await checkVerification(world({}), "example.de", TOKEN)).toEqual({ failure: "not-found", ok: false });
    });
});

describe("parseAttributes", () => {
    it("reads quoted, single-quoted and bare values in order", () => {
        expect([...(parseAttributes(`<meta name="a" content='b' data-x=c>`) ?? [])]).toEqual([["name", "a"], ["content", "b"], ["data-x", "c"]]);
    });

    it("refuses a tag that repeats an attribute", () => {
        expect(parseAttributes(`<meta name="lanthari-verify" name="other" content="t">`)).toBeUndefined();
    });

    it("does not mistake a prefixed attribute for `name` or `content`", async () => {
        const tag = (html: string) => async () => new Response(`<html><head>${html}</head></html>`, { headers: { "content-type": "text/html" } });

        expect(await checkVerification(tag(`<meta data-name="lanthari-verify" content="t">`), "example.de", "t")).toMatchObject({ ok: false });
        expect(await checkVerification(tag(`<meta name="lanthari-verify" data-content="t">`), "example.de", "t")).toMatchObject({ ok: false });
        expect(await checkVerification(tag(`<meta name="lanthari-verify" content="t" content="x">`), "example.de", "t")).toMatchObject({ ok: false });
        expect(await checkVerification(tag(`<META NAME=lanthari-verify CONTENT="t" />`), "example.de", "t")).toMatchObject({ ok: true });
    });
});
