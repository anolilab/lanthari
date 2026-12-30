import { describe, expect, it, vi } from "vitest";

import { sign } from "../../lunora/lib/signing";
import { handleUnsubscribe, PURPOSE, REPORT_COPY, REPORT_PURPOSE, unsubscribeUrl } from "../../lunora/lib/unsubscribe";

const SECRET = "s3cret";
const link = async (email = "a@example.de", extra = ""): Promise<string> => {
    const sig = await sign(SECRET, PURPOSE, "org1", "site1", email);

    return `https://app.example/unsubscribe?${new URLSearchParams({ e: email, l: "de", o: "org1", s: "site1", sig })}${extra}`;
};

const form = (url: string): string => new URL(url).searchParams.toString();

describe("unsubscribeUrl", () => {
    it("builds the link handleUnsubscribe verifies, one path for each kind of mail", async () => {
        const remove = vi.fn(async () => true);
        const alert = await unsubscribeUrl(SECRET, "https://app.example", PURPOSE, { e: "a@example.de", l: "de", o: "org1", s: "site1" });
        const report = await unsubscribeUrl(SECRET, "https://app.example", REPORT_PURPOSE, { e: "a@example.de", l: "en", o: "org1", s: "site1" });

        expect(new URL(alert).pathname).toBe("/unsubscribe");
        expect(new URL(report).pathname).toBe("/unsubscribe/report");
        expect((await handleUnsubscribe(new Request(alert), { remove, secret: SECRET })).status).toBe(200);
        expect((await handleUnsubscribe(new Request(report), { purpose: REPORT_PURPOSE, remove, secret: SECRET })).status).toBe(200);
        // A link of one kind is no link of the other.
        expect((await handleUnsubscribe(new Request(report), { remove, secret: SECRET })).status).toBe(400);
    });
});

describe("unsubscribe link", () => {
    it("a GET only asks for confirmation and changes nothing", async () => {
        const remove = vi.fn(async () => true);
        const response = await handleUnsubscribe(new Request(await link()), { remove, secret: SECRET });
        const html = await response.text();

        expect(response.status).toBe(200);
        expect(html).toContain("Abbestellen");
        expect(html).toContain("a@example.de");
        expect(remove).not.toHaveBeenCalled();
    });

    it("the POST removes exactly the address the link names", async () => {
        const remove = vi.fn(async () => true);
        const url = await link();
        const response = await handleUnsubscribe(new Request(url, { body: form(url), headers: { "content-type": "application/x-www-form-urlencoded" }, method: "POST" }), { remove, secret: SECRET });

        expect(response.status).toBe(200);
        expect(remove).toHaveBeenCalledWith("org1", "site1", "a@example.de");
    });

    it("a tampered link does nothing: another address, another site, a wrong or missing signature", async () => {
        const remove = vi.fn(async () => true);
        const good = new URL(await link());

        for (const mutate of [(p: URLSearchParams) => p.set("e", "b@example.de"), (p: URLSearchParams) => p.set("s", "site2"), (p: URLSearchParams) => p.set("o", "org2"), (p: URLSearchParams) => p.set("sig", "00"), (p: URLSearchParams) => p.delete("sig")]) {
            const params = new URLSearchParams(good.searchParams);

            mutate(params);

            const response = await handleUnsubscribe(new Request(`https://app.example/unsubscribe?${params}`, { body: params.toString(), method: "POST" }), { remove, secret: SECRET });

            expect(response.status).toBe(400);
        }

        expect(remove).not.toHaveBeenCalled();
    });

    it("escapes the address it shows", async () => {
        const evil = `"><script>x</script>@example.de`;
        const html = await (await handleUnsubscribe(new Request(await link(evil)), { remove: async () => true, secret: SECRET })).text();

        expect(html).not.toContain("<script>x");
        expect(html).toContain("&lt;script&gt;");
    });

    it("the monthly report's link says the report is stopped, in both languages; the alert link keeps its words", async () => {
        for (const locale of ["de", "en"] as const) {
            const sig = await sign(SECRET, REPORT_PURPOSE, "org1", "site1", "a@example.de");
            const params = new URLSearchParams({ e: "a@example.de", l: locale, o: "org1", s: "site1", sig });
            const deps = { copy: REPORT_COPY, purpose: REPORT_PURPOSE, remove: async () => true, secret: SECRET };
            const asked = await (await handleUnsubscribe(new Request(`https://app.example/unsubscribe/report?${params}`), deps)).text();
            const done = await (await handleUnsubscribe(new Request(`https://app.example/unsubscribe/report?${params}`, { body: params.toString(), method: "POST" }), deps)).text();
            const word = locale === "de" ? "Monatsbericht" : "monthly report";

            expect(asked, locale).toContain(word);
            expect(done, locale).toContain(word);
            expect(done, locale).not.toContain(locale === "de" ? "keine Meldungen mehr" : "no longer get messages");
        }

        const alert = await (await handleUnsubscribe(new Request(await link(), { body: form(await link()), method: "POST" }), { remove: async () => true, secret: SECRET })).text();

        expect(alert).toContain("keine Meldungen mehr");
    });
});
