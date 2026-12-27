import { describe, expect, it } from "vitest";

import {
    agentToken,
    isAllowedUrl,
    isEverythingAllowed,
    isNothingAllowed,
    matchesPathPattern,
    MAX_MATCHES,
    MAX_RULES,
    MAX_TOTAL_WORK,
    MAX_WORK,
    robotsAllows,
    robotsNamesAgent,
    robotsUsageLines,
} from "@/lib/site-check/discover/robots";

const AGENT = "LanthariSiteCheck/1.0";

describe("the usage lines and named groups of a robots.txt", () => {
    const file =
        "User-agent: *\nContent-Signal: ai-train=no, search=yes\nContent-Usage: train-ai=n\nAllow: /\n\nUser-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /\nContent-Signal: ai-train=yes\n";

    it("reads the lines of the group for every agent only", () => {
        expect(robotsUsageLines(file)).toStrictEqual([
            { name: "content-signal", value: "ai-train=no, search=yes" },
            { name: "content-usage", value: "train-ai=n" },
        ]);
    });

    it("gives no more lines than one group may hold, however many groups there are", () => {
        expect(robotsUsageLines("User-agent: *\nContent-Signal: ai-train=no\nAllow: /\n".repeat(5000))).toHaveLength(20);
    });

    it("tells a group that names a crawler from the group for every agent", () => {
        expect(robotsNamesAgent(file, "GPTBot")).toBe(true);
        expect(robotsNamesAgent(file, "ClaudeBot")).toBe(true);
        expect(robotsNamesAgent(file, "CCBot")).toBe(false);
        expect(robotsNamesAgent("User-agent: *\nDisallow: /\n", "GPTBot")).toBe(false);
    });

    it("matches a location of the reservation file as a robots.txt pattern", () => {
        expect(matchesPathPattern("/", "/")).toBe(true);
        expect(matchesPathPattern("/blog/", "/")).toBe(false);
        expect(matchesPathPattern("/*", "/")).toBe(true);
        expect(matchesPathPattern("/a$", "/")).toBe(false);
    });
});

describe("robotsAllows", () => {
    it("takes the product name of a user agent as its token", () => {
        expect(agentToken(AGENT)).toBe("lantharisitecheck");
    });

    it("isPathAllowed everything without a rule and with an empty Disallow", () => {
        expect(robotsAllows("", AGENT)("/any")).toBe(true);
        expect(robotsAllows("User-agent: *\nDisallow:\n", AGENT)("/any")).toBe(true);
    });

    it("applies the group that names the check alone, and the group for every agent only when none does", () => {
        const robots = [
            "User-agent: *",
            "Disallow: /private",
            "",
            "User-agent: LanthariSiteCheck",
            "Disallow: /staging",
            "",
            "User-agent: OtherBot",
            "Disallow: /",
        ].join("\n");
        const named = robotsAllows(robots, AGENT);

        expect(named("/staging")).toBe(false);
        // The `*` group does not add its rule when a group names the check.
        expect(named("/private/a")).toBe(true);
        expect(named("/blog")).toBe(true);

        const others = robotsAllows(robots, "Unnamed/1.0");

        expect(others("/private/a")).toBe(false);
        expect(others("/staging")).toBe(true);
    });

    it("still honours a group written for the former name of the check", () => {
        const isPathAllowed = robotsAllows(["User-agent: *", "Disallow: /c", "", "User-agent: AnolilabSiteCheck", "Disallow: /staging"].join("\n"), AGENT);

        expect(isPathAllowed("/staging/x")).toBe(false);
        expect(isPathAllowed("/c")).toBe(true);
    });

    it("adds up the groups that name the check", () => {
        const isPathAllowed = robotsAllows(
            ["User-agent: lantharisitecheck", "Disallow: /a", "", "User-agent: *", "Disallow: /c", "", "User-agent: LanthariSiteCheck", "Disallow: /b"].join(
                "\n",
            ),
            AGENT,
        );

        expect(isPathAllowed("/a")).toBe(false);
        expect(isPathAllowed("/b")).toBe(false);
        expect(isPathAllowed("/c")).toBe(true);
    });

    it("lets the longest matching rule decide, and Allow win a tie", () => {
        const isPathAllowed = robotsAllows(["User-agent: *", "Disallow: /shop", "Allow: /shop/public", "Disallow: /tie", "Allow: /tie"].join("\n"), AGENT);

        expect(isPathAllowed("/shop/cart")).toBe(false);
        expect(isPathAllowed("/shop/public/item")).toBe(true);
        expect(isPathAllowed("/tie")).toBe(true);
    });

    it("understands * and $ in a pattern, and a query string", () => {
        const isPathAllowed = robotsAllows(["User-agent: *", "Disallow: /*.pdf$", "Disallow: /search?", "Disallow: /*/draft/"].join("\n"), AGENT);

        expect(isPathAllowed("/files/a.pdf")).toBe(false);
        expect(isPathAllowed("/files/a.pdf?download=1")).toBe(true);
        expect(isPathAllowed("/search?q=x")).toBe(false);
        expect(isPathAllowed("/blog/draft/x")).toBe(false);
        expect(isPathAllowed("/blog/final/x")).toBe(true);
    });

    it("shares one group between consecutive user-agent lines, and ignores comments and other directives", () => {
        const isPathAllowed = robotsAllows(
            ["User-agent: googlebot", "User-agent: lantharisitecheck # us", "Crawl-delay: 5", "Disallow: /a # comment", "Sitemap: https://x.test/s.xml"].join(
                "\n",
            ),
            AGENT,
        );

        expect(isPathAllowed("/a")).toBe(false);
        expect(isPathAllowed("/b")).toBe(true);
    });

    it("matches many stars in linear time, not by backtracking", () => {
        const pattern = `/${"a*".repeat(100)}b`;
        const isPathAllowed = robotsAllows(`User-agent: *\nDisallow: ${pattern}`, AGENT);
        const started = Date.now();

        expect(isPathAllowed(`/${"a".repeat(2000)}`)).toBe(true);
        expect(isPathAllowed(`/${"a".repeat(300)}b`)).toBe(false);
        expect(Date.now() - started).toBeLessThan(500);
    });

    it("leaves out a pattern longer than 256 characters, and the rules of a group after the first hundred", () => {
        expect(robotsAllows(`User-agent: *\nDisallow: /${"a".repeat(300)}`, AGENT)(`/${"a".repeat(300)}`)).toBe(true);

        const many = Array.from({ length: MAX_RULES + 1 }, (_value, index) => `Disallow: /r${String(index)}/`);
        const isPathAllowed = robotsAllows(["User-agent: *", ...many].join("\n"), AGENT);

        expect(isPathAllowed("/r0/x")).toBe(false);
        expect(isPathAllowed(`/r${String(MAX_RULES - 1)}/x`)).toBe(false);
        expect(isPathAllowed(`/r${String(MAX_RULES)}/x`)).toBe(true);
    });

    it("matches the full cross product of rules, long patterns and long addresses within a time bound", () => {
        // The worst case the caps allow: the most rules, each the longest pattern with a star at every second character, and 10,000 addresses of the longest length.
        const rules = Array.from({ length: MAX_RULES }, (_value, index) => `Disallow: /${"a*".repeat(100)}z${String(index)}$`);
        const isPathAllowed = robotsAllows(["User-agent: *", ...rules].join("\n"), AGENT);
        const started = Date.now();

        for (let index = 0; index < 10_000; index += 1) {
            isPathAllowed(`/${"a".repeat(2000)}?i=${String(index)}`);
        }

        // The work cap ends the search: ten thousand addresses of this kind cost seconds, not minutes.
        expect(Date.now() - started).toBeLessThan(10_000);
    });

    it("stops after the comparison cap when a file has many short rules", () => {
        const rules = Array.from({ length: MAX_RULES }, (_value, index) => `Disallow: /z${String(index)}`);
        const isPathAllowed = robotsAllows(["User-agent: *", ...rules].join("\n"), AGENT);
        const calls = Math.ceil(MAX_MATCHES / MAX_RULES);

        for (let index = 0; index < calls; index += 1) {
            isPathAllowed("/free");
        }

        expect(isPathAllowed("/free")).toBe(false);
    });

    it("clears the usual file against 10,000 addresses without reaching a cap", () => {
        const rules = ["Disallow: /admin", "Disallow: /*.pdf$", "Allow: /admin/public", "Disallow: /search?", "Disallow: /*/draft/", "Disallow: /tmp*/cache"];
        const isPathAllowed = robotsAllows(["User-agent: *", ...rules].join("\n"), AGENT);
        let allowed = 0;

        for (let index = 0; index < 10_000; index += 1) {
            allowed += isPathAllowed(`/blog/post-${String(index)}`) ? 1 : 0;
        }

        expect(allowed).toBe(10_000);
    });

    it("stops matching after its work cap and then allows nothing", () => {
        const isPathAllowed = robotsAllows("User-agent: *\nDisallow: /x\nAllow: /y", AGENT);
        // Two rules without a star cost four a call (one search each, one more for the short text), and two comparisons.
        const calls = Math.ceil(Math.min(MAX_WORK / 4, MAX_MATCHES / 2));

        for (let index = 0; index < calls; index += 1) {
            isPathAllowed("/free");
        }

        expect(isPathAllowed("/free")).toBe(false);
    });

    it("does not match a pattern that must end the path against a path that was cut", () => {
        const isPathAllowed = robotsAllows("User-agent: *\nDisallow: /a*$", AGENT);

        expect(isPathAllowed(`/a${"b".repeat(50)}`)).toBe(false);
        expect(isPathAllowed(`/a${"b".repeat(2000)}`)).toBe(true);
    });

    it("anchors a pattern with $ at the end and lets * match nothing", () => {
        const isPathAllowed = robotsAllows("User-agent: *\nDisallow: /a*b$\nDisallow: /exact$", AGENT);

        expect(isPathAllowed("/ab")).toBe(false);
        expect(isPathAllowed("/axxb")).toBe(false);
        expect(isPathAllowed("/axxbc")).toBe(true);
        expect(isPathAllowed("/exact")).toBe(false);
        expect(isPathAllowed("/exactly")).toBe(true);
    });

    it("tests an address by its path and query, and refuses what is not a URL", () => {
        const isPathAllowed = robotsAllows("User-agent: *\nDisallow: /admin", AGENT);

        expect(isAllowedUrl(isPathAllowed, "https://example.test/admin/x")).toBe(false);
        expect(isAllowedUrl(isPathAllowed, "https://example.test/blog")).toBe(true);
        expect(isAllowedUrl(isPathAllowed, "not a url")).toBe(false);
        expect(isEverythingAllowed()).toBe(true);
        expect(isNothingAllowed()).toBe(false);
    });

    it("does not read a rule past the first MAX_RULES of a group, or a pattern longer than the cap, unless asked to read every rule", () => {
        const lines = Array.from({ length: MAX_RULES }, (_value, index) => `Disallow: /gesperrt-${String(index)}`);
        const robots = ["User-agent: *", ...lines, "Disallow: /spaet", `Disallow: /${"a".repeat(300)}`].join("\n");

        expect(robotsAllows(robots, AGENT)("/spaet")).toBe(true);
        expect(robotsAllows(robots, AGENT)(`/${"a".repeat(300)}`)).toBe(true);
        expect(robotsAllows(robots, AGENT, { isUncapped: true })("/spaet")).toBe(false);
        expect(robotsAllows(robots, AGENT, { isUncapped: true })(`/${"a".repeat(300)}`)).toBe(false);
        expect(robotsAllows(robots, AGENT, { isUncapped: true })("/offen")).toBe(true);
    });

    it("gives each test of an uncapped file a budget of its own, so an ordinary file of a few hundred rules never closes a page it does not name", () => {
        const robots = ["User-agent: *", ...Array.from({ length: 300 }, (_value, index) => `Disallow: /intern-${String(index)}/`), "Disallow: /geheim"].join(
            "\n",
        );
        const isPathAllowed = robotsAllows(robots, AGENT, { isUncapped: true });

        // More tests than the 2,000,000 comparisons a shared budget allows for 300 rules (about 6,600 tests).
        for (let test = 0; test < 20_000; test += 1) {
            expect(isPathAllowed("/impressum"), String(test)).toBe(true);
        }

        expect(isPathAllowed("/geheim")).toBe(false);
        expect(isPathAllowed("/intern-299/seite")).toBe(false);
    });

    it("stops an uncapped file after its total budget, however many addresses it is asked about", () => {
        // 5,000 rules of 101 parts cost 202 each and 100 searches of a short path one more each, 1,510,000 a test (under the budget of one test), and fail on their first part, so the test is quick: the total budget lasts for 26 tests.
        const rule = `Disallow: /x${"*a".repeat(100)}`;
        const robots = ["User-agent: *", ...Array.from({ length: 5000 }, () => rule)].join("\n");
        const isPathAllowed = robotsAllows(robots, AGENT, { isUncapped: true });
        const lasts = Math.floor(MAX_TOTAL_WORK / 1_510_000);
        let allowed = 0;

        for (let test = 0; test < lasts + 50; test += 1) {
            if (isPathAllowed(`/seite-${String(test)}`)) {
                allowed += 1;
            }
        }

        expect(allowed).toBe(lasts);
        // Spent: a page the file does not name is closed, and so is every other, at no cost.
        expect(isPathAllowed("/impressum")).toBe(false);
        expect(isPathAllowed("/x")).toBe(false);
    });

    it("lets an ordinary uncapped file clear 10,000 addresses, and many times that", () => {
        const robots = [
            "User-agent: *",
            ...Array.from({ length: 300 }, (_value, index) => `Disallow: /intern-${String(index)}/*/privat`),
            "Allow: /intern-1/oeffentlich",
            "Disallow: /geheim",
        ].join("\n");
        const isPathAllowed = robotsAllows(robots, AGENT, { isUncapped: true });
        let allowed = 0;

        for (let test = 0; test < 10_000; test += 1) {
            if (isPathAllowed(`/blog/seite-${String(test)}?a=b`)) {
                allowed += 1;
            }
        }

        expect(allowed).toBe(10_000);
        expect(isPathAllowed("/geheim")).toBe(false);
        expect(isPathAllowed("/intern-7/x/privat")).toBe(false);
    });

    it("gives a file without rules no total budget to spend", () => {
        const isPathAllowed = robotsAllows("User-agent: *\nAllow: /", AGENT, { isUncapped: true });

        for (let test = 0; test < 50_000; test += 1) {
            expect(isPathAllowed(`/s-${String(test)}`)).toBe(true);
        }
    });
});
