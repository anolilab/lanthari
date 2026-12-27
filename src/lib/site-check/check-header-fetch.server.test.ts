import { describe, expect, it } from "vitest";

import { CHECK_HEADER_NAME, CheckHeaderSecret, grantFor, withCheckHeader } from "@/lib/site-check/check-header";
import type { Transport, TransportRequest } from "@/lib/site-check/fetch.server";
import { createFetcher, FULL_SCAN, scanSite } from "@/lib/site-check/fetch.server";
import { probeExposedFiles } from "@/lib/site-check/probe/exposed-files.server";

/** No test here touches the network: a fake transport answers and records what it was sent, and every name resolves to a public address. */

const VALUE = "Tq3x_madeUpValueForTestsOnly-0123456789abcd";
const PUBLIC = "93.184.216.34";

const resolve = async (): Promise<{ address: string; family: number }[]> => [{ address: PUBLIC, family: 4 }];

interface Sent {
    header: string | undefined;
    url: string;
}

/** Answers from a table of redirects and pages, and records the header each request carried. */
const recorder = (answers: Record<string, string | { body?: string; location?: string; status?: number }> = {}): { sent: Sent[]; transport: Transport } => {
    const sent: Sent[] = [];
    const transport: Transport = async (request: TransportRequest) => {
        const found = answers[request.url.href];
        const answer = typeof found === "string" ? { location: found, status: 302 } : (found ?? { body: "", status: 200 });

        sent.push({ header: request.headers[CHECK_HEADER_NAME] ?? request.headers[CHECK_HEADER_NAME.toLowerCase()], url: request.url.href });

        return {
            body: (async function* body() {
                yield Buffer.from(answer.body ?? "");
            })(),
            headers: answer.location === undefined ? { "content-type": "text/html" } : { location: answer.location },
            status: answer.status ?? 200,
        };
    };

    return { sent, transport };
};

const verified = async <T>(origin: string, run: () => Promise<T>): Promise<T> => withCheckHeader(grantFor(new CheckHeaderSecret(VALUE), origin), run);

const headersOf = (sent: Sent[]): Record<string, string | undefined> => Object.fromEntries(sent.map(({ header, url }) => [url, header]));

describe("the page loads of a verified check", () => {
    it("send the header to the verified host and to its www twin, over https", async () => {
        const { sent, transport } = recorder();

        await verified("https://example.test", async () => {
            const fetcher = createFetcher({ resolve, transport });

            await fetcher.get("https://example.test/", "start");
            await fetcher.get("https://www.example.test/page", "sample");
            fetcher.dispose();
        });

        expect(headersOf(sent)).toStrictEqual({ "https://example.test/": VALUE, "https://www.example.test/page": VALUE });
    });

    it("send it to the www twin of a verified www address, and to the bare host", async () => {
        const { sent, transport } = recorder();

        await verified("https://www.example.test", async () => {
            const fetcher = createFetcher({ resolve, transport });

            await fetcher.get("https://example.test/", "start");
            fetcher.dispose();
        });

        expect(headersOf(sent)).toStrictEqual({ "https://example.test/": VALUE });
    });

    it("send it to no other host, a sibling on a shared suffix included", async () => {
        const { sent, transport } = recorder();

        await verified("https://alice.netlify.app", async () => {
            const fetcher = createFetcher({ resolve, transport });

            await fetcher.get("https://alice.netlify.app/", "start");
            await fetcher.get("https://bob.netlify.app/", "sample");
            await fetcher.get("https://netlify.app/", "sample");
            await fetcher.get("https://cdn.alice.netlify.app/", "sample");
            await fetcher.get("https://alice.netlify.app.other.test/", "sample");
            fetcher.dispose();
        });

        expect(headersOf(sent)).toStrictEqual({
            "https://alice.netlify.app/": VALUE,
            "https://alice.netlify.app.other.test/": undefined,
            "https://bob.netlify.app/": undefined,
            "https://cdn.alice.netlify.app/": undefined,
            "https://netlify.app/": undefined,
        });
    });

    it("send it over http to nobody, the verified host included", async () => {
        const { sent, transport } = recorder();

        await verified("https://example.test", async () => {
            const fetcher = createFetcher({ resolve, transport });

            await fetcher.get("http://example.test/", "start");
            await fetcher.get("http://www.example.test/", "sample");
            fetcher.dispose();
        });

        expect(headersOf(sent)).toStrictEqual({ "http://example.test/": undefined, "http://www.example.test/": undefined });
    });

    it("send it to the default port of the verified address, spelled out or not", async () => {
        const { sent, transport } = recorder();

        await verified("https://example.test", async () => {
            const fetcher = createFetcher({ resolve, transport });

            await fetcher.get("https://example.test:443/", "sample");
            fetcher.dispose();
        });

        expect(headersOf(sent)).toStrictEqual({ "https://example.test/": VALUE });
    });

    it("send it again to the site after a redirect through the http address: the https hop is a request of its own", async () => {
        const { sent, transport } = recorder({ "http://example.test/": { location: "https://example.test/", status: 301 } });

        await verified("https://example.test", async () => {
            const fetcher = createFetcher({ resolve, transport });

            await fetcher.get("http://example.test/", "start");
            fetcher.dispose();
        });

        expect(sent).toStrictEqual([
            { header: undefined, url: "http://example.test/" },
            { header: VALUE, url: "https://example.test/" },
        ]);
    });

    it("drop it at a redirect to another host, and put it back when a redirect returns to the site", async () => {
        const { sent, transport } = recorder({
            "https://example.test/out": { location: "https://other.test/middle", status: 302 },
            "https://other.test/middle": { location: "https://www.example.test/back", status: 307 },
        });

        await verified("https://example.test", async () => {
            const fetcher = createFetcher({ resolve, transport });
            const outcome = await fetcher.get("https://example.test/out", "sample");

            expect("page" in outcome && outcome.page.finalUrl).toBe("https://www.example.test/back");
            fetcher.dispose();
        });

        expect(sent).toStrictEqual([
            { header: VALUE, url: "https://example.test/out" },
            { header: undefined, url: "https://other.test/middle" },
            { header: VALUE, url: "https://www.example.test/back" },
        ]);
    });

    it("drop it at a redirect to a sibling on a shared suffix", async () => {
        const { sent, transport } = recorder({ "https://alice.netlify.app/": { location: "https://bob.netlify.app/", status: 301 } });

        await verified("https://alice.netlify.app", async () => {
            const fetcher = createFetcher({ resolve, transport });

            await fetcher.get("https://alice.netlify.app/", "sample", { isPublicFile: true });
            fetcher.dispose();
        });

        expect(sent).toStrictEqual([
            { header: VALUE, url: "https://alice.netlify.app/" },
            { header: undefined, url: "https://bob.netlify.app/" },
        ]);
    });

    it("send it with the requests of a range, a status check and the bytes of a file, as with any", async () => {
        const { sent, transport } = recorder();

        await verified("https://example.test", async () => {
            const fetcher = createFetcher({ resolve, transport });

            await fetcher.get("https://example.test/.env", "probe", { bytes: true, noRedirect: true, range: 100 });
            await fetcher.get("https://example.test/a", "sample", { method: "HEAD", statusOnly: true });
            fetcher.dispose();
        });

        expect(sent.map(({ header }) => header)).toStrictEqual([VALUE, VALUE]);
    });

    it("send it with the probe of fixed paths, which are requests to the verified host", async () => {
        const { sent, transport } = recorder();

        await verified("https://example.test", async () => {
            await probeExposedFiles("https://example.test", { fetch: { resolve, transport } });
        });

        expect(sent.length).toBeGreaterThan(5);
        expect(sent.every(({ header }) => header === VALUE)).toBe(true);
    });

    it("send it with every request of a scan of the site, and to no other host the scan reaches", async () => {
        const page = (links: string): string => `<!doctype html><html lang="de"><head><title>Seite</title></head><body><h1>Hallo</h1>${links}</body></html>`;
        const { sent, transport } = recorder({
            "https://example.test/": { body: page('<a href="https://other.test/x">x</a><a href="/impressum">Impressum</a>') },
            "https://example.test/impressum": { body: page("<p>Impressum</p>") },
            "https://example.test/robots.txt": { body: "User-agent: *\nAllow: /\nSitemap: https://other.test/sitemap.xml\n" },
        });

        await verified("https://example.test", async () => {
            await scanSite("https://example.test", { resolve, transport }, FULL_SCAN);
        });

        const toSite = sent.filter(({ url }) => url.startsWith("https://example.test/") || url.startsWith("https://www.example.test/"));
        const elsewhere = sent.filter(({ url }) => !toSite.some((entry) => entry.url === url));

        expect(toSite.length).toBeGreaterThan(2);
        expect(toSite.every(({ header }) => header === VALUE)).toBe(true);
        // The scan also asks the http addresses of the host (its variants), which go without it, and nothing else reaches another host.
        expect(elsewhere.every(({ header }) => header === undefined)).toBe(true);
    });
});

describe("the page loads of a check that sends no header", () => {
    it("carry none: outside a check, in a check that sends none, and for the host a free check reads", async () => {
        const { sent, transport } = recorder();
        const fetcher = createFetcher({ resolve, transport });

        await fetcher.get("https://example.test/", "start");
        await withCheckHeader(undefined, async () => {
            const inside = createFetcher({ resolve, transport });

            await inside.get("https://example.test/in", "start");
            inside.dispose();
        });
        fetcher.dispose();

        expect(sent.map(({ header }) => header)).toStrictEqual([undefined, undefined]);
    });

    it("never put the name into the request headers of the fetcher for another check running at the same time", async () => {
        const { sent, transport } = recorder();

        await Promise.all([
            verified("https://example.test", async () => {
                const fetcher = createFetcher({ resolve, transport });

                await fetcher.get("https://example.test/with", "start");
                fetcher.dispose();
            }),
            withCheckHeader(undefined, async () => {
                const fetcher = createFetcher({ resolve, transport });

                await fetcher.get("https://example.test/without", "start");
                fetcher.dispose();
            }),
        ]);

        expect(headersOf(sent)).toStrictEqual({ "https://example.test/with": VALUE, "https://example.test/without": undefined });
    });
});
