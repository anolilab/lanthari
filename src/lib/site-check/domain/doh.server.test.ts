import { describe, expect, it } from "vitest";

import { dohClient } from "@/lib/site-check/domain/doh.server";
import { createTimeline, withTimeline } from "@/lib/site-check/timeline";

/** No test here touches the network: a fake fetch answers for the two services. */

type Reply = { body: unknown; ok?: boolean } | Error;

const fakeFetch = (replies: Reply[]): { asked: string[]; fetcher: typeof fetch } => {
    const asked: string[] = [];
    const fetcher = (async (input: string | URL | Request) => {
        asked.push(String(input));

        const reply = replies.shift();

        if (reply === undefined || reply instanceof Error) {
            throw reply ?? new Error("no reply left");
        }

        return { json: async () => reply.body, ok: reply.ok ?? true } as Response;
    }) as typeof fetch;

    return { asked, fetcher };
};

const txt = (...data: string[]) => {
    return { Answer: data.map((entry) => ({ data: entry, name: "example.com", type: 16 })), Status: 0 };
};

describe("dohClient", () => {
    it("reads a TXT answer, with quoted chunks joined and unquoted text as it is", async () => {
        const { asked, fetcher } = fakeFetch([{ body: txt('"v=spf1 include:a.example " "-all"', '"other"') }]);

        await expect(dohClient(fetcher).resolveTxt("example.com")).resolves.toStrictEqual([["v=spf1 include:a.example -all"], ["other"]]);
        expect(asked).toHaveLength(1);
        expect(asked[0]).toContain("cloudflare-dns.com");
        expect(asked[0]).toContain("name=example.com");
        expect(asked[0]).toContain("type=TXT");

        const second = fakeFetch([{ body: txt("v=spf1 -all") }]);

        await expect(dohClient(second.fetcher).resolveTxt("example.com")).resolves.toStrictEqual([["v=spf1 -all"]]);
    });

    it("ignores answers of another type, such as a CNAME", async () => {
        const { fetcher } = fakeFetch([
            {
                body: {
                    Answer: [
                        { data: "alias.example.com.", type: 5 },
                        { data: '"v=spf1 -all"', type: 16 },
                    ],
                    Status: 0,
                },
            },
        ]);

        await expect(dohClient(fetcher).resolveTxt("example.com")).resolves.toStrictEqual([["v=spf1 -all"]]);
    });

    it("reads mail exchangers without the priority and the final dot", async () => {
        const { fetcher } = fakeFetch([{ body: { Answer: [{ data: "10 mx.example.com.", type: 15 }], Status: 0 } }]);

        await expect(dohClient(fetcher).resolveMx("example.com")).resolves.toStrictEqual([{ exchange: "mx.example.com" }]);
    });

    it("gives an empty list for a name without records and an ENOTFOUND for one that does not exist", async () => {
        await expect(dohClient(fakeFetch([{ body: { Status: 0 } }]).fetcher).resolveTxt("example.com")).resolves.toStrictEqual([]);
        await expect(dohClient(fakeFetch([{ body: { Status: 3 } }]).fetcher).resolveTxt("example.com")).rejects.toMatchObject({ code: "ENOTFOUND" });
    });

    it("asks the second service when the first failed, and fails when both did", async () => {
        const { asked, fetcher } = fakeFetch([new Error("down"), { body: txt('"v=spf1 -all"') }]);

        await expect(dohClient(fetcher).resolveTxt("example.com")).resolves.toStrictEqual([["v=spf1 -all"]]);
        expect(asked[1]).toContain("dns.google");

        await expect(dohClient(fakeFetch([new Error("down"), { body: {}, ok: false }]).fetcher).resolveTxt("example.com")).rejects.toMatchObject({
            code: "EHTTP",
        });
        await expect(dohClient(fakeFetch([{ body: { Status: 2 } }, { body: { Status: 2 } }]).fetcher).resolveTxt("example.com")).rejects.toMatchObject({
            code: "ESERVFAIL",
        });
    });

    it("does not ask the second service for a name that does not exist", async () => {
        const { asked, fetcher } = fakeFetch([{ body: { Status: 3 } }, { body: txt('"v=spf1 -all"') }]);

        await expect(dohClient(fetcher).resolveTxt("example.com")).rejects.toMatchObject({ code: "ENOTFOUND" });
        expect(asked).toHaveLength(1);
    });
});

describe("what the engine notes of the second opinion", () => {
    const noted = async (replies: Reply[]) => {
        const timeline = createTimeline({ rss: () => 0 });

        await withTimeline(timeline, async () =>
            dohClient(fakeFetch(replies).fetcher)
                .resolveTxt("example.com")
                .catch(() => []),
        );

        return timeline.read().counts;
    };

    it("counts the question and the service that answered, as fixed names and never the name asked", async () => {
        await expect(noted([{ body: txt("v=spf1 -all") }])).resolves.toStrictEqual({ "doh-answered:cloudflare": 1, "doh-asked": 1 });
    });

    it("counts the service that failed, and the one that answered after it", async () => {
        await expect(noted([new Error("down"), { body: txt("v=spf1 -all") }])).resolves.toStrictEqual({
            "doh-answered:google": 1,
            "doh-asked": 1,
            "doh-failed:cloudflare": 1,
        });
    });

    it("counts that no service answered", async () => {
        await expect(noted([new Error("down"), new Error("down")])).resolves.toStrictEqual({
            "doh-asked": 1,
            "doh-failed:cloudflare": 1,
            "doh-failed:google": 1,
        });
    });
});
