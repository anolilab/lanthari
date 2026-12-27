/* eslint-disable sonarjs/no-hardcoded-ip, @typescript-eslint/require-await, unicorn/no-array-sort -- test doubles: a reserved public address, async signatures the fetcher expects, and a lib target without toSorted */
import type { Resolver, Transport, TransportRequest, TransportResponse } from "@/lib/site-check/fetch.server";
import type { HttpScan, LinkReport, PageResponse } from "@/lib/site-check/http-types";
import { pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";

/** Synthetic sites for the link check tests. Every host is `example.test` or another reserved name; nothing touches the network. */

const anchors = (...hrefs: string[]): string => hrefs.map((href) => `<a href="${href}">link</a>`).join("");

const html = (...hrefs: string[]): string =>
    `<!doctype html><html lang="de"><head><title>Seite</title></head><body><h1>Seite</h1>${anchors(...hrefs)}</body></html>`;

/** A site whose start page and, when given, further pages link to the addresses. */
const siteLinking = (start: string[], others: Record<string, string[]> = {}, overrides: Partial<HttpScan> = {}): HttpScan => {
    const pages: PageResponse[] = [
        pageAt("/", html(...start)),
        ...Object.entries(others).map(([path, hrefs]) => pageAt(path, html(...hrefs), { role: "navigation" })),
    ];

    return scan(pages, overrides);
};

interface Answer {
    /** The body of the answer; empty when missing. */
    body?: string;
    error?: Error;
    /** Never answers, until the request is aborted. */
    hang?: boolean;
    headers?: Record<string, string>;
    status?: number;
}

const errorWith = (code: string): Error => Object.assign(new Error(code), { code });

interface Fake {
    /** Every request as `METHOD url`. */
    calls: string[];
    transport: Transport;
}

/** A transport that answers by address. `answer` gets the request and may answer differently for HEAD and GET; an address it does not know answers 200. */
const fakeTransport = (answer: (request: TransportRequest) => Answer | undefined): Fake => {
    const calls: string[] = [];
    const transport: Transport = async (request) => {
        calls.push(`${request.method} ${request.url.href}`);

        const given = answer(request) ?? { status: 200 };

        if (given.error !== undefined) {
            throw given.error;
        }

        if (given.hang === true) {
            await new Promise<never>((_resolve, reject) => {
                request.signal.addEventListener("abort", () => {
                    reject(request.signal.reason instanceof Error ? request.signal.reason : new Error("aborted"));
                });
            });
        }

        const response: TransportResponse = {
            body: (async function* empty() {
                yield Buffer.from(given.body ?? "");
            })(),
            headers: given.headers ?? {},
            status: given.status ?? 200,
        };

        return response;
    };

    return { calls, transport };
};

const PUBLIC = "93.184.216.34";

/** Every name resolves to a public address, but the ones listed: those take what the table says (an address, or the code of the error DNS gave). */
const resolver =
    (table: Record<string, string> = {}): Resolver =>
    async (hostname) => {
        const entry = table[hostname] ?? PUBLIC;

        if (!entry.includes(".") && !entry.includes(":")) {
            throw errorWith(entry);
        }

        return [{ address: entry, family: entry.includes(":") ? 6 : 4 }];
    };

/** The items in code-point order, as a copy. */
const sorted = (items: ReadonlyArray<string>): string[] => [...items].sort((a, b) => a.localeCompare(b, "en"));

/** A link report that says nothing, for a test of a rule that does not read it. */
const NO_REPORT: LinkReport = { asked: [], dropped: [], found: [], isFoundCut: false };

export type { Answer };
export { ORIGIN } from "@/lib/site-check/rules/seo/fixtures";
export { anchors, errorWith, fakeTransport, html, NO_REPORT, resolver, siteLinking, sorted };
