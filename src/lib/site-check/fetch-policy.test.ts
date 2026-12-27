import type { Server } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { addressPolicyOf, NO_ADDRESS_POLICY } from "@/lib/public-url/url";
import type { Resolver, Transport } from "@/lib/site-check/fetch.server";
import { createFetcher } from "@/lib/site-check/fetch.server";

const PUBLIC = "93.184.216.34";

/** Names the table does not list resolve to a public address. */
const resolveTable =
    (table: Record<string, string> = {}): Resolver =>
    async (hostname) => {
        const address = table[hostname] ?? PUBLIC;

        return [{ address, family: address.includes(":") ? 6 : 4 }];
    };

const fakeTransport = (location?: string): { calls: string[]; transport: Transport } => {
    const calls: string[] = [];
    const transport: Transport = async ({ url }) => {
        calls.push(url.href);

        return {
            body: (async function* body() {
                yield Buffer.from("<p>ok</p>");
            })(),
            headers: location === undefined ? { "content-type": "text/html" } : { location },
            status: location === undefined ? 200 : 302,
            tls: undefined,
        };
    };

    return { calls, transport };
};

const REFUSED = [
    "http://localhost/",
    "http://127.0.0.1/",
    "http://10.0.0.1/",
    "http://169.254.169.254/latest/meta-data/",
    "http://localhost:3000/",
    "http://127.0.0.1:3000/",
    "http://[::1]/",
];

describe("the fetcher with the default policy", () => {
    it.each(REFUSED)("refuses %s as it does without a policy, and never calls the transport", async (url) => {
        for (const policy of [undefined, NO_ADDRESS_POLICY, addressPolicyOf([])]) {
            const fake = fakeTransport();
            const fetcher = createFetcher({ policy, resolve: resolveTable(), transport: fake.transport });

            await expect(fetcher.get(url, "start")).resolves.toMatchObject({ incomplete: { reason: "blocked" } });
            expect(fake.calls).toStrictEqual([]);
            fetcher.dispose();
        }
    });

    it("refuses a name that resolves to a private address", async () => {
        const fake = fakeTransport();
        const fetcher = createFetcher({ policy: NO_ADDRESS_POLICY, resolve: resolveTable({ "intranet.example.test": "10.0.0.5" }), transport: fake.transport });

        await expect(fetcher.get("https://intranet.example.test/", "start")).resolves.toMatchObject({ incomplete: { reason: "blocked" } });
        expect(fake.calls).toStrictEqual([]);
        fetcher.dispose();
    });

    it.each(["http://10.0.0.1/", "http://169.254.169.254/", "http://127.0.0.1:3000/", "https://rebound.example.test/"])(
        "refuses a redirect to %s",
        async (target) => {
            const fake = fakeTransport(target);
            const fetcher = createFetcher({
                policy: NO_ADDRESS_POLICY,
                resolve: resolveTable({ "rebound.example.test": "10.0.0.5" }),
                transport: fake.transport,
            });

            await expect(fetcher.get("https://example.test/", "start")).resolves.toMatchObject({ incomplete: { reason: "blocked" } });
            expect(fake.calls).toStrictEqual(["https://example.test/"]);
            fetcher.dispose();
        },
    );
});

describe("the fetcher with an explicit policy", () => {
    it("reaches the listed pair and no other port or host", async () => {
        const fake = fakeTransport();
        const fetcher = createFetcher({ policy: addressPolicyOf(["localhost:3000"]), resolve: resolveTable(), transport: fake.transport });

        await expect(fetcher.get("http://localhost:3000/", "start")).resolves.toMatchObject({ page: { status: 200 } });

        for (const refused of ["http://localhost:3001/", "http://localhost/", "http://127.0.0.1:3000/", "http://10.0.0.1/", "http://169.254.169.254/"]) {
            // eslint-disable-next-line no-await-in-loop -- one request at a time keeps the recorded calls in order
            await expect(fetcher.get(refused, "start")).resolves.toMatchObject({ incomplete: { reason: "blocked" } });
        }

        expect(fake.calls).toStrictEqual(["http://localhost:3000/"]);
        fetcher.dispose();
    });

    it.each(["http://localhost:3001/", "http://10.0.0.1/", "http://169.254.169.254/"])("refuses a redirect from a listed pair to %s", async (target) => {
        const fake = fakeTransport(target);
        const fetcher = createFetcher({ policy: addressPolicyOf(["localhost:3000"]), resolve: resolveTable(), transport: fake.transport });

        await expect(fetcher.get("http://localhost:3000/", "start")).resolves.toMatchObject({ incomplete: { reason: "blocked" } });
        expect(fake.calls).toStrictEqual(["http://localhost:3000/"]);
        fetcher.dispose();
    });
});

/** The socket's own lookup is a second gate: a listed name that resolves to a private address must connect, and only for a listed pair. */
describe("the fetcher with an explicit policy, through its own socket lookup", () => {
    const hits = { listed: 0, other: 0 };
    let listed: Server;
    let other: Server;
    let listedPort = 0;
    let otherPort = 0;

    const listen = async (server: Server): Promise<number> => {
        await new Promise<void>((resolve) => {
            server.listen(0, "127.0.0.1", resolve);
        });

        return (server.address() as AddressInfo).port;
    };

    beforeAll(async () => {
        listed = createServer((request, response) => {
            hits.listed += 1;

            if (request.url === "/to-other") {
                response.writeHead(302, { location: `http://dev.example.test:${String(otherPort)}/` });
                response.end();

                return;
            }

            response.writeHead(200, { "content-type": "text/html" });
            response.end("<p>listed</p>");
        });
        other = createServer((_request, response) => {
            hits.other += 1;
            response.end("other");
        });
        listedPort = await listen(listed);
        otherPort = await listen(other);
    });

    afterAll(async () => {
        await Promise.all([listed, other].map(async (server) => new Promise((resolve) => server.close(resolve))));
    });

    const resolveLocal = resolveTable({ "dev.example.test": "127.0.0.1", "other.example.test": "127.0.0.1" });

    it("connects to the listed name and port, although the name resolves to a loopback address", async () => {
        const fetcher = createFetcher({ policy: addressPolicyOf([`dev.example.test:${String(listedPort)}`]), resolve: resolveLocal });
        const outcome = await fetcher.get(`http://dev.example.test:${String(listedPort)}/`, "start");

        expect(outcome).toMatchObject({ page: { body: "<p>listed</p>", status: 200 } });
        fetcher.dispose();
    });

    it("refuses the same name without a policy, and another name or port with one", async () => {
        const without = createFetcher({ resolve: resolveLocal });
        const withPolicy = createFetcher({ policy: addressPolicyOf([`dev.example.test:${String(listedPort)}`]), resolve: resolveLocal });
        const before = { ...hits };

        await expect(without.get(`http://dev.example.test:${String(listedPort)}/`, "start")).resolves.toMatchObject({ incomplete: { reason: "blocked" } });
        await expect(withPolicy.get(`http://dev.example.test:${String(otherPort)}/`, "start")).resolves.toMatchObject({ incomplete: { reason: "blocked" } });
        await expect(withPolicy.get(`http://other.example.test:${String(listedPort)}/`, "start")).resolves.toMatchObject({ incomplete: { reason: "blocked" } });
        expect(hits).toStrictEqual(before);
        without.dispose();
        withPolicy.dispose();
    });

    it("keeps the strict lookup for the listed name on a port that is not listed: a name that answers public first and loopback second is not reached", async () => {
        let answers = 0;
        const rebinding: Resolver = async () => {
            answers += 1;

            return [{ address: answers === 1 ? PUBLIC : "127.0.0.1", family: 4 }];
        };
        const fetcher = createFetcher({ policy: addressPolicyOf([`dev.example.test:${String(listedPort)}`]), resolve: rebinding });
        const before = { ...hits };

        await expect(fetcher.get("http://dev.example.test/", "start")).resolves.toMatchObject({ incomplete: { reason: "blocked" } });
        expect(answers).toBeGreaterThan(1);
        expect(hits).toStrictEqual(before);
        fetcher.dispose();
    });

    it("refuses a redirect from the listed pair to another port of the same host, and never connects to it", async () => {
        const fetcher = createFetcher({ policy: addressPolicyOf([`dev.example.test:${String(listedPort)}`]), resolve: resolveLocal });
        const before = hits.other;

        await expect(fetcher.get(`http://dev.example.test:${String(listedPort)}/to-other`, "start")).resolves.toMatchObject({
            incomplete: { reason: "blocked" },
        });
        expect(hits.other).toBe(before);
        fetcher.dispose();
    });
});
