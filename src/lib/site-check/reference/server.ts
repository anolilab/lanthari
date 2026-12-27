import type { Server } from "node:http";
import { createServer } from "node:http";

import type { Variant } from "@/lib/site-check/reference/variants";

/**
 * Serves the reference sites from this machine: `/<name>/` is the start page of a variant, with an imprint and a privacy
 * page next to it. A name under `.localhost` is another site than `127.0.0.1`, so the tracker image on it counts as a third
 * party. Nothing here reaches the network.
 */

interface ReferenceServer {
    close: () => Promise<void>;
    origin: string;
}

const PIXEL = Buffer.from("R0lGODlhAQABAAAAACw=", "base64");

const plain = (title: string): string =>
    `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${title}</title></head><body><h1>${title}</h1><p>Eine Seite.</p></body></html>`;

const startReferenceServer = async (variants: ReadonlyArray<Variant>): Promise<ReferenceServer> => {
    let origin = "";
    const byName = new Map(variants.map((variant) => [variant.name, variant]));
    const server: Server = createServer((request, response) => {
        const path = (request.url ?? "").split("?")[0] ?? "";

        if (path === "/pixel.gif") {
            response.writeHead(200, { "Cache-Control": "max-age=3600", "Content-Type": "image/gif", "Set-Cookie": "tp=1; Path=/" }).end(PIXEL);

            return;
        }

        // A script of the other origin: it sets no cookie and holds no code, so the request alone is what a rule sees.
        if (path === "/tracker.js") {
            response.writeHead(200, { "Cache-Control": "max-age=3600", "Content-Type": "text/javascript" }).end("/* tracker */");

            return;
        }

        if (path === "/video") {
            response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(plain("Video"));

            return;
        }

        const [, name = "", rest = ""] = /^\/([^/]+)\/?(.*)$/u.exec(path) ?? [];
        const variant = byName.get(name);

        if (!variant) {
            response.writeHead(404).end();

            return;
        }

        const body = rest === "" ? variant.html(origin) : (variant.files?.[rest] ?? plain(rest));
        const send = (): void => {
            response
                .writeHead(rest === "" ? (variant.status ?? 200) : 200, {
                    "Content-Type": "text/html; charset=utf-8",
                    ...(rest === "" ? variant.headers : undefined),
                })
                .end(body);
        };

        if (rest === "" && variant.delayMs !== undefined) {
            setTimeout(send, variant.delayMs);
        } else {
            send();
        }
    });

    await new Promise<void>((resolve) => {
        server.listen(0, "127.0.0.1", resolve);
    });

    const address = server.address();

    if (!address || typeof address === "string") {
        throw new Error("The reference server has no port.");
    }

    origin = `http://127.0.0.1:${String(address.port)}`;

    return {
        close: () =>
            new Promise<void>((resolve) => {
                server.close(() => {
                    resolve();
                });
            }),
        origin,
    };
};

export type { ReferenceServer };
export { startReferenceServer };
