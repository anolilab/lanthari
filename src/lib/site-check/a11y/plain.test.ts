import { describe, expect, it } from "vitest";

import { FALLBACK, PLAIN } from "@/lib/site-check/a11y/plain";

import { AXE_TOPICS, germanTitle } from "../../../../apps/service/lunora/lib/axe-topics";

/**
 * The topics the service keeps for the German draft (`apps/service/lunora/lib/axe-topics.ts`) are the topics of `PLAIN` and of the
 * fallback wording, in both languages and in the same order. A topic added, reworded or removed here fails until the service has it.
 */

const engineTopics = [...Object.values(PLAIN).map((entry) => entry.topic), FALLBACK.topic];

describe("the axe topics of the service", () => {
    it("are the topics of the plain wording, in both languages", () => {
        expect(AXE_TOPICS).toStrictEqual(engineTopics.filter((topic, index) => engineTopics.findIndex((other) => other.en === topic.en) === index));
    });

    it("give one German topic for each English one, and the other way round", () => {
        expect(new Set(engineTopics.map((topic) => topic.en)).size).toBe(new Set(engineTopics.map((topic) => `${topic.en}|${topic.de}`)).size);
        expect(new Set(engineTopics.map((topic) => topic.de)).size).toBe(new Set(engineTopics.map((topic) => `${topic.en}|${topic.de}`)).size);
    });

    it("turn the title of a finding in either language into the German one", () => {
        for (const topic of engineTopics) {
            expect(germanTitle(`${topic.en} (WCAG 4.1.2)`)).toBe(`${topic.de} (WCAG 4.1.2)`);
            expect(germanTitle(`${topic.de} (WCAG 4.1.2, 2.4.4)`)).toBe(`${topic.de} (WCAG 4.1.2, 2.4.4)`);
        }
    });
});
