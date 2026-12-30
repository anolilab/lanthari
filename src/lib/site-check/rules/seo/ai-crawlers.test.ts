import { describe, expect, it } from "vitest";

import { AI_CRAWLERS } from "@/lib/site-check/data/ai-crawlers";
import catalogProblems from "@/lib/site-check/rules/catalog";
import aiCrawlers from "@/lib/site-check/rules/seo/ai-crawlers";
import { goodHtml, ORIGIN, page, pageAt, scan } from "@/lib/site-check/rules/seo/fixtures";
import { runRules } from "@/lib/site-check/rules/run-rules";

const HTTPS = /^https:\/\//;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const robots = (body: string, status = 200) =>
    page(body, { finalUrl: `${ORIGIN}/robots.txt`, headers: { "content-type": "text/plain" }, role: "robots", status, url: `${ORIGIN}/robots.txt` });

const run = (...pages: ReturnType<typeof robots>[]) => runRules([aiCrawlers], scan([pageAt("/", goodHtml()), ...pages]));

describe("seo-ai-crawlers", () => {
    it("lists blocked and allowed crawlers by purpose, with no severity", () => {
        const [finding] = run(robots("User-agent: GPTBot\nDisallow: /\n\nUser-agent: Google-Extended\nDisallow: /\n\nUser-agent: *\nDisallow:\n"));

        expect(finding).toMatchObject({ severity: "ok", state: "ok" });
        expect(finding?.values).toMatchObject({
            archiveAllowed: "CCBot",
            archiveBlocked: "–",
            trainingBlocked: "GPTBot, Google-Extended",
        });
        expect(String(finding?.values.searchAllowed)).toContain("OAI-SearchBot");
        expect(String(finding?.values.trainingAllowed)).toContain("ClaudeBot");
        expect(String(finding?.values.trainingAllowed)).not.toContain("GPTBot");
    });

    it("applies the group for every agent to a crawler no group names", () => {
        const [finding] = run(robots("User-agent: *\nDisallow: /\n"));

        expect(finding?.values.trainingAllowed).toBe("–");
        expect(String(finding?.values.trainingBlocked)).toContain("GPTBot");
    });

    it("says everything is allowed when robots.txt is missing or is an HTML page", () => {
        expect(run(robots("", 404))[0]?.values.trainingBlocked).toBe("–");
        expect(run(robots("<html>User-agent: GPTBot\nDisallow: /</html>"))[0]?.values.trainingBlocked).toBe("–");
    });

    it("does not test a crawler against a path other than the root", () => {
        const [finding] = run(robots("User-agent: GPTBot\nDisallow: /private/\n"));

        expect(String(finding?.values.trainingAllowed)).toContain("GPTBot");
    });

    it("is not tested when robots.txt had a server error, was cut, or was not read", () => {
        expect(run(robots("", 503))[0]).toMatchObject({ state: "not-tested", values: { reason: "error" } });
        expect(run({ ...robots("User-agent: *\n"), truncated: true })[0]).toMatchObject({ state: "not-tested", values: { reason: "truncated" } });
        expect(run()[0]).toMatchObject({ state: "not-tested" });
        expect(
            runRules([aiCrawlers], scan([pageAt("/", goodHtml())], { incomplete: [{ reason: "timeout", role: "robots", url: `${ORIGIN}/robots.txt` }] }))[0],
        ).toMatchObject({
            state: "not-tested",
            values: { reason: "timeout" },
        });
    });

    it("reads the robots.txt of the site the start page landed on, not another host variant", () => {
        const other = page("User-agent: GPTBot\nDisallow: /\n", {
            finalUrl: "https://www.example.test/robots.txt",
            role: "robots",
            url: "https://www.example.test/robots.txt",
        });

        expect(run(other)[0]).toMatchObject({ state: "not-tested" });
    });

    it("reads a robots.txt that the requested host redirected to the site the start page landed on", () => {
        const redirected = page("User-agent: GPTBot\nDisallow: /\n", {
            finalUrl: `${ORIGIN}/robots.txt`,
            role: "robots",
            url: "https://other.example.test/robots.txt",
        });

        expect(run(redirected)[0]?.values.trainingBlocked).toBe("GPTBot");
    });

    it("uses the robots.txt that was read when another request for it failed", () => {
        const result = runRules(
            [aiCrawlers],
            scan([pageAt("/", goodHtml()), robots("User-agent: GPTBot\nDisallow: /\n")], {
                incomplete: [{ reason: "timeout", role: "robots", url: "https://www.example.test/robots.txt" }],
            }),
        );

        expect(result[0]?.state).toBe("ok");
    });

    it("keeps no measured value in a code span, so the finding has one anchor", () => {
        expect(aiCrawlers.messages.en.observation).not.toContain("`");
        expect(aiCrawlers.messages.de.observation).not.toContain("`");
    });

    it("lists every token with its source and the day it was read", () => {
        for (const crawler of AI_CRAWLERS) {
            expect(crawler.source, crawler.token).toMatch(HTTPS);
            expect(crawler.readOn, crawler.token).toMatch(ISO_DATE);
        }

        expect(new Set(AI_CRAWLERS.map((crawler) => crawler.token)).size).toBe(AI_CRAWLERS.length);
    });

    it("has a complete catalog", () => {
        const [finding] = run(robots("User-agent: GPTBot\nDisallow: /\n"));

        expect(catalogProblems(aiCrawlers, [finding?.values ?? {}])).toStrictEqual([]);
    });
});
