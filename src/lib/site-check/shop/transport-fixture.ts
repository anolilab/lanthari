/* eslint-disable @typescript-eslint/require-await -- the transport and the resolver are async by their types, the fake answers at once */
import type { Resolver, Transport } from "@/lib/site-check/fetch.server";

/** A fake network for the shop loader tests: a transport that answers from a table, and a resolver that says every host is public. */

// eslint-disable-next-line sonarjs/no-hardcoded-ip -- a documentation address, standing for any public host
const resolve: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];

interface Route {
    body?: string;
    status?: number;
}

/** `hang` lists addresses whose request never answers on its own; only the fetcher's abort ends it. */
const transportFor = (routes: Record<string, Route>, hang: ReadonlyArray<string> = []): { calls: string[]; transport: Transport } => {
    const calls: string[] = [];
    const transport: Transport = async (request) => {
        calls.push(`${request.method} ${request.url.href}`);

        if (hang.includes(request.url.href)) {
            await new Promise<never>(() => {});
        }

        const route = routes[request.url.href];
        const body = Buffer.from(route?.body ?? "");

        return {
            body: (async function* once() {
                yield body;
            })(),
            headers: { "content-type": "text/html" },
            status: route?.status ?? (route ? 200 : 404),
        };
    };

    return { calls, transport };
};

export { resolve, transportFor };
