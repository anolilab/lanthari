import { describe, expect, it } from "vitest";

import type { DnsClient } from "@/lib/site-check/domain/mail.server";
import { lookupMailRecords } from "@/lib/site-check/domain/mail.server";

/** No test here touches the network: a fake client answers the DNS queries. */

const failing = (code: string): Error => Object.assign(new Error(code), { code });

interface Fake {
    asked: string[];
    client: DnsClient;
}

const fake = (answers: { mx?: Error | { exchange: string }[]; txt?: Record<string, Error | string[][]> }): Fake => {
    const asked: string[] = [];
    const client: DnsClient = {
        resolveMx: async (name) => {
            asked.push(`MX ${name}`);

            if (answers.mx instanceof Error) {
                throw answers.mx;
            }

            return answers.mx ?? [];
        },
        resolveTxt: async (name) => {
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

describe("lookupMailRecords", () => {
    it("asks only the registrable domain and its _dmarc name, and joins the chunks of a TXT record", async () => {
        const { asked, client } = fake({
            mx: [{ exchange: "mail.example.com" }],
            txt: { "_dmarc.example.com": [["v=DMARC1; p=reject"]], "example.com": [["v=spf1 include:a.example ", "-all"], ["other"]] },
        });

        await expect(lookupMailRecords("www.example.com", client)).resolves.toStrictEqual({
            dmarc: { records: ["v=DMARC1; p=reject"], status: "ok" },
            domain: "example.com",
            mx: { records: ["mail.example.com"], status: "ok" },
            spf: { records: ["v=spf1 include:a.example -all", "other"], status: "ok" },
        });
        expect(asked).toHaveLength(3);
        expect(asked).toStrictEqual(expect.arrayContaining(["MX example.com", "TXT _dmarc.example.com", "TXT example.com"]));
    });

    it("reads a name without records as an empty answer, not as a failure", async () => {
        const { client } = fake({ mx: failing("ENODATA") });

        await expect(lookupMailRecords("example.com", client)).resolves.toMatchObject({
            dmarc: { records: [], status: "ok" },
            mx: { records: [], status: "ok" },
            spf: { records: [], status: "ok" },
        });
    });

    it("reports a server failure and a timeout as failed answers without throwing", async () => {
        const { client } = fake({ mx: failing("ESERVFAIL"), txt: { example: failing("ETIMEOUT") } });
        const slow: DnsClient = {
            resolveMx: async () => new Promise(() => {}),
            resolveTxt: async () => {
                throw failing("ETIMEOUT");
            },
        };

        await expect(lookupMailRecords("example.com", client)).resolves.toMatchObject({ mx: { reason: "error", status: "failed" } });
        await expect(lookupMailRecords("example.com", slow, 20)).resolves.toMatchObject({
            mx: { reason: "timeout", status: "failed" },
            spf: { reason: "timeout", status: "failed" },
        });
    });

    describe("an empty answer", () => {
        const secondOpinion = (answers: Parameters<typeof fake>[0]): Fake => fake(answers);

        it("is asked again at the second opinion, and its records are used", async () => {
            const { client } = fake({});
            const other = secondOpinion({ mx: [{ exchange: "mx.example.com" }], txt: { "example.com": [["v=spf1 -all"]] } });

            await expect(lookupMailRecords("example.com", client, 3000, other.client)).resolves.toStrictEqual({
                dmarc: { records: [], status: "ok" },
                domain: "example.com",
                mx: { records: ["mx.example.com"], status: "ok" },
                spf: { records: ["v=spf1 -all"], status: "ok" },
            });
            expect(other.asked).toStrictEqual(expect.arrayContaining(["MX example.com", "TXT example.com", "TXT _dmarc.example.com"]));
        });

        it("stands when the second opinion agrees", async () => {
            const { client } = fake({});

            await expect(lookupMailRecords("example.com", client, 3000, fake({}).client)).resolves.toMatchObject({
                dmarc: { records: [], status: "ok" },
                spf: { records: [], status: "ok" },
            });
        });

        it("stands when the second opinion does not answer", async () => {
            const { client } = fake({});
            const broken = fake({ mx: failing("ESERVFAIL"), txt: { "example.com": failing("ETIMEOUT"), "_dmarc.example.com": failing("ESERVFAIL") } });

            await expect(lookupMailRecords("example.com", client, 3000, broken.client)).resolves.toMatchObject({
                dmarc: { records: [], status: "ok" },
                mx: { records: [], status: "ok" },
                spf: { records: [], status: "ok" },
            });
        });

        it("is not asked again when the first answer has records or failed", async () => {
            const { client } = fake({ mx: failing("ESERVFAIL"), txt: { "example.com": [["v=spf1 -all"]] } });
            const other = fake({ txt: { "example.com": [["v=spf1 +all"]] } });
            const result = await lookupMailRecords("example.com", client, 3000, other.client);

            expect(result?.spf).toStrictEqual({ records: ["v=spf1 -all"], status: "ok" });
            expect(result?.mx).toMatchObject({ status: "failed" });
            expect(other.asked).toStrictEqual(["TXT _dmarc.example.com"]);
        });

        it("is not asked again without a second opinion", async () => {
            const { asked, client } = fake({});

            await lookupMailRecords("example.com", client);

            expect(asked).toHaveLength(3);
        });
    });

    it("does not ask about an IP address, and with the system's DNS not about a reserved test domain", async () => {
        const { asked, client } = fake({});

        await expect(lookupMailRecords("93.184.216.34", client)).resolves.toBeUndefined();
        await expect(lookupMailRecords("2606:2800:220:1:248:1893:25c8:1946", client)).resolves.toBeUndefined();
        // No client: the system's DNS would be used, and a reserved name never reaches it.
        await expect(lookupMailRecords("shop.example.test")).resolves.toBeUndefined();
        await expect(lookupMailRecords("host.localhost")).resolves.toBeUndefined();
        expect(asked).toStrictEqual([]);
    });
});
