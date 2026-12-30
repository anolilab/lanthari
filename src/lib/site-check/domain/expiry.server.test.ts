import { beforeEach, describe, expect, it } from "vitest";

import type { JsonFetch } from "@/lib/site-check/domain/expiry.server";
import { BOOTSTRAP_URL, lookupDomainExpiry, resetBootstrapCache } from "@/lib/site-check/domain/expiry.server";
import type { Transport, TransportResponse } from "@/lib/site-check/fetch.server";

/** No test here touches the network: a fake answers the IANA bootstrap file and the RDAP query. */

const BOOTSTRAP = {
    services: [
        [["com", "es", "net", "uk"], ["https://rdap.registry.example/"]],
        [["org"], [["http", "insecure.example/"].join("://")]],
    ],
};

interface Fake {
    calls: string[];
    fetchJson: JsonFetch;
}

const fake = (domain: unknown): Fake => {
    const calls: string[] = [];
    const fetchJson: JsonFetch = async (url) => {
        calls.push(url);

        if (url === BOOTSTRAP_URL) {
            return BOOTSTRAP;
        }

        if (domain instanceof Error) {
            throw domain;
        }

        return domain;
    };

    return { calls, fetchJson };
};

describe("lookupDomainExpiry", () => {
    beforeEach(() => {
        resetBootstrapCache();
    });

    it("reads the expiration event of the registry's answer", async () => {
        const { calls, fetchJson } = fake({
            events: [
                { eventAction: "registration", eventDate: "2010-01-01T00:00:00Z" },
                { eventAction: "expiration", eventDate: "2027-03-04T10:00:00Z" },
            ],
        });

        await expect(lookupDomainExpiry("www.example.com", { fetchJson })).resolves.toStrictEqual({
            domain: "example.com",
            expiresOn: "2027-03-04T10:00:00.000Z",
            status: "found",
        });
        expect(calls).toStrictEqual([BOOTSTRAP_URL, "https://rdap.registry.example/domain/example.com"]);
    });

    it("asks for the registrable domain under a suffix of several labels, not for the suffix", async () => {
        const { calls, fetchJson } = fake({ events: [{ eventAction: "expiration", eventDate: "2027-03-04T10:00:00Z" }] });

        await expect(lookupDomainExpiry("shop.example.co.uk", { fetchJson })).resolves.toMatchObject({ domain: "example.co.uk", status: "found" });
        await expect(lookupDomainExpiry("blog.uni-x.de", { fetchJson })).resolves.toStrictEqual({ domain: "uni-x.de", status: "no-date" });
        expect(calls).toStrictEqual([BOOTSTRAP_URL, "https://rdap.registry.example/domain/example.co.uk"]);
    });

    it("asks for the domain under a suffix a fixed list of second-level labels does not know (`nom.es`), not for `nom.es`", async () => {
        const { calls, fetchJson } = fake({ events: [{ eventAction: "expiration", eventDate: "2027-03-04T10:00:00Z" }] });

        await expect(lookupDomainExpiry("x.example.nom.es", { fetchJson })).resolves.toMatchObject({ domain: "example.nom.es", status: "found" });
        expect(calls).toStrictEqual([BOOTSTRAP_URL, "https://rdap.registry.example/domain/example.nom.es"]);
    });

    it("asks nothing about a suffix of several labels whose last label has no service, and names the registrable domain", async () => {
        const { calls, fetchJson } = fake({});

        await expect(lookupDomainExpiry("www.example.com.au", { fetchJson })).resolves.toStrictEqual({ domain: "example.com.au", status: "no-date" });
        expect(calls).toStrictEqual([BOOTSTRAP_URL]);
    });

    it("asks no registry about a name under a shared suffix: its date would be the provider's", async () => {
        const { calls, fetchJson } = fake({ events: [{ eventAction: "expiration", eventDate: "2027-03-04T10:00:00Z" }] });

        await expect(lookupDomainExpiry("www.site.netlify.app", { fetchJson })).resolves.toStrictEqual({ domain: "site.netlify.app", status: "no-date" });
        await expect(lookupDomainExpiry("user.github.io", { fetchJson })).resolves.toStrictEqual({ domain: "user.github.io", status: "no-date" });
        expect(calls).toStrictEqual([]);
    });

    it("asks for the registrable domain, not the host, when a label ends in a hyphen", async () => {
        const { calls, fetchJson } = fake({ events: [{ eventAction: "expiration", eventDate: "2027-03-04T10:00:00Z" }] });

        await expect(lookupDomainExpiry("x-.shop.example.co.uk", { fetchJson })).resolves.toMatchObject({ domain: "example.co.uk", status: "found" });
        expect(calls).toStrictEqual([BOOTSTRAP_URL, "https://rdap.registry.example/domain/example.co.uk"]);
    });

    it("reads a name in Unicode as its punycode form for the registry", async () => {
        const { calls, fetchJson } = fake({ events: [{ eventAction: "expiration", eventDate: "2027-03-04T10:00:00Z" }] });

        await expect(lookupDomainExpiry("www.müller.com", { fetchJson })).resolves.toMatchObject({ domain: "xn--mller-kva.com", status: "found" });
        expect(calls).toStrictEqual([BOOTSTRAP_URL, "https://rdap.registry.example/domain/xn--mller-kva.com"]);
    });

    it("gives no date when the answer has no expiration event", async () => {
        const { fetchJson } = fake({ events: [{ eventAction: "registration", eventDate: "2010-01-01T00:00:00Z" }] });

        await expect(lookupDomainExpiry("example.com", { fetchJson })).resolves.toStrictEqual({ domain: "example.com", status: "no-date" });
    });

    it("gives no date for a top-level domain without an RDAP service, such as .de, and asks the registry nothing", async () => {
        const { calls, fetchJson } = fake({});

        await expect(lookupDomainExpiry("example.de", { fetchJson })).resolves.toStrictEqual({ domain: "example.de", status: "no-date" });
        expect(calls).toStrictEqual([BOOTSTRAP_URL]);
    });

    it("ignores a service that is not reached over https", async () => {
        const { calls, fetchJson } = fake({});

        await expect(lookupDomainExpiry("example.org", { fetchJson })).resolves.toStrictEqual({ domain: "example.org", status: "no-date" });
        expect(calls).toStrictEqual([BOOTSTRAP_URL]);
    });

    it("reports a timeout without throwing, even when the fetch ignores its signal", async () => {
        const fetchJson: JsonFetch = async () =>
            new Promise(() => {
                /* never answers */
            });

        await expect(lookupDomainExpiry("example.com", { deadlineMs: 20, fetchJson })).resolves.toStrictEqual({
            domain: "example.com",
            reason: "timeout",
            status: "failed",
        });
    });

    it("reports an error without throwing", async () => {
        const { fetchJson } = fake(new Error("status 500"));

        await expect(lookupDomainExpiry("example.com", { fetchJson })).resolves.toStrictEqual({ domain: "example.com", reason: "error", status: "failed" });
    });

    it("keeps the bootstrap for a day", async () => {
        const { calls, fetchJson } = fake({ events: [] });

        await lookupDomainExpiry("one.example.com", { fetchJson }, 1000);
        await lookupDomainExpiry("two.example.net", { fetchJson }, 2000);

        expect(calls.filter((url) => url === BOOTSTRAP_URL)).toHaveLength(1);

        await lookupDomainExpiry("three.example.com", { fetchJson }, 25 * 60 * 60 * 1000);

        expect(calls.filter((url) => url === BOOTSTRAP_URL)).toHaveLength(2);
    });
});

/** The network layer as a double: a table of answers by URL. A URL not in the table is a test failure, not a request. */

const RDAP_TYPE = "application/rdap+json";
const EXPIRING = JSON.stringify({ events: [{ eventAction: "expiration", eventDate: "2027-03-04T10:00:00Z" }] });
const FAILED = { domain: "example.com", reason: "error", status: "failed" };
const BOOTSTRAP_TEXT = JSON.stringify(BOOTSTRAP);

const answer = (status: number, headers: Record<string, string>, body = ""): TransportResponse => {
    return {
        body: (async function* () {
            yield Buffer.from(body);
        })(),
        headers,
        status,
    };
};

const json = (body: string, type = "application/json"): TransportResponse => answer(200, { "content-type": type }, body);
const redirect = (location: string, status = 302): TransportResponse => answer(status, { location });

interface Wire {
    calls: string[];
    transport: Transport;
}

const wire = (table: Record<string, () => TransportResponse>): Wire => {
    const calls: string[] = [];
    const transport: Transport = async ({ url }) => {
        calls.push(url.href);

        const respond = table[url.href];

        if (respond === undefined) {
            throw new Error(`unexpected request to ${url.href}`);
        }

        return respond();
    };

    return { calls, transport };
};

const REGISTRY = "https://rdap.registry.example/domain/example.com";

const registry = (answerFor: () => TransportResponse): Record<string, () => TransportResponse> => {
    return { [BOOTSTRAP_URL]: () => json(BOOTSTRAP_TEXT), [REGISTRY]: answerFor };
};

describe("lookupDomainExpiry over the transport", () => {
    beforeEach(() => {
        resetBootstrapCache();
    });

    it("reads an RDAP answer with the RDAP content type, charset and all", async () => {
        const { transport } = wire(registry(() => json(EXPIRING, `${RDAP_TYPE}; charset=utf-8`)));

        await expect(lookupDomainExpiry("example.com", { transport })).resolves.toStrictEqual({
            domain: "example.com",
            expiresOn: "2027-03-04T10:00:00.000Z",
            status: "found",
        });
    });

    it("follows a redirect to another https address of the registry", async () => {
        const { calls, transport } = wire({
            ...registry(() => redirect("https://rdap-2.registry.example/domain/example.com", 301)),
            "https://rdap-2.registry.example/domain/example.com": () => json(EXPIRING, RDAP_TYPE),
        });

        await expect(lookupDomainExpiry("example.com", { transport })).resolves.toMatchObject({ status: "found" });
        expect(calls).toStrictEqual([BOOTSTRAP_URL, REGISTRY, "https://rdap-2.registry.example/domain/example.com"]);
    });

    it("follows up to three redirects and refuses a longer chain", async () => {
        const hop = (n: number): string => `https://hop${String(n)}.registry.example/domain/example.com`;
        const chain = (length: number): Wire =>
            wire({
                ...registry(() => redirect(hop(1))),
                ...Object.fromEntries(
                    Array.from({ length: 5 }, (_, index) => [hop(index + 1), () => (index + 1 < length ? redirect(hop(index + 2)) : json(EXPIRING))]),
                ),
            });

        const three = chain(3);

        await expect(lookupDomainExpiry("example.com", { transport: three.transport })).resolves.toMatchObject({ status: "found" });
        // The registry's own redirect and two more: three redirects in all.
        expect(three.calls).toStrictEqual([BOOTSTRAP_URL, REGISTRY, hop(1), hop(2), hop(3)]);

        resetBootstrapCache();

        const four = chain(4);

        await expect(lookupDomainExpiry("example.com", { transport: four.transport })).resolves.toStrictEqual(FAILED);
        expect(four.calls).toStrictEqual([BOOTSTRAP_URL, REGISTRY, hop(1), hop(2), hop(3)]);
    });

    it.each([
        ["a plain-http metadata address", ["http", "169.254.169.254/latest/meta-data/"].join("://")],
        ["an https metadata address", "https://169.254.169.254/latest/meta-data/"],
        ["a private IPv4 address", "https://10.0.0.5/domain/example.com"],
        ["a loopback IPv4 address", "https://127.0.0.1/domain/example.com"],
        ["a loopback IPv6 address", "https://[::1]/domain/example.com"],
        ["a private IPv6 address", "https://[fd00::1]/domain/example.com"],
        ["an IPv4-mapped IPv6 address", "https://[::ffff:10.0.0.5]/domain/example.com"],
        ["localhost", "https://localhost/domain/example.com"],
        ["a plain-http name", ["http", "rdap.elsewhere.example/domain/example.com"].join("://")],
        ["another port", "https://rdap.elsewhere.example:8443/domain/example.com"],
        ["credentials", "https://user:secret@rdap.elsewhere.example/domain/example.com"],
    ])("refuses a redirect to %s and never sends it", async (_name, target) => {
        const { calls, transport } = wire(registry(() => redirect(target)));

        await expect(lookupDomainExpiry("example.com", { transport })).resolves.toStrictEqual(FAILED);
        expect(calls).toStrictEqual([BOOTSTRAP_URL, REGISTRY]);
    });

    it("refuses a redirect from the bootstrap file to a private address", async () => {
        const { calls, transport } = wire({ [BOOTSTRAP_URL]: () => redirect("https://10.0.0.5/dns.json") });

        await expect(lookupDomainExpiry("example.com", { transport })).resolves.toStrictEqual(FAILED);
        expect(calls).toStrictEqual([BOOTSTRAP_URL]);
    });

    it("refuses an answer that is not JSON by its content type, without parsing it", async () => {
        const { transport } = wire(registry(() => json(EXPIRING, "text/html; charset=utf-8")));

        await expect(lookupDomainExpiry("example.com", { transport })).resolves.toStrictEqual(FAILED);
    });

    it("refuses an answer without a content type", async () => {
        const { transport } = wire(registry(() => answer(200, {}, EXPIRING)));

        await expect(lookupDomainExpiry("example.com", { transport })).resolves.toStrictEqual(FAILED);
    });

    it("refuses an error status and a body over the cap", async () => {
        const status = wire(registry(() => answer(503, { "content-type": RDAP_TYPE }, EXPIRING)));

        await expect(lookupDomainExpiry("example.com", { transport: status.transport })).resolves.toStrictEqual(FAILED);

        resetBootstrapCache();

        const big = wire(registry(() => json(JSON.stringify({ events: [], padding: "x".repeat(600 * 1024) }), RDAP_TYPE)));

        await expect(lookupDomainExpiry("example.com", { transport: big.transport })).resolves.toStrictEqual(FAILED);
    });

    it("connects only to public addresses when it uses its own sockets", async () => {
        const resolved: string[] = [];
        const resolve = async (hostname: string) => {
            resolved.push(hostname);

            return [{ address: "10.0.0.5", family: 4 }];
        };

        await expect(lookupDomainExpiry("example.com", { resolve })).resolves.toStrictEqual(FAILED);
        expect(resolved).toStrictEqual(["data.iana.org"]);
    });
});

describe("the bootstrap cache", () => {
    beforeEach(() => {
        resetBootstrapCache();
    });

    it("does not ask again for a minute after the bootstrap failed", async () => {
        const calls: string[] = [];
        const fetchJson: JsonFetch = async (url) => {
            calls.push(url);

            throw new Error("status 503");
        };

        await expect(lookupDomainExpiry("one.example.com", { fetchJson }, 1000)).resolves.toStrictEqual({
            domain: "example.com",
            reason: "error",
            status: "failed",
        });
        await expect(lookupDomainExpiry("two.example.net", { fetchJson }, 30_000)).resolves.toStrictEqual({
            domain: "example.net",
            reason: "error",
            status: "failed",
        });

        expect(calls).toStrictEqual([BOOTSTRAP_URL]);

        await lookupDomainExpiry("three.example.com", { fetchJson }, 61_001);

        expect(calls).toStrictEqual([BOOTSTRAP_URL, BOOTSTRAP_URL]);
    });

    it("forgets a failure once the bootstrap loads", async () => {
        let fail = true;
        const calls: string[] = [];
        const fetchJson: JsonFetch = async (url) => {
            calls.push(url);

            if (url !== BOOTSTRAP_URL) {
                return { events: [] };
            }

            if (fail) {
                throw new Error("status 503");
            }

            return BOOTSTRAP;
        };

        await lookupDomainExpiry("example.com", { fetchJson }, 1000);

        fail = false;

        await expect(lookupDomainExpiry("example.com", { fetchJson }, 70_000)).resolves.toStrictEqual({ domain: "example.com", status: "no-date" });
        await lookupDomainExpiry("example.com", { fetchJson }, 70_001);

        expect(calls.filter((url) => url === BOOTSTRAP_URL)).toHaveLength(2);
    });

    it("shares one bootstrap request between lookups that run at the same time", async () => {
        const calls: string[] = [];
        let release: () => void = () => {};
        const gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        const fetchJson: JsonFetch = async (url) => {
            calls.push(url);

            if (url === BOOTSTRAP_URL) {
                await gate;

                return BOOTSTRAP;
            }

            return { events: [{ eventAction: "expiration", eventDate: "2027-03-04T10:00:00Z" }] };
        };

        const lookups = Promise.all([
            lookupDomainExpiry("one.example.com", { fetchJson }),
            lookupDomainExpiry("two.example.net", { fetchJson }),
            lookupDomainExpiry("three.example.com", { fetchJson }),
        ]);

        release();

        const results = await lookups;

        expect(results.map((result) => result.status)).toStrictEqual(["found", "found", "found"]);
        expect(calls.filter((url) => url === BOOTSTRAP_URL)).toHaveLength(1);
    });
});
