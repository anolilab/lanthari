import { describe, expect, it } from "vitest";

import { shopAnswersSchema, UNKNOWN_ANSWERS, withUnknownAnswers } from "@/lib/site-check/shop/answers";
import questions from "@/lib/site-check/shop/questionnaire";

describe("shopAnswersSchema", () => {
    it("accepts a complete set of answers", () => {
        const input = { ...UNKNOWN_ANSWERS, audience: "consumers", physicalGoods: "yes", subscription: "no" };

        expect(shopAnswersSchema.parse(input)).toStrictEqual(input);
    });

    it("asks nothing about access to a checkout while no checkout is captured, and refuses an answer to it", () => {
        expect(questions.map((question) => question.id)).not.toContain("checkoutAccess");
        expect(shopAnswersSchema.safeParse({ checkoutAccess: "yes" }).success).toBe(false);
    });

    it("accepts an empty object, and withUnknownAnswers fills every missing answer with unknown", () => {
        const parsed = shopAnswersSchema.parse({});

        expect(parsed).toStrictEqual({});
        expect(withUnknownAnswers(parsed)).toStrictEqual(UNKNOWN_ANSWERS);
        expect(withUnknownAnswers()).toStrictEqual(UNKNOWN_ANSWERS);
    });

    it("keeps the answers that were given and fills the rest", () => {
        expect(withUnknownAnswers(shopAnswersSchema.parse({ audience: "both", services: "yes" }))).toStrictEqual({
            ...UNKNOWN_ANSWERS,
            audience: "both",
            services: "yes",
        });
    });

    it("treats a key that is present but undefined as missing", () => {
        expect(withUnknownAnswers(shopAnswersSchema.parse({ audience: undefined }))).toStrictEqual(UNKNOWN_ANSWERS);
    });

    it("trims a value before it checks it", () => {
        expect(shopAnswersSchema.parse({ audience: " businesses ", reductions: "\tyes\n" })).toStrictEqual({ audience: "businesses", reductions: "yes" });
    });

    it("rejects a key that is not an answer", () => {
        expect(shopAnswersSchema.safeParse({ admin: "yes" }).success).toBe(false);
        expect(shopAnswersSchema.safeParse({ audience: "both", extra: 1 }).success).toBe(false);
    });

    it("rejects a value that is not one of the allowed ones, for a yes-no answer and for the audience", () => {
        expect(shopAnswersSchema.safeParse({ physicalGoods: "maybe" }).success).toBe(false);
        expect(shopAnswersSchema.safeParse({ physicalGoods: "" }).success).toBe(false);
        expect(shopAnswersSchema.safeParse({ physicalGoods: true }).success).toBe(false);
        expect(shopAnswersSchema.safeParse({ audience: "yes" }).success).toBe(false);
        expect(shopAnswersSchema.safeParse({ audience: null }).success).toBe(false);
    });

    it("rejects an input that is not an object", () => {
        for (const input of [null, "yes", 1, []]) {
            expect(shopAnswersSchema.safeParse(input).success).toBe(false);
        }
    });
});

describe("the questionnaire and the schema", () => {
    it("ask the same questions: the ids are the keys of the answers", () => {
        expect(new Set(questions.map((question) => question.id))).toStrictEqual(new Set(Object.keys(UNKNOWN_ANSWERS)));
        expect(questions).toHaveLength(Object.keys(UNKNOWN_ANSWERS).length);
    });

    it("accept every option of every question, and every question has the unknown option", () => {
        for (const question of questions) {
            const values = question.options.map((option) => option.value);

            expect(values).toContain("unknown");

            for (const value of values) {
                expect(shopAnswersSchema.safeParse({ [question.id]: value }).success).toBe(true);
            }
        }
    });
});
