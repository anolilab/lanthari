import type { Resolver, Transport, TransportRequest, TransportResponse } from "@/lib/site-check/fetch.server";

/** A fake network for the tests of the robots rules: a transport that answers from a table of routes and records each request, and a resolver that says every host is public. */

const HTML = { "content-type": "text/html" };
// eslint-disable-next-line sonarjs/no-hardcoded-ip -- a documentation address, standing for any public host
const resolve: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];

interface Route {
    body?: string;
    headers?: Record<string, string>;
    status?: number;
}

/** What answers a request, by `GET https://host/path` style key (`method` and address); a request no route names is a 404. */
type Routes = Record<string, Route | undefined> | ((request: TransportRequest) => Route | undefined);

// eslint-disable-next-line @typescript-eslint/require-await -- the transport is async by its type, the fake answers at once
const serve = (routes: Routes): { calls: string[]; transport: Transport } => {
    const calls: string[] = [];
    const transport: Transport = async (request) => {
        calls.push(`${request.method} ${request.url.href}`);

        const route = typeof routes === "function" ? routes(request) : routes[request.url.href];
        const response: TransportResponse = {
            body: (async function* body() {
                yield Buffer.from(route?.body ?? "");
            })(),
            headers: route?.headers ?? {},
            status: route?.status ?? (route ? 200 : 404),
        };

        return response;
    };

    return { calls, transport };
};

const page = (title: string, links: ReadonlyArray<readonly [string, string]> = []): Route => ({
    body: `<html lang="de"><head><title>${title}</title></head><body><nav>${links.map(([href, text]) => `<a href="${href}">${text}</a>`).join("")}</nav><main><h1>${title}</h1><p>${title} ist eine Seite mit genug Text, damit sie als Seite zählt.</p></main></body></html>`,
    headers: HTML,
});

const robots = (body: string): Route => ({ body, headers: { "content-type": "text/plain" } });

export type { Route, Routes };
export { HTML, page, resolve, robots, serve };
