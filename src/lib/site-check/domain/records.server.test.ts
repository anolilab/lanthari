import { describe, expect, it } from "vitest";

import { dohClient } from "@/lib/site-check/domain/doh.server";
import type { DnsClient, DsRecord } from "@/lib/site-check/domain/mail.server";
import { lookupDomainRecords } from "@/lib/site-check/domain/records.server";

/** No test here touches the network: a fake client answers the DNS queries. */

const failing = (code: string): Error => Object.assign(new Error(code), { code });

interface Answers {
    caa?: Record<string, Error | string[]>;
    ds?: Error | DsRecord[];
    txt?: Record<string, Error | string[][]>;
}

interface Fake {
    asked: string[];
    client: DnsClient;
}

const fake = (answers: Answers, withCaa = true): Fake => {
    const asked: string[] = [];
    const client: DnsClient = {
        ...(withCaa && {
            resolveCaa: async (name: string) => {
                asked.push(`CAA ${name}`);

                const answer = answers.caa?.[name];

                if (answer instanceof Error) {
                    throw answer;
                }

                if (answer === undefined) {
                    throw failing("ENODATA");
                }

                return answer;
            },
        }),
        resolveDs: async (name: string) => {
            asked.push(`DS ${name}`);

            if (answers.ds instanceof Error) {
                throw answers.ds;
            }

            return answers.ds ?? [];
        },
        resolveMx: async () => [],
        resolveTxt: async (name: string) => {
            asked.push(`TXT ${name}`);

            const answer = answers.txt?.[name];

            if (answer instanceof Error) {
                throw answer;
            }

            if (answer === undefined) {
                throw failing("ENODATA");
            }

            return answer;
        },
    };

    return { asked, client };
};

/** A second opinion that never has a CAA or TXT record but answers the DS query of the test. */
const dsOnly = (ds: DsRecord[] | Error): DnsClient => fake({ ds }).client;

describe("lookupDomainRecords", () => {
    it("asks CAA from the host up to the registrable domain, TXT only at the domain, and reads the DS records from the second client", async () => {
        const { asked, client } = fake({
            caa: { "example.com": ['0 issue "ca.example"'] },
            txt: { "_mta-sts.example.com": [["v=STSv1; id=1"]], "_smtp._tls.example.com": [["v=TLSRPTv1; rua=mailto:t@example.com"]] },
        });

        await expect(lookupDomainRecords("www.example.com", client, 1000, dsOnly([{ algorithm: 13, digestType: 2 }]))).resolves.toStrictEqual({
            caa: { records: ['0 issue "ca.example"'], status: "ok" },
            dnssec: { algorithms: [13], digestTypes: [2], signed: true, status: "ok" },
            domain: "example.com",
            mtaSts: { records: ["v=STSv1; id=1"], status: "ok" },
            tlsRpt: { records: ["v=TLSRPTv1; rua=mailto:t@example.com"], status: "ok" },
        });
        expect(asked.filter((entry) => entry.startsWith("CAA"))).toStrictEqual(["CAA www.example.com", "CAA example.com"]);
        expect(asked.filter((entry) => entry.startsWith("TXT")).sort()).toStrictEqual(["TXT _mta-sts.example.com", "TXT _smtp._tls.example.com"]);
        expect(asked.some((entry) => entry.startsWith("DS"))).toBe(false);
    });

    it("leaves out the DS query only when `dsLookup` is false, and says it was not asked", async () => {
        const { asked, client } = fake({ caa: { "example.com": ['0 issue "ca.example"'] } });
        const second = fake({ ds: [{ algorithm: 13, digestType: 2 }] });
        const records = await lookupDomainRecords("example.com", client, 1000, second.client, { dsLookup: false });

        expect(records?.dnssec).toStrictEqual({ status: "not-asked" });
        expect(second.asked.filter((entry) => entry.startsWith("DS"))).toStrictEqual([]);
        expect(asked.filter((entry) => entry.startsWith("CAA"))).toStrictEqual(["CAA example.com"]);
    });

    it("says nothing about DNSSEC when the second client could not be asked for DS records at all", async () => {
        const { client } = fake({});
        const records = await lookupDomainRecords("example.com", client, 1000, undefined, { dsLookup: false });

        expect(records).not.toHaveProperty("dnssec");
    });

    it("asks every label between host and domain and takes the record of the nearest name that has one", async () => {
        const { asked, client } = fake({ caa: { "shop.example.co.uk": ['0 issue "ca.example"'] } });
        const records = await lookupDomainRecords("a.shop.example.co.uk", client);

        expect(records?.caa).toStrictEqual({ records: ['0 issue "ca.example"'], status: "ok" });
        expect(records?.domain).toBe("example.co.uk");
        expect(asked.filter((entry) => entry.startsWith("CAA"))).toStrictEqual(["CAA a.shop.example.co.uk", "CAA shop.example.co.uk", "CAA example.co.uk"]);
    });

    it("asks all the CAA names before any answer comes, so a resolver that never answers costs one timeout and not one per name", async () => {
        const asked: string[] = [];
        const client: DnsClient = {
            resolveCaa: async (name) => {
                asked.push(name);

                return new Promise<never>(() => {});
            },
            resolveMx: async () => [],
            resolveTxt: async () => [],
        };
        const pending = lookupDomainRecords("a.b.example.com", client, 50);

        await new Promise((resolve) => {
            setImmediate(resolve);
        });

        expect(asked).toStrictEqual(["a.b.example.com", "b.example.com", "example.com"]);
        expect((await pending)?.caa).toStrictEqual({ reason: "timeout", status: "failed" });
    });

    it("does not ask the MTA-STS and TLS-RPT names for a domain without mail exchangers", async () => {
        const { asked, client } = fake({});
        const records = await lookupDomainRecords("example.com", client, 1000, undefined, { mailTransport: false });

        expect(asked.filter((entry) => entry.startsWith("TXT"))).toStrictEqual([]);
        expect(records).toStrictEqual({ caa: { records: [], status: "ok" }, domain: "example.com" });
    });

    it("gives an empty CAA answer when every name on the way has none (NODATA is an answer)", async () => {
        const records = await lookupDomainRecords("www.example.com", fake({}).client);

        expect(records?.caa).toStrictEqual({ records: [], status: "ok" });
    });

    it("reports a CAA climb that failed on one name and found nothing as failed, never as empty", async () => {
        const records = await lookupDomainRecords("www.example.com", fake({ caa: { "www.example.com": failing("ESERVFAIL") } }).client);

        expect(records?.caa).toStrictEqual({ reason: "error", status: "failed" });
    });

    it("reports a timeout as failed with its reason", async () => {
        const records = await lookupDomainRecords("example.com", fake({ caa: { "example.com": failing("ETIMEOUT") } }).client);

        expect(records?.caa).toStrictEqual({ reason: "timeout", status: "failed" });
    });

    it("keeps a record found above a name that failed", async () => {
        const records = await lookupDomainRecords(
            "www.example.com",
            fake({ caa: { "example.com": ['0 issue "ca.example"'], "www.example.com": failing("ESERVFAIL") } }).client,
        );

        expect(records?.caa).toStrictEqual({ records: ['0 issue "ca.example"'], status: "ok" });
    });

    it("asks the second opinion about the registrable domain only, and uses its CAA records when the climb was empty", async () => {
        const second = fake({ caa: { "example.com": ['0 issue "other.example"'] } });
        const records = await lookupDomainRecords("www.example.com", fake({}).client, 1000, second.client);

        expect(records?.caa).toStrictEqual({ records: ['0 issue "other.example"'], status: "ok" });
        expect(second.asked.filter((entry) => entry.startsWith("CAA"))).toStrictEqual(["CAA example.com"]);
    });

    it("keeps a failed climb when the second opinion has no record either", async () => {
        const records = await lookupDomainRecords("example.com", fake({ caa: { "example.com": failing("ESERVFAIL") } }).client, 1000, fake({}).client);

        expect(records?.caa).toStrictEqual({ reason: "error", status: "failed" });
    });

    it("leaves CAA out when the client cannot ask for it, and DNSSEC out when no second client can ask for DS", async () => {
        const records = await lookupDomainRecords("example.com", fake({}, false).client);

        expect(records).toStrictEqual({ domain: "example.com", mtaSts: { records: [], status: "ok" }, tlsRpt: { records: [], status: "ok" } });
    });

    it("reads no DS record as unsigned, and a failing DS lookup as failed", async () => {
        const none = await lookupDomainRecords("example.com", fake({}).client, 1000, dsOnly([]));
        const failed = await lookupDomainRecords("example.com", fake({}).client, 1000, dsOnly(failing("ESERVFAIL")));

        expect(none?.dnssec).toStrictEqual({ algorithms: [], digestTypes: [], signed: false, status: "ok" });
        expect(failed?.dnssec).toStrictEqual({ reason: "error", status: "failed" });
    });

    it("counts a DS record whose text could not be read as signed, without an algorithm", async () => {
        const records = await lookupDomainRecords("example.com", fake({}).client, 1000, dsOnly([{}, { algorithm: 8, digestType: 2 }]));

        expect(records?.dnssec).toStrictEqual({ algorithms: [8], digestTypes: [2], signed: true, status: "ok" });
    });

    it("gives no lookup for an IP address, a reserved test name with the system's DNS, or a site on a shared hosting suffix", async () => {
        const { asked, client } = fake({});

        await expect(lookupDomainRecords("203.0.113.5", client)).resolves.toBeUndefined();
        await expect(lookupDomainRecords("site.netlify.app", client)).resolves.toBeUndefined();
        await expect(lookupDomainRecords("example.test")).resolves.toBeUndefined();
        expect(asked).toStrictEqual([]);
    });
});

describe("dohClient DS and CAA", () => {
    const respond = (body: unknown) => async (): Promise<Response> => Response.json(body);

    it("reads DS records in the presentation form and in the generic form of RFC 3597", async () => {
        const client = dohClient(
            respond({
                AD: true,
                Answer: [
                    { data: "2371 13 2 ABCDEF0123", type: 43 },
                    { data: "\\# 8 094c0801deadbeef", type: 43 },
                    { data: "garbage", type: 43 },
                    { data: "ignored", type: 16 },
                ],
                Status: 0,
            }),
        );

        await expect(client.resolveDs?.("example.com")).resolves.toStrictEqual([{ algorithm: 13, digestType: 2 }, { algorithm: 8, digestType: 1 }, {}]);
    });

    it("reads no Answer as no DS record, and a name that does not exist or a SERVFAIL as a failure", async () => {
        await expect(dohClient(respond({ Status: 0 })).resolveDs?.("example.com")).resolves.toStrictEqual([]);
        await expect(dohClient(respond({ Status: 3 })).resolveDs?.("example.com")).rejects.toMatchObject({ code: "EBADRESP" });
        await expect(dohClient(respond({ Status: 2 })).resolveDs?.("example.com")).rejects.toMatchObject({ code: "ESERVFAIL" });
    });

    it("sends the type and the name only, and reads CAA records", async () => {
        const urls: string[] = [];
        const client = dohClient(async (input) => {
            urls.push(String(input));

            return Response.json({ Answer: [{ data: '0 issue "ca.example"', type: 257 }], Status: 0 });
        });

        await expect(client.resolveCaa?.("example.com")).resolves.toStrictEqual(['0 issue "ca.example"']);
        expect(urls).toStrictEqual(["https://cloudflare-dns.com/dns-query?name=example.com&type=CAA"]);
    });
});
