import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { robotsAllows } from "@/lib/site-check/discover/robots";
import { runRules } from "@/lib/site-check/rules/run-rules";
import { shop } from "@/lib/site-check/rules/shop/fixtures";
import shopRules from "@/lib/site-check/rules/shop/registry";

/** What published articles say the check does, held to the rules: a change here means the article has to change too. */

const PREFIX = "shop-withdrawal-function-";
/** The table on labels in the article on the withdrawal button at anolilab.com, which names this check. */
const LABELS: Array<[labels: string[], found: string[]]> = [
    [["Vertrag widerrufen"], []],
    [["Widerruf", "Jetzt widerrufen", "Bestellung widerrufen"], ["label-question"]],
    [["Widerrufsbelehrung", "Widerrufsrecht", "Widerrufsformular", "Retoure", "Rückgabe", "Kontakt"], ["missing"]],
];

describe("the labels in the article on the withdrawal button", () => {
    it.each(LABELS.flatMap(([labels, found]) => labels.map((label) => ({ found, label }))))("sorts $label as the article says", ({ found, label }) => {
        const findings = runRules(shopRules, shop({ functionLink: label })).filter((finding) => finding.ruleId.startsWith(PREFIX));

        expect(findings.map((finding) => finding.ruleId.slice(PREFIX.length))).toStrictEqual(found);
    });
});

describe("the robots.txt in the article on AI crawlers", () => {
    it.each(["ki-crawler-robots-txt", "ki-crawler-robots-txt.en"])("blocks training, allows search and keeps the internal folder closed (%s)", (name) => {
        const article = readFileSync(new URL(`../../../../apps/service/content/blog/${name}.mdx`, import.meta.url), "utf8");
        const robots = /^```\n(?<file>User-agent[\s\S]*?)^```$/mu.exec(article)?.groups?.["file"] ?? "";
        const internal = name.endsWith(".en") ? "/internal/a" : "/intern/a";

        for (const agent of ["GPTBot", "ClaudeBot", "Google-Extended"]) {
            expect(robotsAllows(robots, agent)("/"), agent).toBe(false);
        }

        for (const agent of ["OAI-SearchBot", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Googlebot"]) {
            expect(robotsAllows(robots, agent)("/"), agent).toBe(true);
            expect(robotsAllows(robots, agent)(internal), agent).toBe(false);
        }
    });
});
