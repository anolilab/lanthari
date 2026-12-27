import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:http";

/**
 * A site served from its own port with the start page at `/`, which is where a full check starts (it cannot start at a path). The sites of the
 * reference suite live under `/<name>/` on one port and can only be read by the consent captures; the sites of `fixture-sites.ts` are read by the
 * whole check, so each has a port of its own. The engine reaches them only through an explicit address policy (`policy`), never through its default.
 */

/** Answers one request. `origin` is the address of this site, and `later` runs a step after a delay that is dropped when the client has gone. */
type Handler = (request: IncomingMessage, response: ServerResponse, tools: { later: (ms: number, step: () => void) => void; origin: string }) => void;

interface RootSite {
    close: () => Promise<void>;
    origin: string;
    /** The `host:port` pairs the engine is told to reach: this machine and the name of a second origin that resolves to it. */
    policy: string[];
    /** The requests the site received, by path, so a test can say how often a page was asked for. */
    requests: () => Map<string, number>;
}

const startRootSite = async (handler: Handler): Promise<RootSite> => {
    const counts = new Map<string, number>();
    let origin = "";
    const server = createServer((request, response) => {
        const path = (request.url ?? "").split("?")[0] ?? "";

        counts.set(path, (counts.get(path) ?? 0) + 1);
        handler(request, response, {
            later: (ms, step) => {
                const timer = setTimeout(step, ms);

                response.once("close", () => {
                    clearTimeout(timer);
                });
            },
            origin,
        });
    });

    await new Promise<void>((resolve) => {
        server.listen(0, "127.0.0.1", resolve);
    });

    const address = server.address();

    if (!address || typeof address === "string") {
        throw new Error("The site has no port.");
    }

    const port = String(address.port);

    origin = `http://127.0.0.1:${port}`;

    return {
        close: () =>
            new Promise<void>((resolve) => {
                // A response that hangs on purpose would keep `close` waiting for ever.
                server.closeAllConnections();
                server.close(() => {
                    resolve();
                });
            }),
        origin,
        policy: [`127.0.0.1:${port}`, `cdn.tracker-example.localhost:${port}`],
        requests: () => counts,
    };
};

export type { Handler, RootSite };
export { startRootSite };
