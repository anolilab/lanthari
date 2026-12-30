import { describe, expect, it } from "vitest";

import { classifyAiFile } from "@/lib/site-check/probe/ai-files";

const answer = (body: string, status = 200, headers: Record<string, string> = { "content-type": "text/plain" }, truncated = false) => {
    return { bytes: Buffer.from(body), headers, status, truncated };
};

const LLMS = "# Beispiel\n\n> Kurz.\n\n## Seiten\n\n- [Start](https://example.test/): Die Seite\n";
const SOFT = Buffer.from("<!doctype html><html><head><title>Nicht gefunden</title></head>");

describe("the llms.txt", () => {
    it("is found when it starts with a level 1 heading", () => {
        expect(classifyAiFile("llms-txt", answer(LLMS))).toStrictEqual({ outcome: "found" });
        expect(classifyAiFile("llms-txt", answer(`\uFEFF${LLMS}`))).toStrictEqual({ outcome: "found" });
    });

    it("is broken when it shows signs of the format and does not start with the heading", () => {
        expect(classifyAiFile("llms-txt", answer("Willkommen\n\n## Seiten\n\n- [Start](https://example.test/)\n"))).toStrictEqual({
            facts: { broken: true },
            outcome: "found",
        });
    });

    it("is no file when it is an HTML page, the site's page for an address that does not exist, or a plain text without the format", () => {
        expect(classifyAiFile("llms-txt", answer("<!doctype html><title>x</title>", 200, { "content-type": "text/html" }))).toStrictEqual({
            outcome: "absent",
        });
        expect(
            classifyAiFile(
                "llms-txt",
                answer("<!doctype html><html><head><title>Nicht gefunden</title></head><body>", 200, { "content-type": "text/plain" }),
                SOFT,
            ),
        ).toStrictEqual({ outcome: "absent" });
        expect(classifyAiFile("llms-txt", answer("Not found", 200))).toStrictEqual({ outcome: "absent" });
        expect(classifyAiFile("llms-txt", answer("", 404))).toStrictEqual({ outcome: "absent" });
        expect(classifyAiFile("llms-txt", answer("{}", 200, { "content-type": "application/json" }))).toStrictEqual({ outcome: "absent" });
    });

    it("is not tested when the answer is a refusal, a limit, a challenge, a server error or a redirect", () => {
        expect(classifyAiFile("llms-txt", answer("", 403))).toMatchObject({ outcome: "not-tested", reason: "access-refused" });
        expect(classifyAiFile("llms-txt", answer("", 429))).toMatchObject({ outcome: "not-tested", reason: "rate-limited" });
        expect(classifyAiFile("llms-txt", answer("", 503, { "retry-after": "5" }))).toMatchObject({ outcome: "not-tested", reason: "rate-limited" });
        expect(classifyAiFile("llms-txt", answer("", 200, { "cf-mitigated": "challenge" }))).toMatchObject({ outcome: "not-tested", reason: "challenge-page" });
        expect(classifyAiFile("llms-txt", answer("", 502))).toMatchObject({ outcome: "not-tested", reason: "error" });
        expect(classifyAiFile("llms-txt", answer("", 301, { location: "/x" }))).toMatchObject({ outcome: "not-tested", reason: "redirect-not-followed" });
    });
});

describe("the answer to a request for Markdown", () => {
    it("is offered when the media type is text/markdown", () => {
        expect(classifyAiFile("markdown", answer("# Start", 200, { "content-type": "text/markdown; charset=utf-8" }))).toStrictEqual({ outcome: "found" });
    });

    it("is not offered when the page of HTML answers, and that is no finding", () => {
        expect(classifyAiFile("markdown", answer("<html></html>", 200, { "content-type": "text/html" }))).toStrictEqual({ outcome: "absent" });
    });

    it("names the status when the request is turned down while the page works", () => {
        expect(classifyAiFile("markdown", answer("", 406))).toStrictEqual({ facts: { status: 406 }, outcome: "found" });
        expect(classifyAiFile("markdown", answer("", 415))).toStrictEqual({ facts: { status: 415 }, outcome: "found" });
    });

    it("does not call a refusal, a limit, a challenge or a server error an error of the Markdown request", () => {
        expect(classifyAiFile("markdown", answer("", 403))).toMatchObject({ outcome: "not-tested", reason: "access-refused" });
        expect(classifyAiFile("markdown", answer("", 429))).toMatchObject({ outcome: "not-tested", reason: "rate-limited" });
        expect(classifyAiFile("markdown", answer("", 200, { "cf-mitigated": "challenge" }))).toMatchObject({ outcome: "not-tested", reason: "challenge-page" });
        expect(classifyAiFile("markdown", answer("", 500))).toMatchObject({ outcome: "not-tested", reason: "error" });
        expect(classifyAiFile("markdown", answer("", 302, { location: "/x" }))).toMatchObject({ outcome: "not-tested", reason: "redirect-not-followed" });
    });
});

describe("the tdmrep.json", () => {
    it("keeps only what the first rule that covers the start page says, and ignores a value that is no 0 or 1", () => {
        const json = { "content-type": "application/json" };
        const rule = (location: string, reservation: unknown) => ({ location, "tdm-reservation": reservation });

        expect(classifyAiFile("tdmrep", answer(JSON.stringify([rule("/blog/", 0), rule("/", 1), rule("/", 0)]), 200, json))).toStrictEqual({
            facts: { reservation: 1 },
            outcome: "found",
        });
        expect(classifyAiFile("tdmrep", answer(JSON.stringify([rule("/*", 0)]), 200, json))).toStrictEqual({ facts: { reservation: 0 }, outcome: "found" });
        expect(classifyAiFile("tdmrep", answer(JSON.stringify([rule("/", 2)]), 200, json))).toStrictEqual({ facts: {}, outcome: "found" });
        expect(classifyAiFile("tdmrep", answer(JSON.stringify([rule("/blog/", 1)]), 200, json))).toStrictEqual({ facts: {}, outcome: "found" });
    });

    it("is no file when the answer is no JSON array", () => {
        expect(classifyAiFile("tdmrep", answer("not json", 200, { "content-type": "application/json" }))).toStrictEqual({ outcome: "absent" });
        expect(classifyAiFile("tdmrep", answer('{"location":"/"}', 200, { "content-type": "application/json" }))).toStrictEqual({ outcome: "absent" });
        expect(classifyAiFile("tdmrep", answer("[]", 200, { "content-type": "application/json" }))).toStrictEqual({ facts: {}, outcome: "found" });
    });

    it("is no file for an HTML page or the site's page for an address that does not exist", () => {
        expect(classifyAiFile("tdmrep", answer("<html></html>", 200, { "content-type": "text/html" }))).toStrictEqual({ outcome: "absent" });
        expect(classifyAiFile("tdmrep", answer(SOFT.toString(), 200, { "content-type": "application/json" }), SOFT)).toStrictEqual({ outcome: "absent" });
        expect(classifyAiFile("tdmrep", answer("", 404))).toStrictEqual({ outcome: "absent" });
    });

    it("is not tested when it is cut at the cap, redirected or refused", () => {
        expect(classifyAiFile("tdmrep", answer("[", 200, { "content-type": "application/json" }, true))).toMatchObject({
            outcome: "not-tested",
            reason: "truncated",
        });
        expect(classifyAiFile("tdmrep", answer("", 301, { location: "/x" }))).toMatchObject({ outcome: "not-tested", reason: "redirect-not-followed" });
        expect(classifyAiFile("tdmrep", answer("", 401))).toMatchObject({ outcome: "not-tested", reason: "access-refused" });
    });
});
